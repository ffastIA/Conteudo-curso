# Spec Delta

## ADDED Requirements

### Requirement: Painel do disjuntor informa a situação atual
Ao abrir a decisão de um disparo do disjuntor, o painel SHALL exibir, em linguagem comum e antes dos botões: (1) por que parou, com o gasto real da unidade e o valor previsto quando o motivo for `custo`; (2) a configuração vigente — limite de segurança em uso e perfil de custo ativo; (3) o gasto e o saldo do projeto, quando houver teto configurado. Os dados SHALL vir de `GET /api/orcamento` (campos `limites`, `perfil` e `projeto`) e do próprio evento SSE `disjuntor` (campo `valores`), sem nova rota. Linhas cujo dado não existir SHALL ser omitidas em vez de exibidas vazias.

#### Scenario: Disparo por custo mostra gasto, previsto e limite
- **WHEN** o disjuntor dispara por `custo` na aula 7, que custou US$ 0,1120 contra US$ 0,0500 previstos, com limite de 2×
- **THEN** o painel informa quanto a aula custou e quanto estava previsto
- **AND** informa que o limite de segurança em uso é de 2× o previsto
- **AND** informa qual é o perfil de custo ativo

#### Scenario: Projeto sem teto omite a linha de saldo
- **WHEN** o projeto não tem teto de orçamento configurado
- **THEN** o painel não exibe linha de gasto ou saldo do projeto
- **AND** as demais informações continuam visíveis

### Requirement: Ações do disjuntor descrevem o resultado
Cada ação oferecida no painel do disjuntor SHALL ter rótulo orientado ao resultado e uma explicação curta do efeito concreto sobre o projeto, com os números reais quando houver. O painel SHALL oferecer uma saída explícita ("parar por agora") que fecha a decisão sem enviar nada ao servidor, mantendo o disparo pendente para ser decidido depois.

#### Scenario: Aumentar o limite mostra o novo valor
- **WHEN** o limite em uso é 2× e o painel oferece aumentar o limite
- **THEN** a explicação da ação informa o valor que passará a valer (3×)
- **AND** deixa claro que vale também para as próximas aulas

#### Scenario: Continuar esta aula aparece só no motivo custo
- **WHEN** o disparo é por `custo`
- **THEN** o painel oferece a ação de continuar apenas aquela aula
- **AND** a explicação informa que o limite do projeto não muda

#### Scenario: Motivo sem unidade não oferece continuar
- **WHEN** o disparo é por `sem_ganho`, `limite_ciclos`, `erro_repetido` ou `continuacoes`
- **THEN** a ação de continuar apenas a unidade não é exibida
- **AND** as ações exibidas são as que produzem efeito para aquele motivo

#### Scenario: Parar por agora mantém o disparo pendente
- **WHEN** o usuário escolhe parar por agora
- **THEN** o painel fecha sem chamar `POST /api/orcamento`
- **AND** o disparo continua registrado em `uso.json` aguardando decisão
- **AND** a etapa não é retomada

### Requirement: Retomada da etapa após a decisão
Depois de uma decisão que libera a continuação (`continuar`, `aumentar-limite`, `trocar-perfil` ou `pular`), a UI SHALL retomar automaticamente a etapa interrompida, sem exigir que o usuário localize e acione de novo o botão da etapa. O fluxo SSE SHALL aceitar uma ação de retomada opcional por etapa; etapas que não a informarem mantêm o comportamento anterior de reexecução manual.

#### Scenario: Geração de conteúdo retoma sozinha
- **WHEN** o disjuntor dispara durante a Etapa 5 e o usuário escolhe continuar a aula
- **THEN** o painel fecha e a geração de conteúdo é reiniciada automaticamente
- **AND** o servidor pula as aulas já completas e segue da aula interrompida

#### Scenario: Prévia retoma com a mesma aula escolhida
- **WHEN** o disjuntor dispara durante a prévia da aula 7 e o usuário decide continuar
- **THEN** a prévia é refeita para a aula 7
- **AND** o modal de seleção de aula não é reaberto

#### Scenario: Parar por agora não retoma
- **WHEN** o usuário escolhe parar por agora
- **THEN** nenhuma etapa é reiniciada
