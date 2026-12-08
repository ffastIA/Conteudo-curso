> Passo a passo detalhado: `plans/015-suite-roda-no-modo-de-producao.md`.
> Este arquivo é o checklist; o plano é o manual.

## 1. Levantamento antes de mexer

- [ ] 1.1 Listar os testes que tocam `/api/conteudo` e anotar quais dependem de
      uma resposta do mock por aula
- [ ] 1.2 Rodar a suíte com `CONTEUDO_MODO=secoes` forçado e registrar a lista
      de falhas — é o mapa do trabalho

## 2. Inverter o padrão

- [ ] 2.1 `tests/setup-env.js` — remover a linha `process.env.CONTEUDO_MODO = 'unico'`
- [ ] 2.2 Nos testes que genuinamente precisam de passada única, declarar
      `CONTEUDO_MODO=unico` no próprio arquivo, com comentário explicando por quê
- [ ] 2.3 `tests/integration/conteudo-secoes.test.js` — remover a ativação
      explícita, que passa a ser redundante

## 3. Converter o que deve provar comportamento real

- [ ] 3.1 Para cada falha do item 1.2, classificar: mock a adaptar, asserção a
      reescrever, ou **bug no caminho `secoes`**
- [ ] 3.2 Adaptar mocks e asserções
- [ ] 3.3 **Bug encontrado: PARAR e reportar.** Não corrigir nesta change —
      registrar e seguir; provavelmente já há plano para ele

## 4. Registro

- [ ] 4.1 Nota de revisão na decisão D7 de
      `openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md`
- [ ] 4.2 `plans/README.md` — atualizar a linha do plano 015

## 5. Fechamento

- [ ] 5.1 `npm run lint:docs && npm run docs && npm test` verdes
- [ ] 5.2 Confirmar que nenhum teste novo nasce em `unico` sem declaração
      (`grep -rn "CONTEUDO_MODO" tests/`)
- [ ] 5.3 Delta sincronizado e change arquivada
