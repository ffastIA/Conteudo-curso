## Purpose

Manter a documentação do repositório (`README.md`, `.env.example`,
`CLAUDE.md`) fiel ao sistema realmente implementado.
## Requirements
### Requirement: README fiel ao sistema real
O `README.md` SHALL descrever o pipeline com as etapas realmente implementadas (0–8, incluindo slides), listar os endpoints existentes em `server.js` e nomear os modelos de IA efetivamente usados (`gpt-4o-mini` e `gpt-4o-search-preview`).

#### Scenario: Pipeline e endpoints corretos
- **WHEN** o README é comparado com as rotas de `server.js` (grep `^app\.(get|post)\(`)
- **THEN** toda rota da tabela do README existe no código e a etapa de slides (`/api/slides`) está documentada

#### Scenario: Modelo antigo não é mais citado como gerador
- **WHEN** o README é inspecionado
- **THEN** `gpt-4o-mini` aparece como modelo de geração e nenhuma menção descreve `gpt-4o` como o gerador das etapas

### Requirement: Exemplo de configuração de ambiente sem segredos
O repositório SHALL conter `.env.example` na raiz listando as variáveis de ambiente suportadas, com `OPENAI_API_KEY` obrigatória documentada e **sem nenhum valor preenchido**.

#### Scenario: Placeholder vazio
- **WHEN** `.env.example` é lido
- **THEN** a linha `OPENAI_API_KEY=` não contém nenhum caractere após o `=`

#### Scenario: Arquivo versionável
- **WHEN** `git check-ignore .env.example` é executado
- **THEN** o comando sai com código 1 (o arquivo não é ignorado)

### Requirement: Ponto de entrada para agentes
O repositório SHALL conter `CLAUDE.md` na raiz que referencia `PROJECT.md` como guia canônico e lista os comandos de verificação do projeto (`npm test`, `npm run test:coverage`).

#### Scenario: Ponteiro para o guia canônico
- **WHEN** `CLAUDE.md` é lido
- **THEN** ele menciona `PROJECT.md` e contém os comandos `npm test` e `npm run test:coverage`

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

### Requirement: Configuração OpenSpec atual
`openspec/config.yaml` SHALL NOT referenciar `specs.yaml` inexistente e SHALL listar os modelos e gaps atuais.

#### Scenario: Referência obsoleta
- **WHEN** `openspec/config.yaml` é lido
- **THEN** não há menção a `specs.yaml`

### Requirement: Status dos planos atualizado
`plans/README.md` SHALL refletir o status real dos planos 001 a 005.

#### Scenario: Plano concluído
- **WHEN** um plano já foi implementado
- **THEN** o `plans/README.md` não o marca como TODO

