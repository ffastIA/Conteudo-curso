## 1. Divisão com alvo exato (`server.js`, `skills.js`)

- [x] 1.1 Em `skills.js`, reescrever o bloco de correção de `planLessonsSkill` para mandar **consolidar** o conteúdo em exatamente `numAulas` aulas (fundir tópicos), declarando que nenhum tema aprovado pode ser descartado; atualizar o JSDoc do parâmetro `correcao`
- [x] 1.2 Em `server.js`, substituir a retentativa única de `planLessons()` por um laço com teto configurável (`PLANO_AULA_MAX_TENTATIVAS`, padrão 3), emitindo a mensagem de progresso com a quantidade obtida e a exigida a cada nova tentativa
- [x] 1.3 Em `server.js`, remover a regra do "resultado mais próximo": `planLessons()` passa a sinalizar ao chamador que a divisão não fechou, em vez de devolver uma lista divergente como se fosse válida
- [x] 1.4 Em `server.js`, manter o tratamento de resposta vazia separado do de divergência (zero aula continua sendo falha de geração, com o fallback de aula única existente)
- [x] 1.5 Atualizar o JSDoc de `planLessons()` descrevendo o novo contrato de retorno e o teto de tentativas
- [x] 1.6 Documentar `PLANO_AULA_MAX_TENTATIVAS` em `.env.example`

## 2. Parada antes do laço e devolução à curadoria (`server.js`)

- [x] 2.1 Em `GET /api/plano-aula`, tratar a divisão que não fechou **antes** de gravar `plano_aula_progresso.json` e antes da primeira chamada `plano-aula.aula`
- [x] 2.2 Emitir o evento SSE `aulas_nao_cabem` com `obtido`, `esperado` e — quando `sess.catalogoTemas` existir — a contagem de temas selecionados; encerrar o stream sem `done` e sem `error`
- [x] 2.3 Registrar no `logger` as quantidades de todas as tentativas, sem dado de curso que identifique cliente
- [x] 2.4 Ajustar a condição de retomada do manifesto para descartar manifesto com quantidade divergente **com mensagem de progresso** explicando o motivo, em vez de descartar em silêncio

## 3. Coerência da Etapa 5 (`server.js`)

- [x] 3.1 Em `GET /api/conteudo`, emitir evento `warning` quando `sess.aulas` tiver mais aulas que `numAulasEsperado`, apontando a Etapa 4; manter o reaproveitamento da lista como está
- [x] 3.2 Confirmar que o caminho `preview=1` continua sem replanejar e sem emitir o novo `warning` de forma duplicada

## 4. Painel de decisão na UI (`public/app.js`, `public/index.html`)

- [x] 4.1 Em `public/app.js`, acrescentar o tratamento de `aulas_nao_cabem` ao `streamSSE` (novo callback, no mesmo molde de `onDivergencia`), fechando o stream, limpando o spinner e reabilitando o botão da Etapa 4
- [x] 4.2 Em `executarPlanoAula()`, implementar o callback: painel com a contagem de aulas obtidas × exigidas e, quando houver, de temas aprovados
- [x] 4.3 No painel, botão "Ajustar temas na Etapa 2.5" que leva à curadoria, e texto declarando que o plano de ensino (Etapa 3) precisa ser regerado antes de refazer a Etapa 4
- [x] 4.4 Garantir que a Etapa 4 NÃO seja marcada como concluída (`markDone(4)`) nesse caminho
- [x] 4.5 Em `public/index.html`, o container do painel na seção da Etapa 4, seguindo o estilo do painel de divergência da Etapa 2

## 5. Documentação

- [x] 5.1 JSDoc em português nas funções novas ou alteradas de `server.js` e `skills.js`, com `@param`/`@returns` e `@example` onde ajudar
- [x] 5.2 Rodar `npm run lint:docs` e `npm run docs`, incluindo `docs/tutoriais/catalogo-de-prompts.md` no commit

## 6. Testes

- [x] 6.1 `tests/unit/` — `planLessons()`: acerto na primeira tentativa não dispara retentativa; acerto numa retentativa é aceito; divergência até o teto sinaliza "não fechou"; resposta vazia cai no fallback e não no fluxo de divergência
- [x] 6.2 `tests/unit/` — `planLessonsSkill`: o bloco de correção pede consolidação e proíbe descarte de tema
- [x] 6.3 `tests/integration/` — `GET /api/plano-aula`: divergência persistente emite `aulas_nao_cabem` com os campos esperados, não grava manifesto, não gera `plano_aula{NN}.txt` e não faz nenhuma chamada `plano-aula.aula`
- [x] 6.4 `tests/integration/` — manifesto legado com quantidade divergente é descartado com a mensagem de progresso, e manifesto com a quantidade certa retoma sem replanejar
- [x] 6.5 `tests/integration/` — `GET /api/conteudo` com `sess.aulas` maior que o esperado emite `warning` e não chama `planLessons()`; com a quantidade exata não emite o aviso
- [x] 6.6 `npm test` verde (suíte inteira) e `npm run test:coverage` acima do gate de 70%
