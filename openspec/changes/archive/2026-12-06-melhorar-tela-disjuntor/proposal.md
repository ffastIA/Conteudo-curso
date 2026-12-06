## Why

Quando o disjuntor dispara, o painel de decisão não dá ao usuário o que ele
precisa para decidir. Ele mostra o motivo em uma frase, três controles cujo
efeito não é explicado, e termina pedindo que a etapa seja executada de novo
manualmente. Na prática o usuário não sabe qual é o limite vigente, quanto a
aula gastou a mais, nem o que cada botão vai fazer com o projeto.

Pior: a única forma de seguir com a aula interrompida é "Aumentar o limite",
que eleva o fator de segurança de **todas** as aulas do projeto
(`orcamento.js` faz `fatorCusto = fatorCusto * 1.5`). Quem só queria terminar
uma aula acaba afrouxando a proteção do curso inteiro, sem perceber.

## What Changes

- **Nova decisão `continuar`, que libera apenas a unidade que disparou.**
  Hoje `DECISOES` tem `aumentar-limite`, `trocar-perfil` e `pular`. A nova
  decisão grava a unidade em `uso.liberadas` (espelhando `uso.puladas`) e
  **não altera `uso.limites`** — a proteção das demais aulas fica intacta.
  `verificarUnidade()` passa a sair cedo para uma unidade liberada. A liberação
  vale para a rodada atual e é descartada quando a geração ou o preview conclui.

- **O painel passa a mostrar a situação atual.** Por que parou (gasto real
  × previsto), qual o limite de segurança vigente, qual o perfil de custo ativo
  e quanto resta do orçamento. Todos esses dados já vêm de `GET /api/orcamento`
  e do próprio evento SSE `disjuntor` — hoje são buscados e descartados.

- **Botões passam a descrever o resultado, não o mecanismo.** Cada ação ganha
  rótulo em linguagem comum e uma linha explicando o efeito concreto, com os
  números reais (ex.: "o limite passa de 2× para 3×").

- **Novo botão "Parar por agora".** O diálogo do disjuntor não tem saída
  explícita — só `decidirPausaOrcamento` tem "Cancelar". Hoje a única forma de
  sair é clicar fora do painel.

- **A etapa retoma sozinha depois da decisão.** `decidirDisjuntor` já devolve
  `Promise<boolean>` indicando se é para seguir, mas `streamSSE` descarta esse
  retorno. Passa a existir uma opção `onRetomar`, usada na prévia, na geração de
  conteúdo e na aplicação de melhorias.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `cost-circuit-breaker`: nova decisão `continuar` entre as opções do disparo,
  com efeito de liberar somente a unidade afetada e sem alterar os limites.
- `cost-budget`: o painel de decisão SHALL informar a situação atual e o efeito
  de cada ação, oferecer saída explícita e retomar a etapa após a decisão.

## Non-goals

- Não altera os gatilhos do disjuntor nem seus valores padrão.
- Não mexe no painel de orçamento fora do bloco de decisão (tabelas de gasto,
  seleção de modelos, consumo).
- O botão "Continuar esta aula" vale para o motivo `custo`, único gatilho
  avaliado por `verificarUnidade`. Os demais motivos continuam oferecendo as
  ações que de fato funcionam para eles, sem botão que não produza efeito.
- Não cria tela nova nem rota nova; a decisão continua em `POST /api/orcamento`.
- Nenhuma dependência npm nova.

## Impact

- `orcamento.js` — `usoVazio`, `DECISOES`, `ajustar`, `verificarUnidade` e os
  exports da governança
- `server.js` — limpeza de `uso.liberadas` ao concluir a geração e o preview
- `public/orcamento.js` — `decidirDisjuntor`
- `public/app.js` — `streamSSE` (opção `onRetomar`) e três chamadas
- `public/style.css` — estilo do bloco de situação
- Contrato de `POST /api/orcamento`: um valor novo aceito em `decisao`. Nenhum
  valor existente muda de significado.
