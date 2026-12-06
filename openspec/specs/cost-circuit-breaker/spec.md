# cost-circuit-breaker Specification

## Purpose
TBD - created by archiving change governanca-de-custo. Update Purpose after archive.
## Requirements
### Requirement: Gatilhos do disjuntor por unidade de trabalho
Além das falhas consecutivas da API, o disjuntor SHALL disparar por quatro gatilhos avaliados por unidade de trabalho (módulo ou aula): (1) o custo real de uma aula passa de `DISJUNTOR_FATOR_CUSTO` (padrão 2) vezes a estimativa dela; (2) o mesmo código de erro se repete `DISJUNTOR_ERROS_SEGUIDOS` (padrão 3) vezes em sequência; (3) um ciclo de melhoria termina com ganho médio menor que `DISJUNTOR_GANHO_MIN` (padrão igual a `EPSILON_CONVERGENCIA`); (4) as continuações de uma aula de conteúdo esgotam `MAX_CONTINUACOES_CONTEUDO` sem terminar; (5) o projeto já tem tantos ciclos de melhoria quanto o máximo do perfil escolhido (`limite_ciclos`, imposto só com teto ou perfil escolhido de propósito). Os limites SHALL ser configuráveis por variável e o usuário SHALL poder liberá-los pela decisão `aumentar-limite`. O plano de aula mantém o comportamento anterior de texto truncado. O gatilho (3) SHALL interromper a etapa nos perfis Econômico e Padrão e SHALL apenas avisar no Premium. Sem teto de orçamento configurado, os gatilhos SHALL continuar ativos, pois protegem de comportamento anormal e não do total.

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

### Requirement: Efeito do disparo e decisão do usuário
Ao disparar, o disjuntor SHALL interromper a etapa, registrar o motivo em `scr/uso.json`
e no log, marcar a unidade como incompleta com o texto parcial gravado somente em
`.partial` (nunca no arquivo oficial), emitir o evento SSE `disjuntor` com o motivo,
a unidade e as opções `aumentar-limite`, `trocar-perfil` e `pular`, e aguardar a
decisão do usuário por `POST /api/orcamento`. O reset pode ocorrer de duas formas:
(1) manualmente, pela decisão do usuário via `POST /api/orcamento`; (2) automaticamente,
quando uma geração de conteúdo conclui com sucesso (evento `done` enviado) — tanto a
geração de todas as aulas quanto um preview (`preview=1`) —, pois o objetivo da rodada
foi atingido e o estado do disjuntor anterior não deve bloquear rodadas futuras. O reset
automático SHALL ocorrer apenas no caminho de sucesso: quando a etapa termina em erro, o
estado SHALL permanecer pendente, porque `POST /api/orcamento` recusa decisões sem um
disparo aguardando. Pular uma unidade SHALL mantê-la marcada como incompleta e SHALL NOT
incluí-la como concluída em nenhum arquivo consolidado.

#### Scenario: Aula incompleta preservada como parcial
- **WHEN** o disjuntor dispara durante a geração da aula 5
- **THEN** o texto gerado até ali fica em `aula05_conteudo.partial.txt`, o arquivo oficial da aula 5 não é criado e o evento `disjuntor` é emitido

#### Scenario: Decisão de aumentar o limite
- **WHEN** o usuário escolhe `aumentar-limite` para o gatilho de custo
- **THEN** o novo limite vale, o estado do disjuntor é limpo e a etapa pode ser executada de novo para retomar

#### Scenario: Decisão de pular
- **WHEN** o usuário escolhe `pular` a aula 5
- **THEN** a aula 5 continua marcada como incompleta, a etapa segue para a aula 6 ao ser executada de novo, e a aula 5 não aparece como concluída

#### Scenario: Reset só manual durante geração em curso
- **WHEN** o disjuntor disparou e o usuário não decidiu e a geração ainda não concluiu
- **THEN** executar a etapa de novo interrompe de imediato com a mesma mensagem, sem nenhuma chamada à OpenAI

#### Scenario: Troca de perfil como decisão
- **WHEN** o usuário escolhe `trocar-perfil` para o Econômico
- **THEN** o perfil passa a valer, o estado do disjuntor é limpo e a retomada usa o novo perfil

#### Scenario: Geração concluída limpa o disjuntor automaticamente
- **WHEN** a geração de todas as aulas conclui (evento `done` enviado ao cliente)
- **THEN** o servidor zera `sess.uso.disjuntor` e persiste `uso.json` via `governanca.gravarUso`
- **AND** uma nova execução de `GET /api/conteudo` não é bloqueada pelo disjuntor anterior

#### Scenario: Preview concluído limpa o disjuntor automaticamente
- **WHEN** um preview conclui com sucesso e o servidor envia `done` com `preview: true`
- **THEN** o servidor zera `sess.uso.disjuntor` e persiste `uso.json` via `governanca.gravarUso`
- **AND** a geração completa seguinte não é bloqueada por um disparo anterior ao preview

#### Scenario: Preview que falha mantém o disparo pendente para decisão
- **WHEN** o disjuntor dispara durante um preview e a etapa termina com evento `error`
- **THEN** `sess.uso.disjuntor` permanece com `resolvido: false`
- **AND** `POST /api/orcamento` aceita a decisão do usuário (`aumentar-limite`, `trocar-perfil` ou `pular`)

### Requirement: Decisão de continuar apenas a unidade afetada
Além de `aumentar-limite`, `trocar-perfil` e `pular`, o disparo do disjuntor SHALL aceitar a decisão `continuar` em `POST /api/orcamento`. Essa decisão SHALL registrar a unidade afetada em `uso.liberadas` (espelhando `uso.puladas`) e SHALL NOT alterar `uso.limites`, `uso.perfil` nem `uso.tetos`: a proteção das demais unidades permanece como estava. `verificarUnidade()` SHALL sair sem disparar quando a unidade atual estiver liberada. A liberação SHALL valer apenas para a rodada em curso: ao concluir com sucesso a geração de conteúdo ou um preview, o servidor SHALL descartar `uso.liberadas` junto com `uso.disjuntor`. Como `verificarUnidade()` avalia somente o gatilho de custo, a decisão `continuar` SHALL ser oferecida na tela apenas para o motivo `custo`.

#### Scenario: Continuar libera só a aula que disparou
- **WHEN** o disjuntor dispara por `custo` na aula 7 e o usuário escolhe `continuar`
- **THEN** `uso.liberadas["aula 7"]` passa a `true`
- **AND** `uso.limites.fatorCusto` permanece com o valor que tinha antes
- **AND** o estado do disjuntor é limpo

#### Scenario: Aula liberada não dispara de novo pelo custo
- **WHEN** a aula 7 está liberada e a etapa é executada de novo
- **THEN** `verificarUnidade()` não dispara para a aula 7, mesmo que o custo dela passe do fator
- **AND** a aula 7 é gerada até o fim

#### Scenario: Demais aulas continuam protegidas
- **WHEN** a aula 7 está liberada e a geração chega à aula 8
- **THEN** a aula 8 é avaliada pelo fator de custo original
- **AND** o disjuntor dispara normalmente se a aula 8 passar do limite

#### Scenario: Liberação é descartada ao concluir a rodada
- **WHEN** a geração de conteúdo ou um preview conclui com sucesso (evento `done` enviado)
- **THEN** o servidor zera `uso.liberadas` e persiste `uso.json`
- **AND** uma rodada seguinte volta a avaliar todas as aulas pelo fator de custo

#### Scenario: Continuar sem disparo pendente é recusado
- **WHEN** `POST /api/orcamento` recebe `decisao: "continuar"` e não há disparo aguardando decisão
- **THEN** a requisição é recusada com a mensagem de que não há disparo aguardando decisão
- **AND** nada em `uso.json` é alterado

### Requirement: Registro auditável dos disparos
Cada disparo do disjuntor SHALL ser registrado em `scr/uso.json` com o motivo, a unidade de trabalho, os valores que o causaram (por exemplo custo real e estimativa) e o momento, e SHALL aparecer no log estruturado com o mesmo identificador do trace. Com o Langfuse habilitado, o `generation` ou span da unidade SHALL levar o nível de aviso e o motivo como metadado.

#### Scenario: Registro do disparo
- **WHEN** o gatilho de custo dispara
- **THEN** `uso.json` registra o motivo `custo`, o custo real, a estimativa, a unidade e o momento

#### Scenario: Correlação com o trace
- **WHEN** o disparo ocorre com o Langfuse habilitado
- **THEN** o log do disparo contém o `traceId` da requisição e o span correspondente leva o motivo como metadado

