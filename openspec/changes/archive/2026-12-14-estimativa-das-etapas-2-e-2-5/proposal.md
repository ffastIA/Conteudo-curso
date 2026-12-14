## Why

As Etapas 2 (pesquisa do curso) e 2.5 (curadoria de temas) são as únicas etapas
geradoras sem nenhuma estimativa de custo. `GET /api/estimativa` recusa as duas
com HTTP 400, e a tela as inicia sem dizer quanto vão custar — justamente as
etapas cujo preço o usuário mais mudou de um curso para o outro, porque a
change `objetivos-governam-o-conteudo` passou a abrir uma consulta por tema dos
objetivos. Sem estimativa, a trava de orçamento e o aviso de saldo não valem
para elas: o disjuntor só descobre o gasto depois de gastá-lo.

Origem: tarefa 9.1 da change `objetivos-governam-o-conteudo`, fechada lá como
escopo além daquela change.

## What Changes

- Perfil de consumo para a pesquisa do curso (Etapa 2), hoje inexistente em
  `custo.PERFIS`, com a **consulta** como unidade.
- `GET /api/estimativa` passa a aceitar `etapa=pesquisa-curso` e
  `etapa=curadoria`, contando unidades pela regra de cada uma:
  - pesquisa do curso: o número de consultas que a etapa realmente abrirá —
    as planejadas, limitadas pelo perfil de custo (Econômico 2, Padrão 4,
    Premium 5), mais a consulta de referências educacionais quando a BNCC está
    ativa;
  - curadoria: uma extração por consulta com achados, mais uma consolidação.
- A estimativa de uma etapa passa a poder **somar mais de um perfil**: hoje
  `estimarEtapa` resolve um perfil só, e as duas etapas gastam em dois papéis
  (a chamada de economia que lê os temas dos objetivos, e as consultas de
  pesquisa; a extração e a consolidação).
- A tela das Etapas 2 e 2.5 mostra a estimativa antes de iniciar, como já
  fazem as Etapas 4, 5 e 6, e respeita o aviso de saldo insuficiente.

## Capabilities

### New Capabilities

Nenhuma. A estimativa já é uma capability existente; o que falta é cobertura
de duas etapas.

### Modified Capabilities

- `cost-estimation`: o requisito "Estimativa prévia de custo" lista hoje apenas
  pesquisa por módulo, conteúdo e revisão. Passa a incluir a pesquisa do curso e
  a curadoria, e a admitir etapa cuja estimativa soma mais de um perfil.

`cost-profiles` **não** entra: o limite de consultas por perfil já é requisito
lá e não muda. O que muda é a estimativa passar a respeitá-lo, e isso é
requisito de `cost-estimation`.

## Impact

- `custo.js`: novo perfil de consumo e composição de perfis em `estimarEtapa`.
- `server.js`: rota `GET /api/estimativa` — contagem de unidades das duas etapas.
- `public/app.js` e `public/orcamento.js`: exibição da estimativa nas Etapas 2
  e 2.5.
- Nenhuma dependência nova. Nenhuma mudança no que as etapas geram: só no que
  é dito ao usuário antes de elas começarem.

## Non-goals

- Mudar o número de consultas, o modelo usado ou o conteúdo das Etapas 2 e 2.5.
  Esta change mede o que já existe; quem decide o tamanho da pesquisa é o perfil
  de custo, e isso fica como está.
- Estimativa para etapas que não chamam a API (importação, exportação, score
  determinístico).
- Precisão maior que a faixa já praticada (`FAIXA_MIN` 0,7 — `FAIXA_MAX` 1,6):
  estimativa continua sendo faixa calibrada, não previsão.
- Cobrar a tarifa por chamada da ferramenta `web_search` dentro desta conta —
  ela já tem requisito próprio em `cost-estimation` e segue valendo igual.
