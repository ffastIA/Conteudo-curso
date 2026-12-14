## Context

`GET /api/estimativa` (`server.js`) atende três etapas: `pesquisa-modulos`,
`conteudo` e `revisao`. Qualquer outra recebe HTTP 400. A contagem de unidades
vive na rota — é ela que tem a sessão e o disco —, e `custo.estimarEtapa`
resolve **um** perfil de `custo.PERFIS`, multiplicando tokens por unidade e
aplicando o fator de calibração da etapa.

O que existe hoje para as duas etapas desta change:

- **Etapa 2 — pesquisa do curso** (`GET /api/search`): uma chamada de economia
  (`lerTemasDosObjetivos`) e depois N consultas com o modelo de pesquisa, onde
  N é o planejado limitado pelo teto do perfil (Econômico 2, Padrão 4, Premium
  5), mais uma consulta se a BNCC estiver ativa. **Não tem perfil** em
  `custo.PERFIS`.
- **Etapa 2.5 — curadoria** (`GET /api/curadoria/extrair` e
  `/api/curadoria/consolidar`): extração com o modelo de economia, uma chamada
  por achado da pesquisa, e uma consolidação com o modelo de pesquisa. **Tem os
  dois perfis** (`curadoria-extracao`, `curadoria-consolidacao`), mas nenhuma
  rota os alimenta.

A chave de calibração de cada etapa é derivada do caminho da requisição pelo
middleware de observabilidade (`server.js:784`): `/api/search` → `search`,
`/api/curadoria/extrair` → `curadoria_extrair`. A rota de estimativa já faz esse
tipo de tradução para a revisão (`revisao` → `revisao-qualidade`).

## Goals / Non-Goals

**Goals:**
- Estimativa para as Etapas 2 e 2.5 com a unidade certa (consulta, não aula).
- Uma etapa poder somar mais de um perfil de consumo.
- Os números por unidade saírem de uso real medido, não de chute.

**Non-Goals:**
- Mudar quantas consultas cada perfil abre, ou o que as etapas geram.
- Estimativa para etapas que não chamam a API.
- Trocar a faixa (0,7–1,6) ou o mecanismo de calibração.

## Decisions

**1. Compor perfis em vez de criar um perfil "gordo".**
Nova função em `custo.js` que recebe uma lista de partes
(`[{ etapa, unidades }, …]`), chama `estimarEtapa` para cada uma e soma tokens
e custo, devolvendo uma faixa só.
*Alternativa descartada:* um perfil único de pesquisa do curso com os tokens da
chamada de economia já embutidos. Descartada porque as duas partes usam modelos
de papéis diferentes (`pesquisa` e `economia`): embutir faria a conta errar
sempre que o roteamento por papel mudasse — e mudar o modelo por papel é
exatamente o que a governança de custo faz.

**2. A contagem de unidades continua na rota.**
`custo.js` não lê disco nem sessão, e não deve passar a ler. A rota é quem sabe
quantos achados a pesquisa guardou e qual o teto do perfil ativo.

**3. Nomes de etapa da API: `pesquisa-curso` e `curadoria`.**
Não espelhar o caminho interno (`search`), que é herança do nome antigo e
confunde com `pesquisa-modulos`. A tradução para a chave de calibração
(`search`, `curadoria_extrair`, `curadoria_consolidar`) fica no mesmo mapa
`etapaRota` que a rota já usa.

**4. Cada parte calibra pela sua própria etapa.**
A parte das consultas usa o fator de `search`; a extração, o de
`curadoria_extrair`. A chamada de economia que lê os temas entra na soma sem
fator próprio: ela é marcada `semCalibracao` no gasto (`orcamento.js:830`),
justamente para não ensinar ao estimador que a Etapa 2 é barata.

**5. Os tokens por unidade saem de medição, não de estimativa de mesa.**
Os perfis da curadoria foram escritos junto com aquela change e nunca foram
conferidos contra uso real. `uso.json` do projeto grava consumo por etapa
(`registrarConsumo`), então há de onde tirar. Fixar número sem medir produziria
estimativa com cara de precisão e sem lastro — pior que não ter estimativa.

## Medição (amostra de 10/12/2026)

Fonte: os logs de geração (`scr/geracao_log.json[l]`) de cursos reais já
gerados — 2934 chamadas brutas, **619 descartadas como duplicatas** (pastas de
curso copiadas repetem as mesmas chamadas; a deduplicação é por `traceId`).
Sem descartá-las, a extração da curadoria vinha com o dobro de peso na faixa
mais barata e puxava a média para baixo.

**Aferição do método:** o perfil `pesquisa-modulos`, que já existia, declara
19.000/1.700 tokens; o medido é 19.235/1.844 (n=26). O perfil bate com a média
por chamada, então é essa a estatística que os perfis novos usam — e é a certa
para somar sobre N unidades.

| Etapa (chave de log) | n | entrada (média) | saída (média) | faixa de entrada |
|---|---|---|---|---|
| `search` — consulta | 36 | 19.330 | 1.335 | 18.860 – 19.982 |
| `search` — temas dos objetivos | 2 | 672 | 253 | 672 – 672 |
| `curadoria_extrair` | 23 | 4.922 | 1.011 | 265 – 17.677 |
| `curadoria_consolidar` | 4 | 7.620 | 1.252 | 4.167 – 10.537 |

As duas populações de `search` se separam sozinhas: a leitura dos temas usa o
modelo de economia e gasta ~672 tokens; a consulta usa o de pesquisa e gasta
~19.300. Elas dividem a mesma chave de log porque esta é derivada do caminho
(`/api/search`), não da chamada.

**Correção dos perfis da curadoria**, escritos de mesa na change que os criou e
nunca conferidos: `curadoria-extracao` ia de 2.000/400 para 4.900/1.000 — a
saída estava 2,5× subestimada; `curadoria-consolidacao` ia de 6.000/1.200 para
7.600/1.250.

**Confiança, honestamente:** `search`→consulta (n=36) é sólido e concentrado.
Os outros três são amostras pequenas. A extração varia 66× entre a menor e a
maior chamada, porque o seu insumo é o achado de uma consulta e há consultas
quase vazias; a média é a estimativa certa para o total, mas não descreve
nenhuma chamada típica. Com n=2 e n=4, `temas-objetivos` e a consolidação valem
pelo que são: melhores que o chute anterior, e ainda dentro da faixa 0,7–1,6.

**O fator de calibração não corrige isto.** `fatorCalibracao` é de escopo
`unidade` e o que está gravado para estas etapas é de escopo `chamada`, que
`fatorDe` recusa cruzar — logo vale 1, e os números do perfil carregam a
estimativa sozinhos. Não há risco de correção dupla, e também não há rede: se o
perfil errar, a estimativa erra.

**Fora da conta, deliberadamente:** `curadoria_pesquisa-complementar` (n=10) é
disparada à mão pelo usuário, que digita um tema e clica para adicioná-lo. Não
faz parte do fluxo automático da Etapa 2.5 e por isso não entra na estimativa
que antecede a etapa.

## Risks / Trade-offs

- **Perfil chutado dá falsa confiança** → os números de `pesquisa-curso` e a
  revisão dos da curadoria saem de `uso.json` de um curso real, e a tarefa de
  medição vem antes da de exibir na tela.
- **A conta da curadoria depende da pesquisa já gravada** → sem pesquisa, a
  estimativa é zero unidades e a tela diz que a Etapa 2 vem antes; o spec cobre
  esse caso explicitamente, porque o ramo `else` de hoje devolveria um número
  tirado da quantidade de aulas.
- **Cache de pesquisa** → consulta servida pelo cache custa zero, e a estimativa
  não sabe disso de antemão. Fica como superestimativa consciente; a faixa
  mínima (0,7) já absorve parte, e o texto da tela continua dizendo "estimativa".

## Migration Plan

Mudança aditiva: nenhuma etapa existente muda de conta, nenhum dado gravado
muda de forma. Reverter é remover o perfil novo e os dois ramos da rota.

## Open Questions

- A estimativa da Etapa 2 deve somar a tarifa por chamada da busca web
  (`web_search`), que já tem requisito próprio em `cost-estimation`? A conta de
  hoje para `pesquisa-modulos` não a inclui; manter a simetria é o padrão, mas
  vale confirmar com uso real se a diferença é visível.
