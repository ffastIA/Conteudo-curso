# Spec Delta

## MODIFIED Requirements

### Requirement: Gatilhos do disjuntor por unidade de trabalho
Além das falhas consecutivas da API, o disjuntor SHALL disparar por cinco gatilhos avaliados por unidade de trabalho (módulo ou aula): (1) o custo real de uma aula passa de `DISJUNTOR_FATOR_CUSTO` (padrão 2) vezes a estimativa dela; (2) o mesmo código de erro se repete `DISJUNTOR_ERROS_SEGUIDOS` (padrão 3) vezes em sequência; (3) um ciclo de melhoria termina com ganho médio menor que `DISJUNTOR_GANHO_MIN` (padrão igual a `EPSILON_CONVERGENCIA`); (4) as continuações de uma aula de conteúdo esgotam `MAX_CONTINUACOES_CONTEUDO` sem terminar; (5) o projeto já tem tantos ciclos de melhoria quanto o máximo do perfil escolhido (`limite_ciclos`, imposto só com teto ou perfil escolhido de propósito). Os limites SHALL ser configuráveis por variável e o usuário SHALL poder liberá-los pela decisão `aumentar-limite`. O plano de aula mantém o comportamento anterior de texto truncado. O gatilho (3) SHALL interromper a etapa nos perfis Econômico e Padrão e SHALL apenas avisar no Premium. Sem teto de orçamento configurado, os gatilhos SHALL continuar ativos, pois protegem de comportamento anormal e não do total.

#### Scenario: Gatilho de custo
- **WHEN** uma aula estimada em US$ 0,05 já custou US$ 0,11 e ainda não terminou
- **THEN** o disjuntor dispara com o motivo `custo`

#### Scenario: Gatilho de erro repetido
- **WHEN** a mesma falha ocorre três vezes seguidas na mesma etapa
- **THEN** o disjuntor dispara com o motivo `erro_repetido`

#### Scenario: Gatilho de ciclo sem ganho
- **WHEN** um ciclo de melhoria no perfil Padrão termina com ganho médio abaixo de `DISJUNTOR_GANHO_MIN`
- **THEN** o disjuntor dispara com o motivo `sem_ganho` e a etapa para

#### Scenario: Ciclo sem ganho no Premium
- **WHEN** o mesmo ocorre no perfil Premium
- **THEN** o sistema emite um aviso e a etapa continua

#### Scenario: Continuações esgotadas
- **WHEN** uma seção atinge o limite de continuações sem terminar
- **THEN** o disjuntor dispara com o motivo `continuacoes`

#### Scenario: Limite de ciclos do perfil
- **WHEN** o perfil Econômico foi escolhido (máx. 1 ciclo) e o projeto já tem 2 ciclos
- **THEN** o disjuntor dispara com o motivo `limite_ciclos` antes de qualquer chamada e antes de criar o snapshot do ciclo

#### Scenario: Falhas da API continuam contando
- **WHEN** a API falha `DISJUNTOR_FALHAS` vezes seguidas
- **THEN** o disjuntor existente recusa novas chamadas pelo tempo de espera configurado, como antes desta capability

#### Scenario: Valores configuráveis
- **WHEN** `DISJUNTOR_FATOR_CUSTO=3`
- **THEN** o gatilho de custo só dispara acima de três vezes a estimativa
