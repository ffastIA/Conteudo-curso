## Why

Nada impede que duas gerações da mesma etapa rodem ao mesmo tempo na mesma
sessão. Em 09/12/2026 a Etapa 4 produziu um documento montado a partir de duas
execuções concorrentes — uma dividindo o curso em 21 aulas e outra em 22 —
gravando nos **mesmos** arquivos `plano_aula{NN}.txt`. Como as duas numerações
são diferentes, `plano_aula07.txt` acabou sendo a aula 7 de um plano ou do
outro, conforme quem escreveu por último, e o consolidado final é uma colagem.

O caminho `refazer=1` agrava: ele apaga o manifesto e **todos** os
`plano_aula*.txt` antes de começar, inclusive os que a execução anterior ainda
está escrevendo. E o log fica ilegível, porque o cliente limpa o painel ao
iniciar uma etapa — o histórico da primeira execução some da tela enquanto os
eventos dela continuam chegando.

Hoje a única barreira é o botão da própria etapa se desabilitar no cliente. Ela
não cobre o botão "Refazer do zero", que fica habilitado, nem qualquer chamada
que não venha daquele botão.

## What Changes

- Cada sessão passa a ter, no máximo, **uma** etapa geradora em curso por vez.
- As doze rotas SSE que gastam API ganham uma guarda de pré-condição que recusa
  a segunda chamada com um evento SSE `error`, conforme o contrato já imposto por
  `sse-error-contract` (HTTP 200 + evento + fim do stream).
- A trava é liberada no encerramento da resposta, não por `finally`: qualquer
  término — conclusão, erro, desconexão do cliente, exceção — a solta.
- Quando a trava pertence a uma conexão **já desconectada**, a nova requisição
  assume a trava em vez de ser recusada, para não quebrar a reconexão automática
  da Etapa 5 (`retomar-geracao-ui`).
- No cliente, o botão "Refazer do zero" da Etapa 4 passa a desabilitar junto com
  o botão principal, e o mesmo par é revisto nas demais etapas.

## Capabilities

### New Capabilities

- `geracao-exclusiva-por-sessao`: no máximo uma etapa geradora em curso por
  sessão; recusa da segunda chamada, liberação da trava e tomada de posse quando
  o dono anterior já caiu.

### Modified Capabilities

Nenhuma. `sse-error-contract` e `retomar-geracao-ui` continuam valendo como
estão — a capability nova é escrita para não contrariá-las.

## Impact

- `server.js`: nova guarda no mesmo molde de `barrarSemProjeto`, aplicada às
  rotas SSE `GET /api/qualidade`, `/api/ppc`, `/api/search`,
  `/api/curadoria/extrair`, `/api/curadoria/consolidar`,
  `/api/curadoria/pesquisa-complementar`, `/api/plano-ensino`,
  `/api/plano-aula`, `/api/pesquisa-modulos`, `/api/conteudo`,
  `/api/revisao-qualidade` e `/api/aplicar-melhorias/confirmar`.
- Estado da trava na sessão in-memory: um servidor reiniciado começa sem travas,
  o que é o comportamento desejado.
- `public/app.js`: habilitação dos botões de refazer/retomar.
- Nenhuma dependência npm nova, nenhuma rota nova, nenhum campo persistido em
  disco.
- Relacionado ao gap **G05** (confiabilidade) do PROJECT.md §9: a geração
  retomável já evita refazer trabalho pronto; esta change evita que duas
  execuções destruam o trabalho uma da outra.

## Non-goals

- Fila de execuções: a segunda chamada é **recusada**, não enfileirada.
- Trava entre sessões ou entre processos — o escopo é a sessão, e o projeto é de
  uso local e sem autenticação (G02).
- Trava em rotas `POST`/`fetch` que não geram conteúdo (`/api/config`,
  `/api/curadoria/confirmar`, `/api/export/:step` e afins).
- Impedir que o usuário rode etapas **diferentes** em sequência rápida — o que
  se impede é duas gerações ao mesmo tempo, qualquer que seja a combinação.
- Corrigir a quantidade de aulas — isso é a change `aulas-cabem-na-carga-horaria`.
- Dar reconexão automática às etapas que não a têm.
