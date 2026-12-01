# correcoes-aulas-delay Specification

## Purpose
Correções para dois bugs detectados em cursos longos: contagem errada de aulas geradas e erros de conexão por excesso de requisições à API OpenAI sem pausa entre aulas.
## Requirements
### Requirement: Pausa configurável entre aulas em /api/conteudo
O endpoint `GET /api/conteudo` MUST respeitar a variável de ambiente `CONTEUDO_PAUSA_MS` (padrão 2000 ms) como pausa entre o processamento de cada aula no loop de workers.

#### Scenario: Pausa aplicada entre aulas consecutivas
- **WHEN** `GET /api/conteudo` processa múltiplas aulas e `CONTEUDO_PAUSA_MS > 0`
- **THEN** após cada aula processada, aguarda `CONTEUDO_PAUSA_MS` ms antes de iniciar a próxima (exceto após a última aula)

#### Scenario: Pausa zero desliga o delay
- **WHEN** `CONTEUDO_PAUSA_MS=0`
- **THEN** nenhum delay é adicionado; comportamento idêntico ao anterior

#### Scenario: Cliente desconecta durante a pausa
- **WHEN** o cliente SSE desconecta enquanto a pausa está em andamento
- **THEN** a próxima aula não é iniciada (verificado por `client.disconnected`)

### Requirement: planoEnsinoSkill recebe o número esperado de aulas
`planoEnsinoSkill` MUST receber `numAulas` calculado a partir de `carga × 60 / duracao` e incluir essa informação no prompt enviado ao LLM.

#### Scenario: Prompt contém o total de aulas esperado
- **WHEN** `planoEnsinoSkill` é chamado com `numAulas` preenchido
- **THEN** o prompt inclui "Total de aulas: N aulas de X min" orientando a estruturação dos módulos

#### Scenario: numAulas não informado — backward compat
- **WHEN** `planoEnsinoSkill` é chamado sem `numAulas`
- **THEN** o prompt não inclui a linha de total de aulas; comportamento idêntico ao anterior
