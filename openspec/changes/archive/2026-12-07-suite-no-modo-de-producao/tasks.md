> Passo a passo detalhado: `plans/015-suite-roda-no-modo-de-producao.md`.
> Este arquivo é o checklist; o plano é o manual.

## 1. Levantamento antes de mexer

- [x] 1.1 Listar os testes que tocam `/api/conteudo` e anotar quais dependem de
      uma resposta do mock por aula
- [x] 1.2 Rodar a suíte com `CONTEUDO_MODO=secoes` forçado e registrar a lista
      de falhas — é o mapa do trabalho

## 2. Inverter o padrão

- [x] 2.1 `tests/setup-env.js` — remover a linha `process.env.CONTEUDO_MODO = 'unico'`
- [x] 2.2 Nos testes que genuinamente precisam de passada única, declarar
      `CONTEUDO_MODO=unico` no próprio arquivo, com comentário explicando por quê
- [x] 2.3 `tests/integration/conteudo-secoes.test.js` — remover a ativação
      explícita, que passa a ser redundante

## 3. Converter o que deve provar comportamento real

- [x] 3.1 Para cada falha do item 1.2, classificar: mock a adaptar, asserção a
      reescrever, ou **bug no caminho `secoes`**
- [x] 3.2 Adaptar mocks e asserções
- [x] 3.3 **Bug encontrado: PARAR e reportar.** Não corrigir nesta change —
      registrar e seguir; provavelmente já há plano para ele

## 4. Registro

- [x] 4.1 Nota de revisão na decisão D7 de
      `openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md`
- [x] 4.2 `plans/README.md` — atualizar a linha do plano 015

## 5. Fechamento

- [x] 5.1 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 5.2 Confirmar que nenhum teste novo nasce em `unico` sem declaração
      (`grep -rn "CONTEUDO_MODO" tests/`)
- [x] 5.3 Delta sincronizado e change arquivada

## Resultado da medição (2026-12-07)

O plano 015 previa esforço L. A medição mostrou bem menos, e vale registrar
porque contradiz a premissa:

- **Com `secoes` forçado por ambiente, a suíte já passava inteira** (877/877).
  Os arquivos que dependem da passada única a declaravam por conta própria, de
  modo que a imposição global era quase toda redundante.
- **Removendo a linha global, falhou 1 teste**: `melhorias-marcador-user`, e por
  fixture (uma resposta do mock por aula), não por bug. Caso 1 do design.
- **Dos 7 arquivos que declaravam `unico`, só 4 precisavam.** `custo-logs`,
  `pesquisa-cache` e `reconexao-sse` passam no modo de produção — a declaração
  neles era resíduo e foi removida. Esses três passam a exercitar o caminho real.

**Nenhum bug no caminho `secoes` foi revelado** (caso 3 do design não ocorreu).
Resultado líquido: 3 arquivos a mais exercitando produção, 5 declarando a
passada única com o motivo ao lado, e a suíte verde em 877.
