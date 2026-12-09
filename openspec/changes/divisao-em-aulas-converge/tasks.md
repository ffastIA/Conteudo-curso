## 1. Papel de modelo da divisão (config/modelos.js)

- [x] 1.1 Criar `modeloDivisao()` lendo `OPENAI_DIVISAO_MODEL`, com padrão
      `MODEL_RESEARCH`, e exportá-la.
- [x] 1.2 Acrescentar `divisao` a `PAPEIS` e a `modelosPorPapel()`.
- [x] 1.3 Em `papelDaChamada()`, resolver `plano-aula.dividir` para `divisao`
      antes do `return 'resumos'` final.
- [x] 1.4 Em `resolverModelo()`, fazer `OPENAI_DIVISAO_MODEL` vencer para o papel
      `divisao`.
- [x] 1.5 Acrescentar `"divisao": ["saida_estruturada"]` às `exigencias` de
      `config/modelos-capacidades.json`.
- [x] 1.6 Documentar `OPENAI_DIVISAO_MODEL` em `.env.example`, junto das demais
      variáveis de papel.

## 2. Prompt de correção que o modelo consegue executar (skills.js)

- [x] 2.1 `planLessonsSkill` passa a usar `modeloDivisao()` em `model`.
- [x] 2.2 Acrescentar o parâmetro `divisaoAnterior` e renderizá-lo no bloco de
      correção como lista numerada `N. Título [módulo]`.
- [x] 2.3 Calcular `N = |correcao - numAulas|` e emitir só a instrução do sentido
      certo: fundir N pares adjacentes do mesmo módulo, ou desdobrar N aulas.
- [x] 2.4 Remover a frase condicional sobre fragmentação; manter, nos dois
      sentidos, a proibição de remover tema ou reduzir escopo.
- [x] 2.5 Atualizar o JSDoc de `planLessonsSkill` descrevendo os dois sentidos e
      o papel da divisão anterior.

## 3. Convergência e melhor tentativa (server.js)

- [x] 3.1 Em `planLessons()`, guardar a divisão de cada tentativa e repassá-la à
      seguinte via `divisaoAnterior`.
- [x] 3.2 Trocar a sobrescrita de `aulas` pela escolha da melhor tentativa:
      menor `|diff|`, desempate pela que excede.
- [x] 3.3 Atualizar o JSDoc de `planLessons()` e o comentário do laço.

## 4. Reconciliação determinística (server.js)

- [x] 4.1 Criar `toleranciaFusaoAulas()` lendo `PLANO_AULA_TOLERANCIA_FUSAO`
      (padrão 2) por chamada, no molde de `maxTentativasDivisao()`.
- [x] 4.2 Criar `fundirAulasExcedentes(aulas, numAulas)`: funde pares adjacentes
      do mesmo módulo, escolhendo o de maior similaridade; devolve as aulas
      resultantes e o relato do que foi fundido. Reaproveitar a similaridade de
      `fundamentacao.js`.
- [x] 4.3 Em `planLessons()`, aplicar a reconciliação só quando sobram aulas e o
      excesso cabe na tolerância; devolver o relato junto do resultado.
- [x] 4.4 Em `/api/plano-aula`, emitir `warning` nomeando as aulas fundidas e
      seguir o fluxo normal (manifesto, geração, `done`).
- [x] 4.5 Documentar `PLANO_AULA_TOLERANCIA_FUSAO` em `.env.example`.

## 5. Papel novo na tela de orçamento (public/orcamento.js)

- [x] 5.1 Acrescentar `divisao` a `ROTULOS_PAPEL`, na ordem do pipeline, para que
      o seletor de modelo apareça e o usuário possa baratear a divisão.

## 6. Testes (tests/)

- [x] 6.1 Reescrever `tests/unit/divisao-em-aulas.test.js`: hoje afirma o
      `CONSOLIDE` incondicional e a frase de fragmentação, que saem. Cobrir os
      dois sentidos, a presença da divisão anterior e a proibição de cortar.
- [x] 6.2 Criar testes de `fundirAulasExcedentes`: mesmo módulo, adjacência,
      preservação de título/objetivos/módulo, par mais parecido, nada a fazer
      quando já está no alvo.
- [x] 6.3 Em `tests/integration/aulas-cabem-na-carga-horaria.test.js`: excesso de
      1 reconcilia, avisa e conclui com `done`; excesso acima da tolerância cai
      em `aulas_nao_cabem`; falta nunca reconcilia; tolerância 0 desliga.
- [x] 6.4 Cobrir o papel `divisao` em `tests/`: padrão sem variável, troca por
      `OPENAI_DIVISAO_MODEL`, e que `OPENAI_SUMMARY_MODEL` não governa mais a
      divisão.
- [x] 6.5 Verificar por sabotagem que os testes pegam as regressões: tirar a
      divisão anterior do prompt e desligar a reconciliação, conferindo falhas.
- [x] 6.6 Rodar `npm test`, `npm run lint:docs` e `npm run docs`; incluir
      `docs/tutoriais/catalogo-de-prompts.md` no commit.
