# Tasks

> Ordem deliberada: o mecanismo antes da interface. Ligar o controle primeiro
> produziria um botão que não faz nada — e um teste de interface que passa sem o
> efeito existir.

## 1. Contagem e delimitador (`conteudo-secoes.js`, módulo puro)
- [x] 1.1 `PALAVRAS_POR_EXEMPLO = 400`, marcada no código como **não medida**
- [x] 1.2 `contarExemplos(texto)` — conta blocos `#### Exemplo N`
- [x] 1.3 `contarPalavrasSemExemplos(texto)` — remove só os blocos numerados,
  preservando a prosa de `### Exemplos práticos`
- [x] 1.4 `EXEMPLOS_ESCOPO` / `EXEMPLOS_QTD_PADRAO` e normalização da escolha
- [x] 1.5 `exemplosPorSecao(secoes, {escopo, quantidade})` — atribuição mecânica
  no escopo `objetivo`
- [x] 1.6 Módulo continua sem `require` e sem `process.env`

## 2. Roteiro e verificação (`conteudo-secoes.js`)
- [x] 2.1 `parseRoteiroAula` lê o campo `exemplos` por seção (ausência é válida)
- [x] 2.2 No escopo `por aula`, valida a soma e recusa com
  `aoRejeitar({motivo: 'exemplos-divergentes', ...})`
- [x] 2.3 `verificarCompletude` compara presentes × declarados por seção
- [x] 2.4 A checagem de `curta` passa a usar `contarPalavrasSemExemplos`

## 3. Prompts (`skills.js`)
- [x] 3.1 `secaoConteudoSkill` exige N blocos `#### Exemplo N`; com 0, nenhuma
  instrução de artefato é emitida
- [x] 3.2 `roteiroAulaSkill` pede o campo `exemplos` **só** no escopo `por aula`,
  com o total a distribuir; correção guiada na retentativa
- [x] 3.3 `expandirSecaoSkill` não pede exemplos adicionais além do declarado
- [x] 3.4 `conteudoSkill` (passada única) honra a quantidade

## 4. Servidor (`server.js`)
- [x] 4.1 `metaMaxPorObjetivo()` desconta a parcela de exemplos (pior caso) e
  avisa quando limita
- [x] 4.2 Helpers de leitura da config com normalização e padrões
- [x] 4.3 Repasse de escopo/quantidade a roteiro, seção e expansão
- [x] 4.4 `POST /api/orientacoes` estendido, com comentário sobre o nome ficar
  estreito para o que a rota passa a gravar

## 5. Interface (`public/`)
- [x] 5.1 `index.html`: escolha única de escopo + `<select>` 0–3, abaixo de
  "Orientações ao Instrutor", seguindo o padrão de `.nivel-check` e `modalidade`
- [x] 5.2 `app.js`: coleta e envio junto das orientações
- [x] 5.3 `app.js`: restauração do projeto repopula as duas opções
- [x] 5.4 `app.js`: mudar escopo ou quantidade invalida a prévia aprovada
  (mesma regra de `orientacoes` em `app.js:1258`)

## 6. Testes
- [x] 6.1 Unitário: `contarPalavrasSemExemplos` ignora os blocos e **preserva** a
  prosa da subseção (pune remoção ampla demais)
- [x] 6.2 Unitário: com 0 exemplos a contagem é idêntica a `contarPalavras`
- [x] 6.3 Unitário: roteiro sem o campo `exemplos` continua aceito
- [x] 6.4 Unitário: soma divergente recusada com o motivo certo; soma correta
  aceita
- [x] 6.5 Propriedade: para teto × nível × escopo × 0–3 exemplos, a soma cabe no
  teto do modelo
- [x] 6.6 Integração: seção rica em exemplo não é marcada `curta`
- [x] 6.7 Integração: declara 2, entrega 1 → incompleta
- [x] 6.8 Integração: "por aula" com soma errada é corrigido na 2ª tentativa sem
  cair na passada única — ancorado no `modo` registrado
- [x] 6.9 Cada correção verificada contra o bug revertido

## 7. Documentação
- [x] 7.1 `.env.example`: `PALAVRAS_POR_EXEMPLO`, marcado como não medido
- [x] 7.2 `PROJECT.md §3.4`: a parcela de exemplos no orçamento e o acoplamento
- [x] 7.3 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 7.4 `npx openspec validate --specs` sem erro

## 8. Decisões tomadas durante a implementação

- **Exemplo faltando rebaixa a `curta`, não a `incompleta`** (a spec foi
  corrigida). `incompleta` bloqueia as etapas seguintes e designa saída
  quebrada; faltar artefato é ambição não alcançada, que é o que `curta`
  significa — e `curta` já dispara a passada de expansão.
- **`EXEMPLOS_QTD_PADRAO` fixado em 0 no `tests/setup-env.js`**, com o motivo
  ao lado: o modelo simulado devolve texto enlatado e nunca produziria
  `#### Exemplo N`, então o padrão de produção faria dezenas de testes falharem
  por um motivo alheio ao que testam. O padrão de produção é exercido em
  `tests/integration/exemplos-artefato.test.js`, com fixtures que trazem
  artefatos.
- **`contarObjetivos` não foi criada.** O callback `aoRejeitar` já carrega a
  contagem; uma função exportada a mais seria código morto.
- **Interface testada estruturalmente mais um DOM mínimo.** O projeto não tem
  jsdom e roda em `testEnvironment: 'node'`; nova dependência exige aprovação.
  A lógica de exclusividade, que é comportamento, é executada de verdade.

## 9. Corrigidos de passagem

- `scripts/gerar-catalogo-prompts.js` ganhou valores numéricos para `exemplos`,
  `exemplosDaAula` e `exemplosPresentes`: sem eles o catálogo documentaria os
  prompts sem a instrução de artefato, que é o padrão do produto.
- Crase tripla dentro de um bloco JSDoc abre um trecho de código que engole as
  tags seguintes — o `lint:docs` pegou. Escrito "três crases" por extenso, como
  `blocoDeCodigoAberto` já fazia.
