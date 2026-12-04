## Context

Após concluir a geração de conteúdo (`GET /api/conteudo`), o servidor envia o evento
`done` com `estadoAulas` (mapa de número → `{estado, palavras}`) e `incompletas`
(array de números). O frontend já usa esses dados para renderizar badges por aula
(`renderEstadosAulas`), mas não produz um resumo consolidado. O disjuntor de orçamento
(`sess.uso.disjuntor`) é armazenado em `scr/uso.json` e só era zerado via
`POST /api/orcamento` — nunca ao término de uma rodada bem-sucedida.

## Goals / Non-Goals

**Goals:**
- Exibir totais (completas / curtas / incompletas) no log da UI ao receber `done`
- Zerar `sess.uso.disjuntor` no servidor quando a geração conclui (evento `done`)

**Non-Goals:**
- Alterar o formato do evento `done` (dados já chegam suficientes)
- Relatório por motivo de truncamento (coberto pelos badges existentes)
- Limpeza do disjuntor em outros pontos além do fim da geração completa

## Decisions

**D1 — Relatório no frontend, não no backend**
O evento `done` já contém `estadoAulas` e `incompletas`. Calcular os totais no frontend
(em `onDone`) é mais simples que adicionar um novo campo ao evento SSE. A lógica fica
junto à renderização existente e não requer mudança de contrato de API.

**D2 — Limpeza do disjuntor após `saveProject`**
A limpeza deve ocorrer depois de `saveProject(sess)` (linha 4598) para garantir que
o estado da rodada já foi persistido antes de liberar para a próxima. Usar
`governanca.gravarUso(sess)` é o mecanismo padrão do projeto para persistir `uso.json`.

## Risks / Trade-offs

- [Disjuntor limpo antes do usuário ver o relatório] → O usuário pode não ver o motivo do disparo. Mitigação: a limpeza é pós-`done`, e os badges de estado `incompleta` já informam o problema visualmente.
