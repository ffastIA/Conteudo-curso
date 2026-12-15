# Spec Delta

## MODIFIED Requirements

### Requirement: Carregar projeto existente na sessão
O sistema SHALL reconstruir a sessão completa a partir do `projeto.json` e dos
arquivos `.txt` encontrados na pasta informada pelo cliente, sem realizar nenhuma
chamada à OpenAI.

A pasta SHALL passar pela validação de `local-network-boundary` antes de qualquer
leitura. O carregamento **só pelos `.txt`**, sem `projeto.json`, SHALL ser
entendido como o caminho dos projetos que moram em `saídas/`: fora de `saídas/`,
uma pasta com conteúdo e sem `projeto.json` é recusada antes de chegar lá. O sistema SHALL receber o caminho absoluto da pasta do projeto diretamente na requisição (não um `slug` resolvido indiretamente), SHALL definir `sess.config.pastaProjeto` como esse caminho incondicionalmente (mesmo que o `projeto.json` da pasta contenha um valor diferente ou vazio), e SHALL retornar, além dos campos já existentes, a lista de arquivos reais encontrados na pasta (escaneados diretamente do disco).

#### Scenario: Projeto válido com projeto.json completo
- **WHEN** o cliente faz `POST /api/carregar-projeto` com `{ pasta: "C:/MeusCursos/Python" }` e essa pasta contém `scr/projeto.json`
- **THEN** o sistema popula `sess.config`, `sess.bncc`, `sess.metodologia`, `sess.aulas` a partir do `projeto.json` e carrega os campos textuais (`ementa`, `pesquisa`, `planoEnsino`, `planoAula`, `conteudo`) a partir dos `.txt` correspondentes
- **THEN** `sess.config.pastaProjeto` é definido como `"C:/MeusCursos/Python"`, independentemente do que estava gravado em `projeto.json.config.pastaProjeto`
- **THEN** a resposta inclui `{ ok: true, etapasCarregadas: string[], camposFaltantes: string[], arquivos: [...] }`, onde `arquivos` reflete o escaneamento real da pasta (não o campo `stages` do `projeto.json`)

#### Scenario: Projeto sem projeto.json (legado, dentro de saídas/)
- **WHEN** o cliente faz `POST /api/carregar-projeto` com `{ pasta }` apontando para uma pasta **dentro de `saídas/`** que tem `.txt` mas não tem `scr/projeto.json`
- **THEN** o sistema carrega apenas os campos textuais disponíveis nos `.txt` encontrados, retorna `camposFaltantes: ["bncc", "metodologia", "aulas"]`, define `sess.config.pastaProjeto = pasta`, e o frontend alerta o usuário para reinserir os campos faltantes

#### Scenario: Pasta com .txt e sem projeto.json fora de saídas/
- **WHEN** a pasta tem conteúdo, não tem `scr/projeto.json` nem `.bak` de corrompido, e está fora de `saídas/`
- **THEN** a requisição é recusada com 400 pela validação de pasta, sem carregar nada
- **THEN** o fluxo legado não é alcançado: ele existe para os projetos que moram em `saídas/`

#### Scenario: Pasta inexistente
- **WHEN** o cliente faz `POST /api/carregar-projeto` com `{ pasta }` que não existe no disco
- **THEN** o sistema retorna status 404 com `{ error: "Pasta não encontrada" }`

#### Scenario: Pasta não informada
- **WHEN** o cliente faz `POST /api/carregar-projeto` sem o campo `pasta` (ou vazio)
- **THEN** o sistema retorna status 400 com uma mensagem de erro indicando que a pasta é obrigatória
