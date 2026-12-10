## Purpose

Persistir os campos estruturados da sessão (BNCC, metodologia, aulas, inputs
por etapa) em `projeto.json` a cada etapa concluída, e reconstruir a sessão e
os campos editáveis do frontend a partir desses dados após um restart do
servidor.

## Requirements

### Requirement: Campos de sessão persistidos em disco
A sessão em memória SHALL ter os campos `bncc`, `metodologia`, `aulas` (LessonMeta[]) e `inputs` persistidos em `{courseScrDir}/projeto.json` a cada etapa concluída. Os campos textuais (`.txt`) são persistidos em `courseScrDir` individualmente.

O campo `inputs` SHALL ser um objeto flat com as seguintes chaves, sempre refletindo o último valor submetido pelo usuário:
- `topicos` (string): tópicos inseridos na Etapa 2
- `limite` (number): número de fontes selecionado na Etapa 2
- `ajustesEnsino` (string): ajustes inseridos na Etapa 3
- `observacoesAula` (string): observações inseridas na Etapa 4

`courseScrDir(sess)` é o subdiretório `/scr` dentro da pasta raiz do projeto (`pastaProjeto` ou `saídas/{slug}/`).

#### Scenario: Sessão com BNCC ativo persistida
- **WHEN** qualquer etapa é concluída e `sess.bncc.ativo === true`
- **THEN** `{courseScrDir}/projeto.json` contém `{ bncc: { ativo: true, publico, nivel, itens: [...] } }`

#### Scenario: Sessão sem BNCC persistida
- **WHEN** qualquer etapa é concluída e `sess.bncc.ativo === false`
- **THEN** `{courseScrDir}/projeto.json` contém `{ bncc: { ativo: false, publico: null, nivel: null, itens: [] } }`

#### Scenario: Metodologia persistida
- **WHEN** qualquer etapa é concluída após `sess.metodologia` ser definida
- **THEN** `{courseScrDir}/projeto.json` contém `{ metodologia: "..." }` com o texto completo

#### Scenario: Array de aulas persistido
- **WHEN** a Etapa 4 (plano de aulas) é concluída e `sess.aulas` está populado
- **THEN** `{courseScrDir}/projeto.json` contém `{ aulas: [{ titulo, modulo, objetivos }, ...] }` com todas as aulas

#### Scenario: Inputs da Etapa 2 persistidos
- **WHEN** o usuário aciona a geração da pesquisa web (`GET /api/search`) com `topicos` e `limite`
- **THEN** `projeto.json` contém `{ inputs: { topicos: "...", limite: N, ... } }` com os valores submetidos

#### Scenario: Input da Etapa 3 persistido
- **WHEN** o usuário aciona a geração do plano de ensino (`GET /api/plano-ensino`) com `ajustes`
- **THEN** `projeto.json` contém `{ inputs: { ajustesEnsino: "...", ... } }` com o valor submetido

#### Scenario: Input da Etapa 4 persistido
- **WHEN** o usuário aciona a geração do plano de aula (`GET /api/plano-aula`) com `observacoes`
- **THEN** `projeto.json` contém `{ inputs: { observacoesAula: "...", ... } }` com o valor submetido

#### Scenario: inputs ausente em projetos legados
- **WHEN** `projeto.json` existe mas não contém o campo `inputs`
- **THEN** o sistema carrega o projeto normalmente e trata `inputs` como `{}` sem erro

---

### Requirement: Reconexão de sessão após restart do servidor
O sistema SHALL ser capaz de reconstruir uma sessão funcional completa a partir dos arquivos em disco, sem nenhuma chamada à OpenAI, quando o usuário retomar um projeto após perda de sessão.

A resposta de `POST /api/carregar-projeto` SHALL incluir os campos `config`, `metodologia` e `inputs` para que o frontend possa repopular os campos editáveis sem requisição adicional.

Na carga, o sistema SHALL executar `migrarSeNecessario(slug)` que detecta estrutura plana legada (arquivos `.txt` e `projeto.json` direto em `saídas/{slug}/`) e os move para `saídas/{slug}/scr/` antes de prosseguir.

#### Scenario: Restart com projeto.json presente em /scr
- **WHEN** o servidor reinicia, o usuário retorna ao browser e seleciona o projeto pelo nome
- **THEN** `sess.config` (incluindo `pastaProjeto`), `sess.bncc`, `sess.metodologia`, `sess.aulas` e `sess.inputs` são restaurados do `{courseScrDir}/projeto.json`, e campos textuais são restaurados dos `.txt` via `readMemory()` a partir de `courseScrDir`

#### Scenario: Resposta inclui dados para repopulação do frontend
- **WHEN** `POST /api/carregar-projeto` conclui com sucesso
- **THEN** a resposta JSON contém `{ ok: true, config: {...}, metodologia: "...", inputs: {...}, etapasCarregadas: [...], stages: {...}, nome: "..." }`

#### Scenario: Projeto legado migrado automaticamente ao carregar
- **WHEN** `POST /api/carregar-projeto` é chamado para um projeto com arquivos na raiz plana (sem `/scr`)
- **THEN** o sistema move `.txt` e `projeto.json` para `saídas/{slug}/scr/` e carrega normalmente sem perda de dados

#### Scenario: Etapas concluídas sem projeto.json (muito legado)
- **WHEN** o usuário tenta carregar um projeto cujo diretório tem `.txt` mas não tem `projeto.json`
- **THEN** o sistema carrega os campos textuais disponíveis, sinaliza `camposFaltantes: ["bncc", "metodologia", "aulas"]` e o usuário pode reinserir esses campos nas etapas correspondentes sem precisar regenerar os textos

#### Scenario: projeto.json corrompido
- **WHEN** `projeto.json` existe mas não é JSON válido
- **THEN** o sistema ignora o `projeto.json`, carrega apenas os `.txt` disponíveis e retorna `{ ok: true, aviso: "projeto.json corrompido — campos estruturados não carregados" }`

#### Scenario: Projeto completo restaurado com catálogo
- **WHEN** o usuário carrega um projeto que tem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` é populado com o conteúdo do arquivo lido via `fs.readFileSync`
- **THEN** todos os demais campos de sessão (metodologia, ementa, pesquisa, planoEnsino, etc.) são restaurados conforme comportamento anterior

#### Scenario: Projeto sem catálogo de temas é carregado normalmente
- **WHEN** o usuário carrega um projeto sem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` permanece `null`
- **THEN** nenhum erro é gerado; o carregamento prossegue normalmente

#### Scenario: Arquivo de catálogo corrompido não impede carregamento
- **WHEN** `scr/catalogo_temas.json` existe mas contém JSON inválido
- **THEN** o erro de parse é capturado em `try/catch`
- **THEN** `sess.catalogoTemas` é definido como `null`
- **THEN** o carregamento do projeto prossegue com os demais campos

---

### Requirement: Campos editáveis restaurados no frontend ao carregar projeto
Ao carregar um projeto existente, o frontend SHALL preencher automaticamente todos os campos editáveis de cada etapa com os valores presentes em `data.config` e `data.inputs` retornados pelo servidor.

Os campos SHALL ser restaurados para:
- **Etapa 1**: `nome`, `publico`, `carga`, `duracao`, `nivel`, `objetivos`, `modalidade`, `proporcaoTeoricoPratico`, `preRequisitos`, `pastaProjeto` — a partir de `data.config`
- **Etapa 0**: texto da metodologia exibido no painel `#metodologiaResult` e botões `#metodologiaActions` visíveis — a partir de `data.metodologia`
- **Etapa 2**: `topicos`, `limite` — a partir de `data.inputs`
- **Etapa 3**: `ajustesEnsino` — a partir de `data.inputs`
- **Etapa 4**: `observacoesAula` — a partir de `data.inputs`

#### Scenario: Formulário da Etapa 1 repopulado
- **WHEN** o usuário seleciona um projeto existente e `data.config` está presente na resposta
- **THEN** todos os campos do formulário `#configForm` são preenchidos com os valores de `data.config` antes do redirecionamento para a etapa máxima concluída

#### Scenario: Metodologia restaurada no painel
- **WHEN** o usuário seleciona um projeto existente e `data.metodologia` é uma string não vazia
- **THEN** `#metodologiaResult` exibe o texto renderizado em markdown e `#metodologiaActions` fica visível

#### Scenario: Campos de texto livre das etapas 2–4 restaurados
- **WHEN** o usuário seleciona um projeto existente e `data.inputs` contém valores para `topicos`, `ajustesEnsino` e/ou `observacoesAula`
- **THEN** os campos `#topicos`, `#limite`, `#ajustesEnsino` e `#observacoesAula` são preenchidos com os respectivos valores

#### Scenario: inputs ausente ou parcial — campos permanecem em branco
- **WHEN** `data.inputs` é `null`, `undefined` ou não contém determinada chave
- **THEN** o campo correspondente permanece em branco sem erro e sem limpar valores previamente digitados pelo usuário

### Requirement: Preservação das aulas já gravadas em projeto.json
`saveProject()` SHALL NOT apagar `projeto.aulas` quando `sess.aulas` estiver ausente ou vazio. Como `saveProject()` é chamado por várias rotas que não têm relação com o plano de aulas, gravar `[]` por omissão destrói a lista no disco e impede a restauração lazy de `GET /api/aulas`. A lista em disco SHALL ser sobrescrita apenas quando a sessão realmente tiver aulas.

#### Scenario: Sessão sem aulas preserva o que está no disco
- **WHEN** `projeto.json` contém 8 aulas e `sess.aulas` está vazio ou indefinido
- **AND** uma rota qualquer chama `saveProject(sess)`
- **THEN** `projeto.aulas` continua com as 8 aulas no disco

#### Scenario: Sessão com aulas sobrescreve o disco
- **WHEN** `sess.aulas` tem 7 aulas e `saveProject(sess)` é chamado
- **THEN** `projeto.aulas` passa a ter as 7 aulas da sessão

#### Scenario: Projeto novo grava lista vazia
- **WHEN** `projeto.json` ainda não existe e `sess.aulas` está vazio
- **THEN** `projeto.aulas` é gravado como `[]`, sem erro

### Requirement: Perda de sessão é anunciada no ponto de uso e recuperável em um clique
O sistema SHALL informar que a sessão do servidor não tem projeto no momento em que essa falta estorva uma ação do usuário, e SHALL NOT atribuir a falta a uma etapa de geração que o usuário já concluiu.

A detecção de sessão perdida existente só era avaliada quando a janela ganhava foco. Um reinício no meio do uso — com o usuário olhando a mesma aba — não acendia aviso nenhum, e cada funcionalidade falhava com a sua própria explicação, nenhuma delas verdadeira. O caso observado mandava refazer a Etapa 4, que havia acabado de concluir com sucesso e cujo resultado estava íntegro em disco.

Respostas JSON que dependem de um projeto na sessão SHALL sinalizar `semProjeto` quando ele falta, para que o cliente diagnostique a causa sem precisar de uma requisição adicional. O cliente SHALL reagir a esse sinal; SHALL NOT passar a consultar o estado da sessão periodicamente.

O aviso SHALL permanecer visível enquanto estiver aceso, qualquer que seja a rolagem da página: acender fora da área visível não é avisar. Em 09/12/2026 o aviso acendeu, com a ação de recuperação pronta, a uma página inteira de distância de onde o usuário lia o erro.

Havendo pasta de projeto conhecida pelo navegador, a interface SHALL oferecer recarregar o projeto em uma ação, reconstruindo a sessão a partir do disco sem refazer nenhuma etapa paga. A pasta SHALL ser guardada apenas no navegador do usuário; o servidor SHALL NOT gravar um ponteiro para o último projeto aberto.

#### Scenario: Lista de aulas pedida em sessão sem projeto
- WHEN o cliente pede a lista de aulas
- AND a sessão não tem projeto
- THEN a resposta inclui `semProjeto: true`
- AND continua trazendo a lista vazia, sem mudar o status HTTP

#### Scenario: Banner aceso no momento em que a falta estorva
- WHEN uma resposta sinaliza `semProjeto` durante o uso da tela
- THEN o banner de sessão perdida é aceso imediatamente
- AND o usuário não precisa tirar e devolver o foco da janela para ser avisado

#### Scenario: O aviso aceso acompanha a rolagem
- WHEN o aviso de sessão perdida está aceso
- AND o usuário está lendo uma etapa distante do topo da página
- THEN o aviso continua visível sem que ele precise rolar até o topo
- AND a página NÃO rola sozinha, tirando-o de onde estava

#### Scenario: Recarregar projeto em um clique
- WHEN o banner de sessão perdida está aceso
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN o banner oferece recarregar o projeto
- AND a ação reconstrói a sessão a partir do disco, restaurando a lista de aulas
- AND nenhuma chamada à OpenAI é feita

#### Scenario: Sem pasta guardada, o aviso permanece sem ação
- WHEN o banner de sessão perdida está aceso
- AND o navegador não guarda nenhuma pasta de projeto
- THEN o banner mostra apenas a orientação de carregar o projeto
- AND NÃO oferece a ação de um clique

#### Scenario: A pasta do projeto não é gravada pelo servidor
- WHEN um projeto é configurado ou carregado
- THEN a pasta fica guardada no navegador do usuário
- AND o servidor NÃO grava nenhum arquivo apontando para o último projeto aberto
