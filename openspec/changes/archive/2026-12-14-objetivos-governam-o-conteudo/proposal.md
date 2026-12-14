# Objetivos governam o conteúdo; metodologia governa a forma

## Why

Um catálogo de curadoria medido em 08/12/2026 trouxe **18 temas, 14
pré-marcados**. Cinco vinham dos objetivos do curso; treze vinham da pesquisa
web e tratavam de **outros dois assuntos** — seis de uma área técnica sem
relação com o curso e sete de design instrucional. Nove desses treze chegaram
pré-marcados. O usuário abriu a tela da Etapa 2.5 e viu uma lista em que a
maioria pré-selecionada não era o curso dele.

A causa está antes da curadoria, no planejamento da pesquisa.
`planejarConsultasPesquisa` (`skills.js:379`) monta quatro consultas —
mercado, ferramentas, referências didáticas e certificações — e **todas as
quatro derivam o assunto de `"${nome}"`**, o nome do curso; a de referências
didáticas acrescenta o público-alvo. Os objetivos, único campo em que o assunto
do curso está escrito por extenso, aparecem em **uma** consulta (`c_obj`).

Quando o nome é descritivo, isso funciona por acidente. Quando o nome é um
rótulo de trabalho — e campos de teste, rascunho e versão são comuns —, as
quatro consultas pesquisam uma string sem conteúdo semântico, e o modelo
preenche o vazio com o que o rótulo sugere. No caso medido, o nome continha uma
palavra que nomeia uma especialidade técnica, e as quatro consultas voltaram
sobre ela. O público-alvo, por sua vez, ainda descrevia o assunto de um curso
anterior, e trouxe esse assunto junto.

O resultado é um corpus de pesquisa sobre outro tema. A extração herda o
corpus, a consolidação conta frequência sobre ele, e o catálogo fica
majoritariamente ocupado por temas que o curso não ensina. Dois sintomas
agravam:

1. **A tela pré-marca o que se repete.** Um tema citado em duas das cinco
   consultas atinge `frequencia` 0,4 e o prompt de consolidação
   (`skills.js:1816`) manda `sugerido: true` a partir desse corte. Com o corpus
   errado, a repetição mede a insistência do erro.
2. **Duas das cinco consultas pedem didática por construção**: o foco da `c3`
   é material "para **ensinar** X" e o da `c5` (com BNCC ativa), "boas práticas
   **pedagógicas**". Elas produzem temas de como ensinar e esses temas disputam
   a curadoria do conteúdo em igualdade com o assunto do curso.

**O que a medição desmentiu**: a hipótese inicial era que os temas dos
objetivos perderiam a votação de frequência (1 de 5 consultas = 0,2, abaixo do
corte de 0,4) e chegariam desmarcados. Não é o que acontece. Os cinco temas dos
objetivos vieram com `frequencia` 1 e **todos sugeridos** — a "REGRA
OBRIGATÓRIA" da consolidação cumpre o que promete. O defeito não é que os
objetivos perdem; é que o ruído entra pré-marcado e em maior número.

Há ainda uma inversão declarada, que vale para todas as etapas geradoras e não
só para a curadoria. `NIVEL_PESO_ALTO` (`skills.js:357`), no `system` de oito
skills, diz que o nível do curso é fator de peso alto "subordinado apenas à
**Metodologia Pedagógica** definida para o curso", sem dizer em que dimensão —
e um scenario de `content-generation` fixa esse texto como requisito. Somado a
isso, `pedagCtxBlock` (`skills.js:57`) injeta a metodologia em **18 pontos de
chamada** sem nenhuma frase que diga o que fazer com ela. Para um modelo que
decide o que escrever, a metodologia é a autoridade máxima do prompt.

A regra que o produto deve seguir é a inversa: **os conteúdos principais vêm
dos objetivos**; a metodologia pesa no plano de ensino, no plano de aula e no
formato das aulas.

## What Changes

**O assunto da pesquisa passa a vir dos objetivos**

- As consultas de conteúdo derivam o assunto dos **objetivos** do curso, com
  ementa, público e nível como contexto. O nome do curso passa a ser rótulo de
  identificação, não fonte do assunto.
- Uma chamada única ao modelo de economia, antes da Etapa 2, extrai do texto
  dos objetivos os temas de conteúdo — o campo é texto livre e prosa corrida
  não se divide mecanicamente.
- **A mesma chamada checa coerência**: se nome ou público-alvo descreverem
  assunto diverso dos objetivos, a divergência é mostrada e a pesquisa aguarda
  confirmação, antes de gastar de quatro a seis buscas web.

**A separação de autoridade, declarada uma vez e válida em todo lugar**

- `pedagCtxBlock` ganha uma frase de enquadramento: metodologia, nível e
  modalidade governam **como** se ensina; o **que** se ensina vem dos objetivos
  e dos temas aprovados. Um ponto de mudança, 18 prompts corrigidos.
- `NIVEL_PESO_ALTO` passa a dizer em que dimensão a metodologia prevalece.
- `planoEnsinoSkill` declara que a ementa é a expressão formal dos objetivos e
  não pode ser usada para excluir um tema aprovado.

**A curadoria deixa de confundir conteúdo com didática**

- **Eixo por consulta**: cada consulta declara `eixo: 'conteudo' | 'didatica'`,
  persistido por achado em `pesquisa.json`.
- **Frequência sobre o eixo de conteúdo**, com o denominador declarado ao modelo.
- **`sugerido` em três regras, em ordem**: tema dos objetivos é sempre sugerido;
  tema de conteúdo com frequência ≥ 0,4 é sugerido; tema só de didática não é.
- **Extração ciente dos objetivos**, separando conteúdo de didática e marcando
  em vez de descartar.
- **`origem: "objetivo"`** no catálogo e selo próprio na tela — hoje a origem
  mais forte que um tema pode ter é a única invisível: o valor é gravado, o
  spec não o lista e a tela o rotula como "📄 pesquisa" (`public/app.js:860`).

## Impact

- Specs: `web-research` (de onde sai o assunto das consultas e a checagem de
  coerência), `pedagogical-methodology` e `content-generation` (a hierarquia),
  `curadoria-temas` e `curadoria-ui` (o efeito na Etapa 2.5)
- Código: `skills.js` (`planejarConsultasPesquisa`, `pedagCtxBlock`,
  `NIVEL_PESO_ALTO`, `pesquisaWebSkill`, `extrairTopicosSkill`,
  `consolidarCatalogoSkill`, `planoEnsinoSkill`, `SCHEMA_TOPICOS`,
  `SCHEMA_CATALOGO`, skill nova de temas e coerência), `server.js`
  (`/api/search`, `/api/curadoria/extrair`, `/api/curadoria/consolidar`),
  `public/app.js` e `public/index.html` (aviso de divergência e selo de origem)
- **A metodologia não perde peso onde ela manda.** Nada muda na
  `metodologiaSkill`, no formato da aula, nas diretrizes de modalidade ou na
  precedência metodologia > modalidade. O que muda é que ela deixa de decidir
  **o assunto**.
- **Uma etapa ganha um ponto de parada.** A Etapa 2 passa a poder aguardar
  confirmação do usuário antes de pesquisar. É interrupção deliberada: o custo
  de confirmar é um clique; o de não confirmar, um catálogo inteiro sobre outro
  assunto e as buscas pagas para produzi-lo.
- **O catálogo de prompts muda em 18 skills**
  (`docs/tutoriais/catalogo-de-prompts.md`), porque o bloco pedagógico ganha a
  frase de enquadramento. É ruído grande num diff pequeno, e é o preço de
  corrigir num único ponto.
- **Custo**: uma chamada ao modelo de economia por projeto (temas + coerência),
  mais uma busca web por tema de conteúdo dos objetivos, com teto configurável.
  Com teto de 4, o pior caso acrescenta 3 buscas à Etapa 2.5 — a ordem de
  grandeza das 4 a 6 que já existem. A estimativa da etapa precisa refletir isso.
- **Catálogos e cursos já gerados não mudam.** Projetos existentes melhoram ao
  regerar (o botão "Regenerar catálogo" já existe).
- **Correções de deriva** destes specs, incluídas por tocarem os mesmos
  arquivos: `web-research` diz que as consultas são planejadas "a partir de
  ementa, nível, público e tópicos extras" e o código usa o nome do curso; o
  endpoint de extração é `/api/curadoria/extrair` (o spec diz
  `extrair-topicos`); a origem de tema complementar é `"complementar"` no
  código (o spec diz `"usuario"`); e a consulta complementar implementada pede
  "conteúdo, aplicações práticas e referências", não o "como ensinar \<tema>" do
  spec — a forma implementada é a correta sob esta mudança.
