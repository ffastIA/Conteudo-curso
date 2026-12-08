## Why

A Etapa 5 tem dois caminhos de geração. `secoes` é o padrão de produção: gera um
roteiro de seções, depois cada seção, com verificação de completude, metas de
palavras, `.partial.txt` e estados `completa`/`curta`/`incompleta`. `unico` é o
legado: uma chamada por aula.

**A suíte inteira roda em `unico`**, por uma linha em `tests/setup-env.js:7`. Só
`tests/integration/conteudo-secoes.test.js` liga `secoes` explicitamente.

Dezenas de testes de integração que parecem cobrir a Etapa 5 estão exercitando o
caminho que quase ninguém usa. Toda a lógica de seções — a parte mais nova, mais
complexa e mais sujeita a regressão do sistema — tem rede de segurança de um
arquivo só.

Foi decisão deliberada, registrada como **D7** na change arquivada
`2026-10-25-conteudo-completo-por-secoes`: os testes herdados de `/api/conteudo`
esperavam uma resposta do mock por aula, e `secoes` faz várias. Fazia sentido na
transição. Hoje é a razão de vários planos da auditoria de 2026-12-07 (008, 010,
012, 017, 019, 021) só conseguirem propor verificação **estrutural** em vez de
**comportamental** — eles não têm como afirmar o que o código faz no caminho
real.

## What Changes

- `tests/setup-env.js` deixa de impor `CONTEUDO_MODO` globalmente. O padrão da
  suíte passa a ser o padrão de produção (`secoes`).
- Os testes herdados que genuinamente dependem de passada única declaram
  `CONTEUDO_MODO=unico` **no próprio arquivo**, com comentário dizendo por quê.
- Os testes que devem provar comportamento real passam a exercitar `secoes`.
- A decisão D7 da change arquivada ganha nota de revisão: ela continua correta
  sobre o rollback (`unico` permanece disponível), mas a parte sobre a suíte
  deixa de valer.

## Capabilities

### Modified Capabilities

- `test-verification-baseline`: a suíte passa a exercitar o modo de geração de
  produção, e o modo legado passa a ser declarado por teste, não imposto
  globalmente.

## Non-goals

- **Remover o modo `unico`.** Ele é o caminho de rollback e continua suportado
  em produção; o que muda é o padrão da suíte.
- Alterar qualquer comportamento de produção. `server.js:4050` já lê
  `CONTEUDO_MODO` por chamada, não na carga do módulo — nada no servidor precisa
  mudar.
- Aumentar cobertura de código. O número de testes pode até cair se algum
  herdado for consolidado; o que sobe é o que eles provam.
- Nenhuma dependência npm nova.

## Impact

- `tests/setup-env.js` — a linha do modo
- os arquivos de teste que passarem a declarar o modo explicitamente
- `tests/__mocks__/openai.js` — só se for preciso um helper novo para respostas
  por seção
- `openspec/changes/archive/2026-10-25-conteudo-completo-por-secoes/design.md` —
  nota de revisão na D7
- Gap **G07** (Testes) do PROJECT.md §9: é esta change que move a agulha dele
