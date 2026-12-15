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

#### Scenario: Etapas concluídas sem projeto.json (muito legado, em saídas/)
- **WHEN** o usuário tenta carregar um projeto **dentro de `saídas/`** cujo diretório tem `.txt` mas não tem `projeto.json`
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
O sistema SHALL reconstruir a sessão a partir do disco, sem pedir confirmação, assim que detectar que a sessão do servidor não tem projeto e o navegador guardar a pasta do projeto aberto. A reconstrução SHALL usar o carregamento de projeto já existente e SHALL NOT fazer nenhuma chamada à OpenAI. O sistema SHALL informar que a sessão do servidor não tem projeto, no momento em que essa falta estorva uma ação do usuário, quando não houver pasta guardada ou quando a reconstrução automática falhar; e SHALL NOT atribuir a falta a uma etapa de geração que o usuário já concluiu.

O clique existia por uma razão: recarregar o projeto repõe os campos da tela com o que está em disco, e isso apaga texto que o usuário digitou e ainda não salvou. Por isso a reconstrução automática SHALL preservar o valor dos campos editados desde a última vez em que tela e disco concordaram, e SHALL repor do disco apenas os demais.

A reconstrução automática SHALL se anunciar na tela: restaurar em silêncio deixaria o usuário sem saber que a tela voltou a valer, o que é pior que o clique que ela substitui.

A reconstrução automática SHALL ser tentada no máximo uma vez por perda detectada, e uma tentativa que falhe SHALL NOT ser repetida sozinha — a ação de um clique permanece disponível. Detecções simultâneas SHALL resultar em uma única reconstrução.

Respostas JSON que dependem de um projeto na sessão SHALL sinalizar `semProjeto` quando ele falta, para que o cliente diagnostique a causa sem precisar de uma requisição adicional. O cliente SHALL reagir a esse sinal; SHALL NOT passar a consultar o estado da sessão periodicamente.

O aviso SHALL permanecer visível enquanto estiver aceso, qualquer que seja a rolagem da página: acender fora da área visível não é avisar. Em 09/12/2026 o aviso acendeu, com a ação de recuperação pronta, a uma página inteira de distância de onde o usuário lia o erro.

Havendo pasta de projeto conhecida pelo navegador, a interface SHALL oferecer
recarregar o projeto em uma ação, reconstruindo a sessão a partir do disco sem
refazer nenhuma etapa paga.

A pasta usada para **reabrir** um projeto SHALL ser guardada apenas no navegador
do usuário (`localStorage`), e o servidor SHALL NOT gravar nenhum ponteiro que
sirva para reabrir projeto. A razão é de privacidade e de controle: caminho
pessoal em arquivo de servidor, e sessões reatadas que o usuário talvez não
quisesse reatar. Guardado no navegador, o caminho fica na máquina de quem o
digitou e some com a limpeza dele.

Isso SHALL NOT ser lido como proibição de o servidor gravar qualquer caminho. O
seletor nativo grava `.ultima-pasta.json` com a última pasta escolhida no diálogo,
para abrir ali da próxima vez (ver `native-folder-picker`). Esse arquivo é conforto
de interface: não reata sessão, não é consultado para carregar projeto, e está no
`.gitignore`. A distinção SHALL ser pelo **uso** — reabrir projeto contra abrir
diálogo —, não pela negação de que o servidor grave caminho algum, que seria falsa:
o caminho em `.ultima-pasta.json` geralmente é o da pasta do projeto.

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
- WHEN o aviso de sessão perdida está aceso
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN o aviso oferece recarregar o projeto
- AND a ação reconstrói a sessão a partir do disco, restaurando a lista de aulas
- AND nenhuma chamada à OpenAI é feita

#### Scenario: Sem pasta guardada, o aviso permanece sem ação
- WHEN a perda de sessão é detectada
- AND o navegador não guarda nenhuma pasta de projeto
- THEN o aviso de sessão perdida é aceso
- AND NÃO oferece a ação de um clique
- AND nenhuma reconstrução é tentada

#### Scenario: O servidor não guarda por onde reabrir um projeto
- WHEN um projeto é configurado ou carregado
- THEN a pasta de onde reabri-lo fica guardada no navegador do usuário
- AND o servidor não grava nenhum arquivo que seja consultado para reabrir projeto

#### Scenario: A pasta inicial do diálogo é outra coisa
- WHEN o usuário escolhe uma pasta no seletor nativo
- THEN o servidor grava essa pasta em `.ultima-pasta.json` para abrir o diálogo ali na próxima vez
- AND esse arquivo não é consultado na recuperação de sessão nem no carregamento de projeto

#### Scenario: Sessão perdida com pasta guardada volta sozinha
- WHEN a perda de sessão é detectada
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN a sessão é reconstruída a partir do disco sem nenhum clique do usuário
- AND o aviso de sessão perdida NÃO é aceso
- AND nenhuma chamada à OpenAI é feita

#### Scenario: A restauração é disparada no momento em que a falta estorva
- WHEN uma resposta sinaliza `semProjeto` durante o uso da tela
- THEN a reconstrução é tentada imediatamente
- AND o usuário não precisa tirar e devolver o foco da janela para ser atendido

#### Scenario: O que o usuário digitou sobrevive à restauração
- WHEN a sessão é reconstruída sozinha
- AND o usuário havia editado um campo desde a última vez que tela e disco concordaram
- THEN esse campo mantém o texto digitado
- AND os campos não editados são repostos com o que está em disco

#### Scenario: A restauração automática se anuncia
- WHEN a sessão é reconstruída sozinha
- THEN a tela informa que o servidor havia reiniciado, que a sessão foi reconstruída a partir do disco e que nada foi regerado

#### Scenario: Restauração que falha não vira laço
- WHEN a reconstrução automática falha
- THEN o aviso de sessão perdida é aceso com a ação de um clique
- AND uma detecção seguinte NÃO dispara nova reconstrução automática
- AND o usuário continua podendo recarregar o projeto pela ação do aviso

#### Scenario: Duas detecções ao mesmo tempo reconstroem uma vez só
- WHEN dois pontos diferentes detectam a perda de sessão antes de a reconstrução terminar
- THEN apenas uma reconstrução é executada

#### Scenario: Escolher uma aula numa sessão perdida deixa de ser beco sem saída
- WHEN o usuário pede a lista de aulas e a resposta sinaliza `semProjeto`
- AND a reconstrução automática é bem-sucedida
- THEN a lista é buscada outra vez e a escolha da aula prossegue normalmente
