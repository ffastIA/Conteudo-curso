# plano-ensino-estruturado Specification

## Purpose

O plano de ensino passa a depender de um catálogo de temas curado (Etapa 2.5): a geração
só ocorre quando há temas selecionados, e esses temas são passados como lista estruturada
para `planoEnsinoSkill` garantir cobertura completa no plano.

## Requirements

### Requirement: Plano de ensino exige catálogo de temas confirmado
O sistema SHALL verificar a existência de `scr/catalogo_temas.json` antes de executar
`/api/plano-ensino`, recusando com erro orientativo quando ausente.

A recusa SHALL chegar como evento `error` em resposta 200, e SHALL NOT ser status
4xx: a rota é consumida por `EventSource`, que não lê corpo de resposta não-200,
então o usuário veria "Erro de conexão com o servidor" em vez da orientação (ver
`sse-error-contract`).

#### Scenario: Catálogo ausente bloqueia geração do plano
- **WHEN** o usuário aciona `/api/plano-ensino` sem `scr/catalogo_temas.json`
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Catálogo de temas não encontrado. Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino."
- **THEN** nenhum token é consumido

#### Scenario: Catálogo sem temas selecionados bloqueia geração
- **WHEN** `catalogo_temas.json` existe mas nenhum tema tem `selecionado: true`
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Nenhum tema selecionado no catálogo. Confirme ao menos um tema na Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino."

#### Scenario: Catálogo com temas selecionados permite geração
- **WHEN** `catalogo_temas.json` contém ao menos um tema com `selecionado: true`
- **THEN** `/api/plano-ensino` prossegue normalmente para `planoEnsinoSkill`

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

### Requirement: Carregamento de projeto restaura catálogo de temas
O sistema SHALL restaurar `sess.catalogoTemas` ao carregar um projeto que já passou pela curadoria.

#### Scenario: Projeto com curadoria concluída é carregado
- **WHEN** o usuário carrega um projeto que tem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` é populado com o conteúdo do arquivo
- **THEN** a seção de Curadoria de Temas no frontend exibe os temas já curados

#### Scenario: Projeto sem curadoria é carregado
- **WHEN** o usuário carrega um projeto sem `scr/catalogo_temas.json`
- **THEN** `sess.catalogoTemas` permanece `null`
- **THEN** a seção de Curadoria de Temas exibe estado inicial (botão "Extrair Tópicos")
