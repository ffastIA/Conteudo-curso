## MODIFIED Requirements

### Requirement: Carregamento de projeto restaura estado da sessão
O sistema SHALL restaurar todos os campos de sessão relevantes ao carregar um projeto salvo em disco,
incluindo o catálogo de temas da curadoria quando presente.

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
