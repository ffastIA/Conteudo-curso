# Spec Delta

## MODIFIED Requirements

### Requirement: Skill de plano de ensino recebe temas estruturados
O sistema SHALL passar os temas curados como lista estruturada para `planoEnsinoSkill`,
além do bloco de pesquisa existente.

Depois de gerado o plano, o sistema SHALL conferir mecanicamente que cada tema
com `selecionado: true` aparece no texto, pelo **nome ou por um dos sinônimos**.
A conferência SHALL NOT depender de `id` de tema por módulo: o plano é texto
corrido e os temas vão ao prompt pelo nome.

Faltando tema, o sistema SHALL fazer **uma** nova tentativa, nomeando no prompt
os temas que faltaram, e SHALL NOT fazer mais de uma: duas omissões seguidas do
mesmo tema indicam problema no tema ou no escopo do curso, e cada tentativa custa
uma chamada. A nova versão SHALL substituir a anterior apenas se não deixar mais
temas de fora que ela.

Faltando tema ainda depois dessa tentativa, o sistema SHALL entregar o plano
assim mesmo e SHALL avisar — evento `warning` ao cliente e `logger.warn` —
nomeando os temas que ficaram de fora. Entregar em silêncio é o que permitia um
tema aprovado sumir do plano, e com ele do plano de aula e do conteúdo, sem uma
linha em lugar nenhum.

#### Scenario: Prompt inclui lista de temas aprovados
- **WHEN** `planoEnsinoSkill` é chamado com temas selecionados
- **THEN** o prompt contém bloco "## Temas aprovados para o plano" com lista de `{ tema, nivel, sinonimos }` dos temas com `selecionado: true`
- **THEN** o prompt instrui o modelo a garantir que todo tema aprovado apareça em ao menos um módulo

#### Scenario: Todos os temas aprovados aparecem no plano
- **WHEN** o plano gerado nomeia todos os temas com `selecionado: true`
- **THEN** nenhuma chamada extra ao modelo é feita
- **THEN** o plano é gravado e entregue como está

#### Scenario: Tema aprovado fora do plano é recoberto na segunda tentativa
- **WHEN** o plano gerado não nomeia um tema com `selecionado: true`
- **THEN** o cliente recebe um `warning` nomeando o tema que faltou
- **THEN** uma nova chamada é feita com esse tema nomeado no prompt
- **THEN** cobrindo-o, o plano gravado e entregue é o da segunda tentativa

#### Scenario: Tema segue fora depois da segunda tentativa
- **WHEN** nem a segunda tentativa nomeia o tema aprovado
- **THEN** o plano é entregue e gravado assim mesmo
- **THEN** o cliente recebe um `warning` nomeando os temas que ficaram de fora e dizendo o que fazer
- **THEN** o log registra os mesmos temas
- **THEN** nenhuma terceira tentativa é feita

#### Scenario: Segunda tentativa pior que a primeira é descartada
- **WHEN** a segunda tentativa deixa de fora mais temas que a primeira
- **THEN** o plano gravado continua sendo o da primeira

#### Scenario: Sinônimo conta como cobertura
- **WHEN** o plano nomeia um tema por um dos seus `sinonimos`, e não pelo nome principal
- **THEN** o tema é considerado coberto
