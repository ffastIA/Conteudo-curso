# Spec Delta

## MODIFIED Requirements

### Requirement: PROJECT.md sincronizado com o código
`PROJECT.md` SHALL refletir o cookie de sessão real (`sessionId`), a contagem real de endpoints com o comando que a reproduz, **todas as rotas registradas em `server.js`**, o número atual de testes, os modelos em uso, os modelos de dados novos (`pesquisa.json`, `pesquisa_modulos.json`, `catalogo_temas.json`, estados de aula, `geracao_log.json`) e os gaps G11, G12 e G13.

#### Scenario: Cookie
- **WHEN** um leitor consulta a seção de sessão
- **THEN** o cookie documentado é `sessionId`

#### Scenario: Novos gaps
- **WHEN** a tabela de gaps é consultada
- **THEN** G11, G12 e G13 estão listados com status

#### Scenario: Toda rota do servidor aparece no documento canônico
- **WHEN** uma rota é registrada em `server.js` com `app.get`/`post`/`put`/`delete`/`patch`
- **THEN** o caminho dela aparece no `PROJECT.md`, e não apenas na contagem de endpoints

#### Scenario: Etapa nova não entra só como número
- **WHEN** uma etapa do pipeline é acrescentada ao produto
- **THEN** atualizar apenas a contagem de endpoints ou de capabilities não basta: as rotas da etapa precisam estar descritas, senão a suíte falha

---

### Requirement: README cobre todas as etapas e endpoints
O `README.md` SHALL descrever as etapas que existem no produto — hoje 0 a 7, incluindo a Etapa 2.5 (Curadoria de Temas) — e a lista atual de endpoints.

#### Scenario: Etapas do produto atual
- **WHEN** um leitor procura o fim do pipeline
- **THEN** o README descreve a Etapa 7 (Qualidade pedagógica e PPC) como última

#### Scenario: Etapas removidas não são exigidas
- **WHEN** um leitor procura slides, roteiros de vídeo ou vídeo com avatar
- **THEN** o README não as descreve, porque saíram do produto em `6a2470d`

#### Scenario: Toda rota do servidor aparece na tabela
- **WHEN** uma rota é registrada em `server.js`
- **THEN** o caminho dela aparece na tabela de endpoints do README
