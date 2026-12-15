# Gerador de Conteúdo Educacional — Guia Geral do Projeto

> **Propósito deste arquivo:** referência canônica para qualquer contribuição ao projeto — novas funcionalidades, proposals OpenSpec, refatorações ou integrações. Leia antes de propor qualquer mudança.

---

## 1. O que é o sistema

Aplicação web que **automatiza a criação de material didático completo** para cursos de formação tecnológica profissional. A partir de uma especificação básica (nome, público-alvo, carga horária, objetivos), o sistema produz ementa, planos de ensino e de aula, conteúdo técnico por aula, relatório de qualidade pedagógica e PPC (Projeto Pedagógico de Curso). Todo entregável é exportado como `.docx` formatado.

**Público-alvo do sistema:** instrutores, coordenadores pedagógicos e gestores de cursos técnicos que precisam produzir material didático de qualidade em tempo reduzido.

**Domínio do conteúdo gerado:** cursos livres de formação tecnológica profissional para adultos; com suporte opcional a educação básica (EF1, EF2, Ensino Médio) via alinhamento BNCC.

---

## 2. Estado atual do projeto

### 2.1 Pipeline implementado (etapas 0–7)

| # | Etapa | Endpoint | Status |
|---|-------|----------|--------|
| 0 | Base Pedagógica (BNCC) | `GET /api/bncc`, `POST /api/bncc/selecionar`, `POST /api/bncc/pular` | ✅ Implementado |
| 1 | Configuração do curso + Metodologia + Ementa | `POST /api/config`, `GET /api/metodologia` (SSE), `POST /api/metodologia/confirmar` | ✅ Implementado |
| 2 | Pesquisa web geral + pesquisa por módulo | `GET /api/search` (SSE), `GET /api/pesquisa-modulos` (SSE), `GET /api/pesquisa-modulos/status`, `POST /api/pesquisa-modulos/pular` | ✅ Implementado |
| 2.5 | Curadoria de Temas | `GET /api/curadoria/extrair` (SSE), `GET /api/curadoria/consolidar` (SSE), `POST /api/curadoria/confirmar`, `GET /api/curadoria/pesquisa-complementar` (SSE) | ✅ Implementado |
| 3 | Plano de ensino | `GET /api/plano-ensino` (SSE) — exige catálogo de temas aprovado | ✅ Implementado |
| 4 | Plano de aulas | `GET /api/plano-aula` (SSE) | ✅ Implementado |
| 5 | Conteúdo por aula | `GET /api/conteudo` (SSE), `POST /api/conteudo/preview/aprovar` (aprova a pré-visualização de uma aula; **opcional** — gerar todas as aulas não passa por ela, ver capability `aula-preview`; grava `scr/preview_aprovado.txt`) | ✅ Implementado |
| 5★/6 | Revisão de qualidade + Aplicação de melhorias | `GET /api/revisao-qualidade` (SSE), `POST /api/aplicar-melhorias`, `GET /api/aplicar-melhorias/confirmar` (SSE) | ✅ Implementado |
| 7 | Agente de Qualidade Pedagógica + PPC | `GET /api/qualidade` (SSE), `GET /api/ppc` (SSE) | ✅ Implementado |

A **Etapa 2.5 (Curadoria de Temas)** fica entre a pesquisa e o plano de ensino
e é **obrigatória**, não opcional: `extrair` tira tópicos de cada consulta da
pesquisa (mais uma busca dedicada aos objetivos do curso), `consolidar` os
funde num catálogo único classificado por nível, a tela pausa o fluxo para o
usuário marcar por checkbox o que entra no curso, e `confirmar` grava as
decisões. `pesquisa-complementar?tema=X` acrescenta um tema que faltou. O gate é
explícito: `GET /api/plano-ensino` recusa sem `scr/catalogo_temas.json` e recusa
se nenhum tema estiver selecionado — o humano decide o escopo antes que qualquer
plano seja gerado. Como as quatro rotas SSE da curadoria e da Etapa 3, essa
recusa chega como evento `error` em resposta 200 (contrato `sse-error-contract`:
`EventSource` não lê corpo de resposta não-200, e um 4xx vira "erro de conexão"
na tela); a do tema duplicado leva `status: 409` no evento, e a tela realça a
linha do tema que já está no catálogo. Ver as capabilities `curadoria-temas`,
`curadoria-ui` e `curadoria-pesquisa-objetivos` (a antiga `curadoria-extracao`
foi aposentada em 15/12/2026: os três requisitos dela duplicavam
`curadoria-temas`).

O gate tem um segundo tempo, na saída: gerado o plano de ensino, a Etapa 3 confere
mecanicamente se cada tema aprovado foi nomeado no texto, pelo nome ou por um
sinônimo. Faltando tema, refaz o plano **uma** vez com os ausentes nomeados no
prompt; faltando ainda, entrega com aviso na tela e no log nomeando quem ficou de
fora. Marcar o tema na curadoria e vê-lo sumir do curso em silêncio era possível
até 15/12/2026 — e o plano de ensino é a referência das Etapas 4 e 5, então o tema
sumia do plano de aula e do conteúdo junto.

**O que se ensina vem dos objetivos; a metodologia governa a forma.** Essa
hierarquia atravessa as Etapas 2 e 2.5:

- **Âncora das consultas.** Antes de buscar, a Etapa 2 chama
  `temasDosObjetivosSkill` (modelo de economia) e usa os temas dos objetivos
  como assunto das consultas. O nome do curso só identifica o projeto — antes
  ele era o assunto de quatro das cinco consultas, e um nome-rótulo
  ("Rascunho v2") levava a pesquisa inteira para outro campo. O teto de
  consultas derivadas dos objetivos é `CURADORIA_MAX_CONSULTAS_OBJETIVOS`
  (padrão 4); acima dele os temas restantes entram na última consulta, nenhum
  fica sem ser pesquisado.
- **Parada por divergência.** Se nome ou público-alvo descrevem outro assunto,
  a Etapa 2 emite o evento SSE `divergencia` e **para antes de gastar
  qualquer busca**; a tela mostra o conflito campo a campo e o usuário corrige
  ou confirma (`?confirmarDivergencia=1`, lembrada na sessão para os mesmos
  valores). Falha da leitura dos temas não bloqueia a etapa: a pesquisa segue
  sem âncora.
- **Eixo.** Cada consulta e cada tópico extraído carrega `eixo`: `conteudo` (o
  que o aluno aprende) ou `didatica` (como se ensina). A `frequencia` do
  catálogo é calculada só sobre as consultas de conteúdo — contar as de
  didática no denominador premiava justamente o ruído.
- **`sugerido`, nesta ordem:** tema citado nos objetivos → sempre `true`
  (`origem: "objetivo"`, marcado na tela com selo próprio); tema de
  `eixo: "conteudo"` com `frequencia >= 0.4` → `true`; tema de
  `eixo: "didatica"` → `false` (continua no catálogo, apenas não sugerido).
- **Enquadramento nos prompts.** `pedagCtxBlock(...)` emite, junto da
  metodologia, a frase que diz que ela governa a FORMA do ensino e não o
  assunto — em todas as skills que recebem contexto pedagógico.

A numeração acima é a usada na navegação do frontend (`data-step` em
`public/index.html`, onde a curadoria é `data-step="25"`). As etapas 8 (slides via Gamma), 9 (roteiros de vídeo) e
10 (vídeo com avatar via HeyGen) foram removidas do produto no commit
`6a2470d`; a numeração das demais foi preservada para não invalidar as
referências em specs arquivadas.

Endpoints transversais (não amarrados a uma etapa específica):
`GET /api/escolher-pasta` (seletor nativo de pasta, só em loopback),
`GET /api/sessao` (há projeto nesta sessão do servidor? a interface usa para
avisar que a sessão caiu),
`GET /api/tokens` (consumo acumulado), `GET /api/consumo` (tokens por modelo e
valor em US$ pela tabela de preços), `GET /api/estimativa` (tokens e custo
estimados antes de pesquisa do curso, curadoria de temas, pesquisa por módulo,
conteúdo e revisão; a unidade da pesquisa do curso e da curadoria é a **consulta**,
não a aula, e as duas somam dois perfis de consumo porque gastam em papéis
diferentes — etapa fora da lista é recusada com 400 que nomeia as aceitas),
`POST /api/carregar-projeto` (retomar projeto existente),
`POST /api/importar` + `POST /api/importar/confirmar` (reimportar `.docx`
editado), `POST /api/export/:step` (exportar qualquer etapa),
`POST /api/finalizar-conteudo`, `GET /api/aulas` (aulas do plano e estado de
conclusão por aula — é o que a UI lê para montar o progresso real depois de uma
queda de conexão), `POST /api/orientacoes` (atualiza as orientações ao instrutor
sem re-submeter o formulário de configuração) e `GET /api/dev/seed` (dados de
exemplo, só com `ENABLE_DEV_SEED=true`).

**Contagem de endpoints:** `server.js` registra 38 handlers (37 sempre ativos
mais `/api/dev/seed`, condicional). Reproduza com
`grep -cE "^\s*app\.(get|post|put|delete|patch)\(" server.js`. Um teste
(`tests/unit/docs-sincronizadas.test.js`) falha se este número, o cookie ou a
lista de rotas do README divergirem do código.

### 2.2 Changes OpenSpec ativas

**Nenhuma.** Em 14/12/2026 as oito changes que ainda estavam ativas foram
sincronizadas e arquivadas; em 15/12/2026, mais seis fecharam as contradições
entre capabilities. Todas as propostas vivem em `openspec/changes/archive/`. O
estado atual do sistema está descrito pelas capabilities em `openspec/specs/`
(validadas via `openspec validate --all`), que são a fonte de verdade — prefira
consultá-las a este arquivo para o detalhe de um requisito específico.

As seis de 15/12 saíram de uma auditoria das 17 contradições listadas no manual
de regras de negócio. Todas as 17 eram reais; nenhuma era falso positivo. Quatro
mexeram em código — a curadoria aposentou a capability `curadoria-extracao`
(60 → 59 capabilities), o tema duplicado passou a ser realçado na tabela, o plano
de ensino passou a conferir a cobertura dos temas aprovados e o último corte por
caracteres saiu da avaliação. Duas foram só de spec: `alinhar-specs-ao-codigo`
corrigiu dez capabilities que descreviam parâmetros, mensagens e fluxos
inexistentes, e `pasta-de-projeto-validada-nas-specs` descreveu por inteiro a
validação da pasta de projeto.

Nove tarefas de **verificação em tela** foram arquivadas em aberto, porque
dependem de gerar curso de verdade e nenhuma delas bloqueia código: a
reconexão do SSE sob queda de rede, a restauração da sessão após reiniciar o
servidor, as mensagens da Etapa 2.5 sem catálogo, as estimativas das Etapas 2
e 2.5 contra o gasto real, o catálogo regerado sob a nova hierarquia de
objetivos, a prévia de aula com os fechamentos no lugar, a taxa de expansão da
Etapa 5 após a recalibração da meta, o anúncio das aulas refeitas por mudança
de dimensionamento e a segunda tentativa do plano de ensino por tema não
coberto. Cada uma segue marcada no `tasks.md` da sua change arquivada; quem
rodar o próximo curso pode fechá-las na origem.

---

## 3. Arquitetura técnica

### 3.1 Stack

```
Backend:   Node.js 18+ + Express 4.18
Frontend:  Vanilla JS + HTML5 + CSS3 (sem frameworks)
IA:        OpenAI SDK v4 (maxRetries: 0 — espera de 429 e novas tentativas no helper comRateLimit)
Docs:      docx v9 (geração) + mammoth v1 (extração de .docx importado)
Testes:    Jest 30.4.2 + Supertest 7.2.2
Protocolo: Server-Sent Events (SSE) para todas as operações assíncronas
Sessão:    cookie HttpOnly + SameSite=Lax (`sessionId`) → objeto in-memory `sessions[sessionId]`
Logs:      logger JSON próprio (`logger.js`); observabilidade opcional via Langfuse autohospedado (`observabilidade.js`)
```

### 3.2 Modelos de IA em uso

| Modelo/Serviço | Casos de uso |
|--------|-------------|
| `gpt-4o-mini` (`OPENAI_ECONOMY_MODEL`) | Todas as skills de geração de texto: ementa, planos, revisão de qualidade, aplicação de melhorias, metodologia, qualidade pedagógica, PPC |
| `gpt-4o-mini` (`OPENAI_CONTENT_MODEL`) | Conteúdo das aulas (roteiro da aula, seções e expansão); herda o modelo de economia quando a variável não existe |
| `gpt-4o` (`OPENAI_RESEARCH_MODEL`) | Pesquisa web (geral e por módulo) pela Responses API com a ferramenta `web_search` — `gpt-4o-search-preview` foi descontinuado e `chat.completions` + `web_search_options` retorna 400 (ver `docs/decisoes/pesquisa-api.md`). O fallback sem busca só roda por decisão do usuário e fica rotulado (`legado`/`sem_web`) |

Os modelos ficam em `config/modelos.js` (padrão atual, sobrescrito por
`OPENAI_RESEARCH_MODEL`, `OPENAI_CONTENT_MODEL` e `OPENAI_ECONOMY_MODEL`) e os
preços por milhão de tokens em `config/precos-modelos.json`, usados na
estimativa de custo e no painel de observabilidade.

### 3.3 Mapa de arquivos

```
server.js          — Express + 38 handlers REST/SSE + DOCX builder + persistência
skills.js          — 29 skills de prompt ({model, system, user})
bncc-data.js       — 400+ competências/habilidades BNCC (EF1, EF2, EM)
conteudo-secoes.js — geração do conteúdo por seções (roteiro da aula, seções, estado completa/curta/incompleta)
fundamentacao.js   — dossiê de fontes por aula, citações [F#] e referências montadas pelo sistema
pesquisa-cache.js  — cache local das consultas de pesquisa web (.cache-pesquisa/, chave = hash do prompt; ver docs/otimizacao-de-tokens.md)
avaliacao.js       — orçamento de tokens e map-reduce da avaliação sobre o conteúdo integral
observabilidade.js — traces e scores das chamadas ao LLM (Langfuse via OTLP, opcional); atributos de trace do v4 (sessão, nome, tags, ambiente, release) em todo span (`langfuse-trace-attributes`)
custo.js           — estimativa de custo, trava de orçamento e disjuntor
logger.js          — logs JSON estruturados (LOG_LEVEL) com reqId e sem segredos
docx-markdown.js   — Markdown → elementos docx (listas, tabelas, código, links)
config/            — modelos.js (modelos por ambiente) e precos-modelos.json e cambio.json (cotação do dólar)
public/index.html  — Frontend HTML (Etapas 0–7, formulários, log panels)
public/app.js      — Frontend JS (SSE streaming, BNCC UI, navegação entre etapas, estimativas)
public/markdown.js — Análise e renderização de Markdown, compartilhada com o gerador de .docx
public/style.css   — Estilos (card-based, responsivo)
openspec/specs/    — 59 capabilities canônicas e validadas (fonte de verdade atual do sistema)
openspec/changes/  — Changes do OpenSpec (ativas e arquivadas em changes/archive/)
docs/              — decisões (docs/decisoes), guia do Langfuse e linha de base do curso de referência (docs/baseline)
scripts/           — Smoke da pesquisa, geração da linha de base, dataset do Langfuse e criptografia do .env
saídas/            — Fallback apenas para projetos legados sem `pastaProjeto` definida ({curso-slug}/*.txt e *.docx)
tests/             — Testes unitários (skills, custo, logger, markdown…) e de integração (endpoints, SSE)
```

---

### 3.4 Orçamento de saída: o teto deriva do pedido

O `max_tokens` de cada chamada de geração é **derivado do tamanho declarado no
pedido**, não um número fixo por etapa:

```
max_tokens = min( teto do modelo, ceil(metaPalavras × TOKENS_POR_PALAVRA × MARGEM) )
```

Um teto fixo era simultaneamente excessivo para a seção pequena e insuficiente
para a grande: com 4.000 fixos, uma seção de 600 palavras tinha folga inerte e
uma de 2.160 estourava com 3% de margem — e seções grandes acontecem por desenho
sempre que a aula é longa e tem poucos objetivos, porque `roteiroAulaSkill` cria
uma seção por objetivo.

A conta fecha por construção. `metaPorObjetivo` limita cada objetivo a
`PALAVRAS_MAX_POR_OBJETIVO`, e `metasPorSecao` só aplica pesos ≤ 1, então
nenhuma seção pede mais que esse teto; e o teto efetivo é sempre
`min(configurado, palavrasQueCabem(teto do modelo))` — nenhum valor de ambiente
consegue produzir um pedido que não caiba. Com os padrões: 1.200 × 1,8 × 1,25 =
2.700 < 16.000.

A invariante é **por chamada**, e cada seção é uma chamada. Por isso o total da
aula pode crescer sem limite com o número de objetivos — 12 objetivos geram 12
pedidos de 1.200, nunca um de 14.400.

Quem limita esse total é o outro fator: `MAX_OBJETIVOS_POR_AULA`. O tamanho da
aula é `(objetivos + 1) × PALAVRAS_MAX_POR_OBJETIVO`, então 12 e 1.200
autorizam ~15.600 palavras. O teto **não** protege contra truncamento — a
invariante acima já faz isso, e vale igual com 2 ou com 12 objetivos; o que ele
limita é custo, tempo e tamanho do documento final.

O limite é dito ao modelo em `roteiroAulaSkill` e conferido por
`parseRoteiroAula`, que conta só as seções de `tipo === 'conteudo'`: síntese e
quadro sinótico não são objetivos de aprendizagem, e contá-los faria uma aula de
12 objetivos somar 14 seções e ser recusada por um limite de 12. Na recusa por
excesso, a retentativa informa ao modelo quantos ele declarou e manda agrupar —
mesmo padrão de `planLessonsSkill`. Reenviar o prompt idêntico era a mesma
jogada de dados com o mesmo dado, e a segunda recusa rebaixa a aula ao modo de
passada única. Acima de `MAX_SECOES_ABSOLUTO` (20, não configurável) o roteiro é
recusado como resposta degenerada, antes de qualquer juízo pedagógico.

| Variável | Padrão | O que controla |
|---|---|---|
| `PALAVRAS_MAX_POR_OBJETIVO` | 1200 | tamanho da **prosa**; teto por objetivo, do qual se descontam os artefatos de exemplo, e o piso pedido é 80% do resultado. A duração da aula **não** entra na conta. **Calibrado por medição** — ver abaixo |
| `MAX_OBJETIVOS_POR_AULA` | 12 | seções de objetivo no roteiro (síntese e sinótico não contam); limita o total da aula, não o truncamento |
| `PALAVRAS_POR_EXEMPLO` | 400 | espaço reservado para cada artefato de exemplo. **Não medido** — a linha de base não tem artefatos |
| `MAX_TOKENS_AULA` | 16000 | teto de saída do modelo (gpt-4o-mini não entrega mais) |
| `TOKENS_POR_PALAVRA` | 1.8 | conversão; medido em 1,547 na linha de base |
| `MARGEM_ORCAMENTO` | 1.25 | folga sobre o pedido |
| `META_PALAVRAS_MIN` | 800 | piso por aula |
| `FATOR_NIVEL_BASICO` / `_AVANCADO` / `_PADRAO` | 0.9 / 1.15 / 1 | calibração pedagógica por nível; definir um não altera os outros |
| `FATOR_EXPANSAO_REESCRITA` | 1.3 | quanto se espera que a aula cresça ao ser reescrita; decide se a Etapa 6 autoriza reescrita integral |

**Dimensionamento por objetivo, não por duração.** O roteiro cria uma seção por
objetivo de aprendizagem, então é o objetivo que determina quanto material é
preciso; o relógio governa o ritmo da exposição, não o volume do apoio ao
instrutor. Síntese e quadro sinótico pesam metade, por consolidarem em vez de
ensinar conteúdo novo.

O modelo anterior (`minutos × densidade`, repartido entre as seções) tinha o
efeito perverso de a aula **mais ambiciosa** sair **mais rasa** em cada ponto:
60 min com 2 objetivos dava 900 por objetivo; com 5 objetivos, 360. Agora o
total da aula é consequência de quantos objetivos ela tem.

**A meta é uma faixa, e o padrão vem de medição.** `faixaDaMeta` deriva o piso
da meta pelo mesmo `FATOR_MINIMO` que a verificação de completude cobra, e é o
piso que `secaoConteudoSkill` e `roteiroAulaSkill` declaram ao modelo junto do
teto. Só o teto dimensiona o orçamento de saída.

Até 10/12/2026 o prompt dizia "NO MÁXIMO N palavras" e a verificação reprovava
abaixo de `N × 0,8`: o pedido não tinha piso, e o modelo era reprovado por
obedecer ao teto. Com teto de 6.000 (meta efetiva de 4.500 por seção), as 20
aulas de um curso saíram marcadas `curta` entregando mediana de 1.234 palavras
por seção; 108 das 127 seções foram para a passada de expansão, dobrando o custo
da etapa, e nenhuma aula saiu do estado `curta`.

**O total por chamada é ~1.200 palavras, qualquer que seja o teto** — 1.018 com
teto de 2.250, 1.234 com 4.500, 1.192 com 1.350. Por isso o padrão de
`PALAVRAS_MAX_POR_OBJETIVO` é 1.200: é a capacidade medida, não uma preferência.
Subir o número não produz texto maior; produz aula reprovada e chamada gasta. A
única alavanca real sobre o tamanho da aula é **quantos objetivos ela tem**.

**O artefato de exemplo não é texto extra.** Ele sai de dentro desse mesmo total,
e a verificação mede só a prosa (`contarPalavrasSemExemplos`): com 2 artefatos, o
total de 1.192 se repartiu em 892 de prosa e 296 de artefato, e 88% das seções
foram reprovadas pela prosa que os artefatos consumiram.
`prosaEntreguePorChamada(exemplos)` torna o desconto explícito e entra em
`metaMaxPorObjetivo` como terceiro limite, ao lado do teto do `.env` e do que
cabe no orçamento de tokens — caber no orçamento nunca bastou, o teto de 6.000
cabia.

Síntese e quadro sinótico não carregam artefato, então o peso delas parte da
**capacidade da chamada sem reserva de artefato** (`baseConsolidacao` em
`metasPorSecao`), nunca da meta já descontada: com o peso sobre a meta do
objetivo elas pediam 675 e entregavam 676, presas ao teto, quando sem teto
entregavam ~1.018.

Antes de mexer em qualquer um desses números, meça: as palavras por seção ficam
em `estadoAulas`, no `projeto.json` do curso.

**Recalibrar invalida o que foi gerado sob a meta antiga.** `assinaturaAula`
inclui o dimensionamento aplicado — meta por objetivo, base da consolidação,
quantidade e escopo dos exemplos —, pelo mesmo motivo que já inclui o
fingerprint da pesquisa por módulo. Sem isso a recalibração não chegava ao
material: `aulaJaCompleta` aceita `curta` como pronta (uma aula curta é
utilizável, só não alcançou a ambição declarada), então as aulas da execução
anterior passavam por prontas com metas que já não existiam.

O dimensionamento aplicado é gravado em `estadoAulas[NN].dimensionamento`, e
quando uma aula é refeita por essa razão a Etapa 5 avisa com os dois números —
refazer um curso é caro, e a causa não pode ficar implícita. O que entra na
assinatura são os valores **aplicados**, não as constantes do `.env`: duas
configurações que resultem na mesma meta não refazem nada.

Quando metade ou mais das seções de uma aula volta curta,
`criarAvisoDeMetaDesalinhada` denuncia a meta na tela e no log, uma vez por
geração. Foi a ausência desse aviso que deixou 85% de expansões inúteis passarem
despercebidas.

**Exemplos são artefatos, e têm orçamento próprio.** Um exemplo aqui é o que o
aluno acompanha — um algoritmo, uma receita, um procedimento —, delimitado por
`#### Exemplo N`. O criador do curso escolhe na Etapa 5 o escopo (por objetivo
ou por aula) e a quantidade (0 a 3, padrão 1).

A contagem por espaço em branco penaliza o artefato: um algoritmo de 12 linhas
conta 33 "palavras" contra 49 de duas frases de prosa. Por isso a medida de
`curta` usa `contarPalavrasSemExemplos`, e a meta passou a ser **da prosa**.
Sem isso, a seção que gastava seu espaço num exemplo era marcada como pobre e
devolvida ao modelo para ser reescrita com mais prosa.

O orçamento soma as duas parcelas, e os dois parâmetros disputam o mesmo teto:

```
metaProsa + exemplos × PALAVRAS_POR_EXEMPLO ≤ palavrasQueCabem(16000) = 7111
```

Com o padrão de 1.200 e 3 exemplos a soma dá 2.400, bem dentro do orçamento; a
redução automática da prosa por `metaMaxPorObjetivo()` — que avisa, como já
fazia — só aparece com tetos muito maiores. Escolher mais exemplos custa prosa.

Exemplo faltando rebaixa a seção a `curta`, **não** a `incompleta`: incompleta é
saída quebrada e bloqueia as etapas seguintes; faltar exemplo é ambição
declarada e não alcançada, que é o que `curta` significa. A passada de expansão
atende aos dois casos — pede a prosa que falta, ou o artefato que falta.

O critério para o que é parametrizável: **se o número responde "quão grande", é
parâmetro; se responde "de que forma", é desenho.** Por isso `PESO_SINTESE`
(0,5), `MAX_SECOES` (12) e `FATOR_MINIMO` (0,8) continuam fixos — eles descrevem
a estrutura da geração por seções, não a calibração de tamanho.

As funções puras ficam em `conteudo-secoes.js` (`orcamentoDeSaida`,
`palavrasQueCabem`, `cabeNoTeto`), e `node scripts/calibrar-fator-tokens.js`
remede o fator contra `docs/baseline/`.

**O que isso NÃO garante**: nenhum sistema força o modelo a parar no limite
pedido. As outras camadas é que fecham o ciclo — a verificação mecânica detecta
o corte, e nada truncado é aceito como definitivo (`sectioned-lesson-generation`,
`plano-aula-loop-resiliente`).

## 4. Modelos de dados

### CourseConfig
```
nome                   string     obrigatório
publico                string     obrigatório
carga                  integer    obrigatório  (horas totais)
duracao                integer    obrigatório  (minutos por aula)
nivel                  enum       obrigatório  básico | intermediário | avançado
modalidade             enum       obrigatório  presencial | EaD | híbrido
distribuicaoHibrida    string     opcional     só híbrido — divisão presencial/a distância (texto livre)
cargaSincronaPorAula   string     opcional     só EaD — janela síncrona regular por aula (texto livre)
objetivos              string     obrigatório
proporcaoTeoricoPratico string    obrigatório  ex: "70% teórico / 30% prático"
preRequisitos          string     opcional
```

> Propagação da modalidade: `buildPedagogicalContext` (server.js) injeta o bloco
> `## Modalidade do Curso` (diretrizes em `MODALIDADE_DIRETRIZES`, skills.js) em
> todas as etapas geradoras, e cada skill recebe `modalidade` para a linha de
> dados e o cabeçalho dos documentos. A metodologia tem fallback de leitura em
> disco (`getMetodologia`) — sessão perdida não gera mais sem metodologia.
>
> Tokens: teto uniforme de saída por aula `MAX_TOKENS_AULA = 16.000` (ambos os
> ramos de `streamSkillToClient`); corte por `finish_reason: length` gera aviso
> SSE nos dois ramos. Nas melhorias, resposta cortada dispara 1 continuação e,
> se ainda incompleta, o conteúdo anterior da aula é preservado. Consumo de
> tokens persistido por projeto em `scr/token_usage.json` (total + por dia),
> exposto em `GET /api/tokens` (campo `projeto`) e no contador da UI.
>
> Aplicação de melhorias (Etapa 6): `aplicarMelhoriasSkill` pede um PATCH POR
> SEÇÃO (`<<<SECAO: título>>>...<<<FIM_SECAO>>>`, título copiado literalmente
> da seção original) em vez de reescrever a aula inteira — elimina a causa
> raiz do truncamento em aulas densas. `mergeSecoesConteudo` (server.js) funde
> o patch no conteúdo anterior por título (tolerante a acento/caixa, não por
> nível de heading — `conteudoSkill` não usa vocabulário fixo de seções);
> título ausente vira seção nova; resposta sem nenhum `<<<SECAO:` é tratada
> como reescrita integral (fallback). A guarda de truncamento/continuação
> permanece como rede de segurança.
>
> Realinhamento pós-melhorias (Etapa 6): ao final do ciclo de aplicar melhorias,
> as seções do plano de aula das aulas efetivamente alteradas (similaridade ≤ 0.90)
> são realinhadas via `realinharPlanoAulaSkill` + `replaceLessonBlock`. Ementa e
> plano de ensino nunca são alterados — extrapolações viram "ALERTA DE ESCOPO" no
> relatório de melhorias. Plano de aula com `fonte: usuario` não é sobrescrito.
>
> Propagação do nível: cada skill geradora injeta `nivelBlock(nivel)` — bloco
> `## Diretrizes de Nível` de `NIVEL_DIRETRIZES` (skills.js) com profundidade,
> vocabulário, pré-requisitos e Bloom-alvo; as pesquisas web usam a variante
> `pesquisa`. O system das skills principais declara o nível como PESO ALTO,
> e a revisão de qualidade fiscaliza "Adequação ao Nível Declarado". Não
> confundir com o nível BNCC (ef1/ef2/em/competencias).

### Session (in-memory)
```
config                CourseConfig
bncc                  { ativo: bool, publico: string, nivel: string, itens: [] }
metodologia           string
ementa                string
pesquisa              string
catalogoTemas         { temas: [{ id, tema, sinonimos, fontes, frequencia, nivel,
                         sugerido, justificativa, origem: pesquisa|objetivo|complementar,
                         selecionado }] }|null   (Etapa 2.5; espelho de scr/catalogo_temas.json)
planoEnsino           string
planoAula             string
aulas                 LessonMeta[]
estadoAulas           { "NN": { estado: completa|curta|incompleta, assinatura, ... } }  (completude do conteúdo por aula)
conteudoPorAula       LessonContent[]
conteudo              string        (consolidado em memória; NÃO persistido como conteudo.docx — ver §7)
revisaoQualidade      string        (Etapa 5★)
observacoesMelhorias  object|null   (observações extraídas do .docx anotado, Etapa 6)
modoLegadoMelhorias   bool          (upload sem a seção estruturada de melhorias)
conteudoFinal         string        (Etapa 6, ao concluir o ciclo de melhorias)
relatorioQualidade    string        (Agente de Qualidade, Etapa 7)
inputs                object        (inputs do usuário por etapa — topicos, limite, ajustesEnsino, observacoesAula)
custoProjetoUsd       number        (custo acumulado do projeto; também em projeto.json)
uso                   object        (governança de custo, espelho de scr/uso.json: gasto por dia/etapa/modelo, calibração da
                                     estimativa POR ESCOPO — `chamada` escala a reserva de uma chamada, `unidade` escala a
                                     estimativa de uma aula inteira, e um nunca é usado no lugar do outro (ver cost-estimation),
                                     estimativa, tetos ajustados, perfil, modelosEscolhidos (modelo por papel escolhido na tela), pausa, disjuntor e puladas; ver docs/governanca-de-custo.md)
ultimoAcesso          number        (epoch ms — sessões inativas por mais de 12 h são descartadas)
```

### LessonMeta
```
titulo    string   título da aula
modulo    string   referência exata ao módulo do plano de ensino
objetivos string   separados por ponto-e-vírgula
```

### LessonContent
```
titulo    string
modulo    string
objetivos string
texto     string   conteúdo completo em markdown
```

### SSE Events (padrão de todos os endpoints de streaming)
```
progress  { type, message }          — progresso textual no log panel
site      { type, url, title }       — citação web capturada (Etapas 2 e pesquisa por módulo)
token     { type, text }             — chunk de texto gerado pelo modelo
warning   { type, text }             — aviso não fatal (aula curta, citação fraca…)
done      { type, fullText, ... }    — conclusão com texto completo; com chamadas ao LLM traz também traceId, tokens e custoUsd
error     { type, message }          — erro propagado ao cliente
```

---

## 5. Skills catalog (skills.js)

Cada skill retorna `{ model, system, user }` (a pesquisa web acrescenta `searchContextSize` e usa a Responses API). O modelo vem de `config/modelos.js`; "mini" abaixo é o modelo de economia.

| Skill | Modelo | Propósito |
|-------|--------|-----------|
| `temasDosObjetivosSkill` | mini | Lê os objetivos do curso e devolve os temas de CONTEÚDO a pesquisar, o assunto em uma linha e as divergências entre objetivos e nome/público-alvo (Etapa 2) |
| `pesquisaWebSkill` | pesquisa (`gpt-4o` + `web_search`) | Uma consulta de pesquisa geral (tendências, ferramentas, certificações, referências) |
| `pesquisaModuloSkill` | pesquisa (`gpt-4o` + `web_search`) | Pesquisa por módulo do plano de ensino, alimentando o dossiê de fontes das aulas |
| `pesquisaFallbackSkill` | mini | Pesquisa sem busca web, só por decisão do usuário após falha da busca (resultado rotulado) |
| `extrairTopicosSkill` | mini | Extrai tópicos educacionais de uma consulta de pesquisa, ciente dos objetivos, marcando cada tópico como `conteudo` ou `didatica` (Etapa 2.5) |
| `consolidarCatalogoSkill` | pesquisa | Funde os tópicos num catálogo único, classificado por nível, com eixo, frequência (sobre as consultas de conteúdo) e fontes por tema (Etapa 2.5) |
| `ementaSkill` | mini | Ementa do curso em 2 parágrafos objetivos |
| `planoEnsinoSkill` | mini | Plano com módulos, metodologia, avaliação, bibliografia |
| `planLessonsSkill` | mini | Divide curso em aulas — resposta JSON (`LessonMeta[]`) |
| `planoAulaSkill` | mini | Plano detalhado de uma aula (sequência didática, timing) |
| `conteudoSkill` | conteúdo | Conteúdo técnico por aula em passada única (modo legado `CONTEUDO_MODO=unico`) |
| `roteiroAulaSkill` | conteúdo | Roteiro JSON da aula (seções e metas de palavras) — geração por seções |
| `secaoConteudoSkill` | conteúdo | Escreve uma seção da aula, com o dossiê de fontes |
| `expandirSecaoSkill` | conteúdo | Expande uma seção abaixo da meta de palavras |
| `recursosAulaSkill` | mini | Recursos e materiais de apoio da aula |
| `revisaoQualidadeSkill` | mini | Relatório de revisão de qualidade por aula, com rubrica de 5 critérios (Etapa 5★), sobre a aula inteira |
| `revisaoSecaoSkill` | mini | Avaliação por seção, quando a aula não cabe na janela (map-reduce) |
| `coerenciaGlobalSkill` | mini | Coerência global da aula a partir das avaliações por seção |
| `aplicarMelhoriasSkill` | mini | Aplica melhorias anotadas como patch por seção (Etapa 6) |
| `scoreAulaSkill` | mini | Julgamento pareado original × candidato para o gate de score (Etapa 6) |
| `realinharPlanoAulaSkill` | mini | Realinha a seção do plano de aula após melhorias aplicadas (Etapa 6) |
| `metodologiaSkill` | mini | Deriva metodologia pedagógica adequada ao perfil do curso |
| `qualidadeSkill` | mini | Relatório Técnico-Pedagógico (7 seções, persona especialista) — Agente de Qualidade, Etapa 7 |
| `qualidadeModuloSkill` | mini | Análise por módulo sobre o conteúdo integral, quando o relatório não cabe numa chamada |
| `perfilEgressoSkill` | mini | Perfil do egresso do curso (PPC) |
| `competenciasSkill` | mini | Competências e habilidades desenvolvidas, com BNCC se ativo (PPC) |
| `perfilDocenteSkill` | mini | Perfil de formação e experiência recomendados para o professor (PPC) |
| `infraestruturaSkill` | mini | Recursos, equipamentos e ambiente necessários (PPC) |
| `ppcAssemblySkill` | mini | Monta PPC formal com 12 seções numeradas |

**Helpers (sem chamada de API):**
- `summarizeLessons(aulas, { excludeIndex })` — mapa enxuto das aulas para contexto sequencial
- `pedagCtxBlock(metodologia, bnccContext)` e `bnccBlock(bncc)` — contexto pedagógico em formato único
- `orientacoesBlock(orientacoes, { escopo })` — orientações livres do instrutor; com
  `escopo: 'secao'` declara que elas valem para a aula inteira, não para a seção
- `orientacoesRegras(orientacoes, secao)` — obrigação ou proibição derivada das
  orientações (hoje, a "💡 Dica de Ouro"), conforme o tipo da seção
- `estruturaFixaBlock(ctx, secao)` — elementos estruturais por tipo de seção:
  "✅ Verificação de Aprendizagem" em cada seção de conteúdo; "💡 Dica de Ouro" e
  "📌 Na Próxima Aula" só na Síntese; nenhum dos três no Quadro Sinótico

---

## 6. Mecanismos de qualidade do conteúdo gerado (Etapa 5 → 5★ → 6)

Na geração inicial (Etapa 5), cada aula tem 4 ajustes de escopo/coerência:

1. **Trecho específico**: cada aula recebe via `extractLessonBlock()` só o trecho que lhe corresponde no plano de aulas
2. **Rastreamento de módulo**: o campo `modulo` de `LessonMeta` referencia exatamente um módulo do plano de ensino
3. **Consciência sequencial**: `summarizeLessons()` injeta mapa enxuto das demais aulas para evitar repetição ou antecipação de conteúdo
4. **Limites de escopo**: prompt explicita que a aula deve abordar **estritamente** seus próprios objetivos

A partir daí, a garantia de qualidade deixa de ser automática/silenciosa
(as antigas `conteudoRegenSkill`/`revisaoCoerenciaSkill` foram removidas) e
passa a ser um ciclo supervisionado pelo revisor humano:

- **Etapa 5★ (Revisão de Qualidade)**: gera um relatório por aula com
  rubrica de 5 critérios, nota de qualidade em escala 0–1 (`Score = 0.7 ×
  RubricaLLM + 0.3 × Determinístico` — ver capability `quality-scoring`),
  detecção de sobreposição Jaccard (≥ 55%) entre aulas e campo para
  anotações do revisor.
- **Etapa 6 (Aplicação de Melhorias)**: o revisor anota o `.docx`; o sistema
  aplica as melhorias como **patch por seção** (não reescrita integral),
  com **gate de aceite por score** — o candidato só é persistido se
  `scoreCandidato ≥ scoreOriginal + 0.02` (itens marcados `[user]` ignoram
  o gate e são aplicados incondicionalmente) — e realinhamento automático
  da seção correspondente do plano de aula.

---

## 7. Persistência

### Sessão (in-memory)
- Identificada por cookie HttpOnly `sessionId` (`SameSite=Lax`)
- **Perdida ao reiniciar o servidor** (Gap G04) e descartada após 12 h sem uso
- **Por isso, nunca rode uma geração sob `node --watch server.js`.** O `--watch`
  reinicia o processo a cada alteração em `server.js` ou em qualquer módulo
  `require`d — e "alteração" inclui o OneDrive reescrevendo o arquivo ao
  sincronizar a pasta, sem que ninguém tenha editado nada. O efeito é
  indistinguível de uma queda: a sessão some, o SSE fecha com "Erro de conexão
  com o servidor" e, no Windows, o processo filho é encerrado sem sinal e sem
  evento `exit` — não dá tempo de escrever em `falhas.log`. Um `falhas.log`
  vazio depois de uma "queda" é, portanto, informação: o processo foi morto de
  fora, não morreu sozinho
- `readMemory(sess, nome)` lê `.txt` do disco para restaurar etapas em sessões novas
- **Nenhuma etapa geradora roda com a sessão vazia**: `barrarSemProjeto` (SSE) e
  `barrarSemProjetoJson` recusam antes de chamar o modelo, com `semProjeto: true`
  no evento/corpo. A interface consulta `GET /api/sessao` ao voltar ao foco e
  reage também ao `semProjeto` das respostas, sem precisar do foco — a página
  continua preenchida depois de um restart, e sem isso o modelo gerava um curso
  inventado (nome e duração que o usuário nunca digitou)
- **Sessão perdida se restaura sozinha**: detectada a falta, a página recarrega
  o projeto a partir do disco usando a pasta que o navegador guardou
  (`localStorage`, nunca o servidor), preservando os campos editados e sem
  nenhuma chamada paga. A faixa `bannerSessaoPerdida` ficou para a exceção —
  sem pasta guardada, ou depois de uma restauração que falhou, caso em que a
  tentativa automática não se repete e só o botão da faixa destrava

### Sistema de arquivos

Cada projeto tem uma pasta raiz (`pastaProjeto`, obrigatória desde a
Etapa 1 — ver capability `project-folder`); `saídas/{curso-slug}/` só é
usada como fallback para projetos legados criados antes dessa
obrigatoriedade. Sem pasta **e** sem nome não há projeto: `courseRootDir`
lança em vez de cair em `saídas/curso` (`slugify('') === 'curso'`), pasta
anônima onde cursos de sessões diferentes se misturavam. **Ler não cria pasta**:
`scrPath(sess)`/`courseRootPath(sess)` apenas resolvem o caminho e são o que as
leituras usam; `courseScrDir(sess)`/`courseRootDir(sess)` criam e são para quem
grava. Até essa separação, abrir uma pasta vazia deixava lá um `scr/` órfão e a
validação recusava a própria pasta por "não estar vazia" — por isso
`validarPastaProjeto` também desconta um `scr/` vazio. Entregáveis (`.docx`) ficam na raiz; artefatos
internos (`.txt`, `.json`) ficam em `{pastaProjeto}/scr/`:

```
{pastaProjeto}/
  ementa.docx                          scr/ementa.txt
  pesquisa.docx                        scr/pesquisa.txt
  metodologia.docx                     scr/metodologia.txt
  plano_de_ensino.docx                 scr/plano_de_ensino.txt
  plano_de_aula.docx                   scr/plano_de_aula.txt
  aula01_conteudo.docx                 scr/aula01_conteudo.txt   (... por aula — sem conteudo.docx consolidado)
  revisao_qualidade.docx               scr/revisao_qualidade.txt        (Etapa 5★)
  melhorias_aplicadas_YYYYMMDD_HHmmss.docx                              (Etapa 6 — um por ciclo, imutável)
  {nome}_conteudo_final.docx           scr/conteudo_final.txt           (conclusão da Etapa 6)
  relatorio_qualidade.docx             scr/relatorio_qualidade.txt      (Agente de Qualidade, Etapa 7)
  ppc_completo.docx                    scr/ppc_completo.txt             (Etapa 7)
  scr/projeto.json                     — estado estruturado da sessão (config, bncc, aulas, inputs, stages)
  scr/score_historico.json             — histórico de scores por ciclo de melhorias
  scr/uso.json                         — governança de custo: gasto, calibração, tetos, perfil, pausa e disjuntor (gravação atômica)
  scr/observacoes_pendentes.json       — observações extraídas do último upload da Etapa 6
  scr/ciclo_{NNN}/                     — snapshot do conteúdo antes de cada ciclo de melhorias
  scr/token_usage.json                 — consumo de tokens acumulado do projeto
  scr/pesquisa.json                    — metadados da pesquisa geral (modelo, consultas, fontes, achados, status)
  scr/pesquisa_modulos.json            — pesquisa por módulo (consultas, fontes e achados por módulo)
  scr/topicos_por_pesquisa.json        — tópicos extraídos de cada consulta (Etapa 2.5, entrada da consolidação)
  scr/catalogo_temas.json              — catálogo de temas com as decisões do usuário (Etapa 2.5; sem ele a Etapa 3 recusa por evento SSE)
  scr/preview_aprovado.txt             — texto de exemplo aprovado na pré-visualização da Etapa 5
  scr/geracao_log.jsonl                — uma linha por chamada ao LLM (traceId, etapa, tokens, custo) e resumo por aula
                                         (JSON Lines, gravado por acréscimo; `geracao_log.json`, o array anterior,
                                          continua sendo lido onde existir)
  scr/curadoria_log.json               — decisões de curadoria confirmadas (Etapa 2.5; uma entrada por confirmação)
  scr/revisao_log.json, notas_aulas.json — registro de leitura e notas da revisão de qualidade
  scr/plano_aula_progresso.json        — progresso temporário do plano de aula (removido ao consolidar)
```

- **Slug**: `"Nome do Curso"` → `"Nome_do_Curso"` (espaços viram `_`) — usado apenas no fallback legado
- Cada etapa persiste `.txt`/`.json` (memória para próximas etapas) **e** o entregável (`.docx`)
- Sem truncamento por caracteres: aulas e documentos de referência entram inteiros nos prompts; quando passam de `AVALIACAO_MAX_TOKENS_ENTRADA` a avaliação usa map-reduce por seção, sem perder trechos

### Rastreamento de tokens
- Contador global em memória (`tokenUsage`), resetado ao reiniciar o servidor
- Acumulado por projeto em `scr/token_usage.json` (`{ total, porDia, atualizadoEm }`), sobrevive a restarts — ver capability `token-usage-tracking`
- `GET /api/tokens` retorna ambos; o contador da UI exibe o total do projeto ao lado do total da sessão e o valor em US$ do projeto
- `GET /api/consumo` (capability `token-cost-report`): tokens por modelo (entrada, entrada em cache, saída), tarifa de `config/precos-modelos.json` e valor em US$ calculado na consulta, por modelo, etapa e dia, com a busca web e a conciliação com o gasto registrado. Os contadores brutos ficam em `scr/uso.json` (`consumo`); o US$ nunca é gravado ali; com cotação em `config/cambio.json` (`usdBrl`), acrescenta também o valor em reais (`valor-em-reais`)
- Custo em USD por projeto: `custoProjetoUsd` em `projeto.json`, calculado do `usage` com `config/precos-modelos.json`; tetos opcionais (`ORCAMENTO_MAX_USD`, `ORCAMENTO_DIA_MAX_USD`, `ORCAMENTO_ETAPA_MAX_USD`; `ORCAMENTO_USD` é sinônimo) com reserva antes e acerto depois, alerta em 80%, pausa e retomada, perfis Econômico/Padrão/Premium, modelo por papel, juiz final em cascata e disjuntor com gatilhos de custo, erro repetido, ciclo sem ganho e continuações (`GET/POST /api/orcamento`; capabilities `cost-budget`, `cost-profiles`, `cost-circuit-breaker`)

---

## 8. Padrões de código que devem ser seguidos

### Novo endpoint SSE
```js
app.get('/api/minha-feature', async (req, res) => {
  const sess = getSession(req, res);
  sseHeaders(res);                             // Content-Type: text/event-stream
  send(res, { type: 'progress', message: '...' });

  const skill = minhaSkill({ ...params, ...buildPedagogicalContext(sess) });
  const text  = await streamSkillToClient(res, skill);

  persistStage(sess, 'nome-do-arquivo', 'Label para DOCX', text);
  send(res, { type: 'done', fullText: text });
  res.end();
});
```

### Nova skill
```js
const minhaSkill = ({ campo1, campo2, metodologia, bnccContext }) => ({
  model: MODEL_ECONOMY,   // ou MODEL_RESEARCH para web search
  system: 'Você é um especialista em [domínio]...',
  user: `[contexto e dados]
${pedagCtxBlock(metodologia, bnccContext)}`
});
```

### Regras gerais
- **Nenhuma nova dependência npm** sem justificativa explícita e aprovação
- **SSE obrigatório** para qualquer operação assíncrona nova — não usar polling ou websockets
- **Contexto pedagógico injetado** em todas as skills via `pedagCtxBlock(metodologia, bnccContext)` — nunca omitir
- **Persistência dupla** em toda etapa que gera conteúdo: `.txt` (memória) + `.docx` (entregável)
- **Sem truncamento por caracteres** ao montar prompts a partir de artefatos já gerados: respeite o orçamento de tokens (`avaliacao.js`) e, se não couber, divida por seção
- **Commits em português**
- **Código documentado**: toda função/skill exportada nova ou alterada leva JSDoc em português; `npm test` falha se faltar comentário ou se o catálogo de prompts (`docs/tutoriais/catalogo-de-prompts.md`, gerado por `npm run docs`) estiver desatualizado

---

## 9. Gaps conhecidos (priorizados)

| ID | Área | Severidade | Descrição |
|----|------|-----------|-----------|
| G01 | Segurança | ✅ Resolvido | `.env` está no `.gitignore` e não é rastreado pelo git |
| G02 | Segurança | Reduzido | Sem autenticação (aceito como constraint de uso local, ver `native-folder-picker`), mas o bind padrão é `127.0.0.1` (`HOST`), cookie `SameSite=Lax`, checagem de `Origin`/`Host` em `/api`, seletor de pasta só em loopback, pastas validadas (`validarPastaProjeto`), upload limitado a `.docx` de 20 MB, `/api/dev/seed` só com `ENABLE_DEV_SEED=true` e sessões inativas expiram em 12 h (`endurecer-fronteira-local`) |
| G03 | Segurança | ✅ Mitigado | `pastaProjeto` é validada contra `..`, caminhos dentro do diretório da aplicação e falta de permissão de escrita |
| G04 | Persistência | Reduzido | Sessão continua in-memory, mas é totalmente reconstruível do disco sem chamada à OpenAI (`session-persistence`, `session-auto-restore`, `project-load`) |
| G05 | Confiabilidade | ✅ Resolvido | Espera adaptativa de 429 (`retry-after`, backoff com teto), repetição de falhas transitórias e geração retomável (`geracao-retomavel`); retry dedicado da pesquisa web (`web-search-resilience`) |
| G06 | Observabilidade | ✅ Resolvido | Logger JSON próprio (`logger.js`, `LOG_LEVEL`) com `etapa`, `aula` e `reqId` (= `traceId`), sem segredos (`custo-e-logs`) |
| G07 | Testes | Melhorado | Baseline (`test-verification-baseline`): gate de cobertura 70% de linhas (real ~90%), mock da OpenAI que rejeita o que a API real rejeita, com erros, Responses API e truncamento; confira o número atual com `npm test` (57 suítes e 876 testes em 2026-12-07; eram 63 e 923 em 2026-11-05 — a queda é a remoção das suítes de slides e vídeo junto com as etapas, em `6a2470d`) — a verificação com a chave real (`scripts/smoke-pesquisa.js`) continua manual |
| G08 | UX | ✅ Resolvido | `GET /api/estimativa` e a UI mostram a faixa de tokens/custo antes de pesquisa do curso, curadoria, pesquisa por módulo, conteúdo e revisão; custo acumulado em `projeto.json`; `ORCAMENTO_USD` opcional (`custo-e-logs`, `estimativa-das-etapas-2-e-2-5`) |
| G09 | Portabilidade | Baixo | Seletor nativo de pasta é Windows-only por design (PowerShell + `System.Windows.Forms`) |
| G10 | Escalabilidade | Baixo | Sem rate limiting próprio — múltiplos usuários podem esgotar quota da API (a espera de 429 e `CONTEUDO_PARALELISMO` ≤ 2 só protegem uma instância) |
| G11 | Qualidade | ✅ Resolvido | Avaliação sobre texto truncado: a revisão, o score e o relatório passam a ler a aula e os documentos inteiros, com map-reduce por seção quando não cabem (`avaliacao-conteudo-integral`) |
| G12 | Confiabilidade | ✅ Resolvido | Pesquisa sem verificação de fonte: Responses API com `web_search`, citações `url_citation`, status `web`/`legado`/`sem_web` e fundamentação das aulas por dossiê `[F#]` (`pesquisa-web-real`, `conteudo-fundamentado-em-pesquisa`) |
| G13 | Observabilidade | Reduzido | Observabilidade das chamadas ao LLM: traces e scores no Langfuse autohospedado, opcional (`observabilidade-langfuse`); atributos de trace do v4 em todo span (`langfuse-trace-attributes`) e dataset da linha de base enviado (`baseline-gerador-de-conteudo`, 1 curso de referência) |

> Ao propor uma nova funcionalidade, **referencie o Gap ID** caso ela resolva algum deles.

---

### Decisão: `.env.encrypted` fora do versionamento

**Revisada em 2026-12-07** (`repositorio-publico-seguro`). A decisão anterior
mantinha o `.env.encrypted` no repositório e terminava com a condição
"reavaliar se o repositório deixar de ser privado". O repositório é público, e
é esta a reavaliação.

O `.env.encrypted` sai do git e entra no `.gitignore`, junto de `.env` e
`.env.key`. Ciphertext versionado é ciphertext publicado para sempre: a
passphrase passa a ser a única coisa que o separa do texto em claro, e um
vazamento dela expõe retroativamente todas as versões do histórico.

A ferramenta continua: `scripts/env-crypto.js` ainda é o meio de levar as
chaves a outra máquina sem digitá-las. O que muda é o canal — o par
`.env.encrypted` + `.env.key` viaja por gerenciador de senhas compartilhado ou
entrega presencial, nunca por chat. O custo é real: o fluxo "git pull e pronto"
acabou.

**Não houve reescrita de histórico.** O que está publicado é ciphertext, e a
passphrase nunca foi commitada; rotacionar as credenciais torna as versões
antigas inservíveis sem quebrar clones e forks.

### Decisão: chave de integração removida é revogada no provedor

Apagar a variável do `.env` não desativa nada. Quando uma integração sai do
produto, a chave dela é revogada no painel do provedor — senão continua válida,
e num repositório público ela pode estar dentro de um ciphertext que qualquer
um já baixou.

## 10. O que não fazer (non-goals permanentes)

- Não mapear habilidades BNCC com códigos específicos (EF06MA01, etc.) — apenas competências gerais e áreas
- Não validar conformidade oficial com a BNCC — o sistema orienta, não certifica
- Não gerar PPC para cursos técnicos regulados (SENAI/SENAC) ou ensino superior (MEC/DCN)
- Não implementar multi-tenancy ou autenticação complexa neste estágio
- Não substituir o padrão SSE por WebSockets ou polling

---

## 11. Guia rápido para novos proposals OpenSpec

Ao escrever um `/opsx:propose`, inclua:

1. **Por que**: qual problema do usuário ou gap técnico esta feature resolve
2. **O que muda**: endpoints novos/modificados, skills novas/modificadas, campos novos nos modelos
3. **Non-goals**: o que está explicitamente fora do escopo desta mudança
4. **Impacto em arquivos**: `server.js`, `skills.js`, `public/app.js`, `public/index.html`, capability afetada em `openspec/specs/`
5. **Gap resolvido** (se aplicável): referencie o ID da tabela acima

Referências úteis antes de propor:
- Modelos de dados completos → seção 4 deste arquivo e a capability correspondente em `openspec/specs/`
- Skills existentes → seção 5 deste arquivo e `skills.js`
- Padrões de código → seção 8 deste arquivo
- Gaps priorizados → seção 9 deste arquivo
