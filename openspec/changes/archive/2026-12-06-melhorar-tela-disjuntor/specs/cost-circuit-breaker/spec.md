# Spec Delta

## ADDED Requirements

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
