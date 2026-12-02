## Context

`btnAprovarPreview` (app.js) chama `executarConteudo()` sem `refazer`. Quando `state.estadoAulas` tem entradas completas, `aulaJaCompleta()` no servidor pula todas as aulas — nada é regenerado. `assinaturaAula()` não inclui `orientacoes`, portanto mudar orientações antes do preview não invalida as aulas existentes.

## Goals / Non-Goals

**Goals:**
- Garantir que aprovar um preview sempre regenere o conteúdo quando aulas já existem.

**Non-Goals:**
- Alterar `assinaturaAula` para incluir `orientacoes` (impacto amplo, decisão separada).
- Usar o texto do preview como few-shot nos prompts de geração.

## Decisions

**Detectar aulas existentes no frontend, não no backend** — a lógica de "há aulas completas?" já está disponível em `state.estadoAulas` no frontend. Adicionar uma flag na API complicaria o contrato sem benefício. A detecção fica em `btnAprovarPreview`:

```js
const temAulasCompletas = Object.values(state.estadoAulas || {})
  .some(e => ['completa', 'curta'].includes(e.estado));
executarConteudo(temAulasCompletas ? { refazer: true } : {});
```

Alternativa considerada: sempre passar `refazer: true` em `btnAprovarPreview` — rejeitada porque em projetos novos (primeira geração), `refazer: true` não causa problema mas é semanticamente desnecessário; manter o comportamento neutro para projetos novos é mais correto.

## Risks / Trade-offs

| Risco | Mitigação |
|---|---|
| Usuário aprova preview acidentalmente com aulas já completas → regenera tudo | Já existe `confirm()` antes de "Refazer Tudo"; podemos considerar adicionar um aviso similar. Para esta spec: sem confirm extra — o botão "Aprovar e Gerar Todas as Aulas" já comunica que vai gerar todas. |
| `state.estadoAulas` pode estar desatualizado (sessão restaurada parcialmente) | O lazy restore de `/api/aulas` restaura `sess.aulas`; mas `estadoAulas` vem de `carregar-projeto` ou da última geração — risco residual baixo e pré-existente. |
