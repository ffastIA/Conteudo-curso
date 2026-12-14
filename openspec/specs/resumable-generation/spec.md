# resumable-generation Specification

## Purpose
TBD - created by archiving change geracao-retomavel. Update Purpose after archive.
## Requirements
### Requirement: Plano de aula retomável
`/api/plano-aula` SHALL gravar `plano_aulaNN.txt` à medida que cada aula termina, consolidar `plano_de_aula.txt` e `.docx` apenas quando todas as aulas estiverem prontas, aplicar `max_tokens` e timeout de inatividade, e retomar de onde parou em uma nova execução. Quando a consolidação não puder ser feita (aulas faltando), SHALL enviar `done` com `incompleto: true`.

#### Scenario: Queda no meio
- **WHEN** o servidor cai após 4 de 10 aulas e a etapa é reiniciada
- **THEN** apenas as aulas 5 a 10 são geradas e o consolidado final contém as 10

#### Scenario: Aula falha com erro definitivo durante o loop
- **WHEN** `gerarComContinuacao` lança erro definitivo (ex. `STALL_EXHAUSTED`) na aula 43 de 60
- **THEN** as aulas 44 a 60 continuam sendo geradas, `done` é enviado com `incompleto: true`, e o manifesto e os arquivos individuais ficam em disco para permitir retomada

#### Scenario: Retomada após incompleto
- **WHEN** `/api/plano-aula` é chamado novamente após receber `done` com `incompleto: true`
- **THEN** as aulas já geradas são reaproveitadas e apenas as ausentes são regeradas; ao final, se todas estiverem completas, o consolidado é gravado normalmente

### Requirement: Conteúdo sem recomeço
`/api/conteudo` SHALL pular aulas já `completa` usando `aulaJaCompleta`, SHALL oferecer
a opção explícita "refazer tudo" para regenerar todas, SHALL persistir `estadoAulas` em
`projeto.json` após cada aula individualmente completa (não apenas ao final de todas),
e SHALL restaurar `estadoAulas` do `projeto.json` ao iniciar uma nova requisição quando
`sess.estadoAulas` estiver vazio mas o projeto estiver configurado — permitindo retomada
correta após restart do servidor.

A assinatura de completude (`assinaturaAula`) SHALL incluir o dimensionamento aplicado à
aula: a meta de prosa por objetivo, a base de consolidação e a quantidade e o escopo dos
exemplos. Recalibrar a meta de palavras ou mudar a escolha de exemplos SHALL fazer as
aulas da execução anterior deixarem de contar como prontas, pelo mesmo motivo que já vale
para a pesquisa por módulo: elas foram geradas sob um dimensionamento que não existe mais.

O dimensionamento aplicado SHALL ser gravado em `estadoAulas` junto do estado da aula, e
quando uma aula existente for refeita por diferença de dimensionamento o sistema SHALL
dizê-lo na tela, nomeando o valor anterior e o atual. Refazer um curso é caro: a causa não
pode ficar implícita.

#### Scenario: Reexecução
- **WHEN** a Etapa 5 é executada com 6 de 10 aulas completas
- **THEN** só as 4 restantes são geradas

#### Scenario: Refazer tudo
- **WHEN** o usuário escolhe "refazer tudo"
- **THEN** todas as aulas são regeneradas

#### Scenario: Retomada após restart do servidor
- **WHEN** o servidor é reiniciado após 4 de 8 aulas terem sido geradas
- **AND** `sess.estadoAulas` está vazio em memória
- **AND** `projeto.json` contém `estadoAulas` com as 4 aulas já completas
- **THEN** `GET /api/conteudo` restaura `sess.estadoAulas` do `projeto.json` antes do loop
- **AND** `aulaJaCompleta` retorna `true` para as 4 aulas já completas
- **AND** apenas as aulas 5–8 são geradas

#### Scenario: estadoAulas persistido após cada aula completa
- **WHEN** a aula 3 de 8 é gerada com sucesso (`.txt` gravado em disco)
- **THEN** `saveProject(sess)` é chamado imediatamente, gravando `estadoAulas` atualizado em `projeto.json`
- **AND** um restart subsequente preserva o progresso das aulas 1–3

#### Scenario: Meta de palavras recalibrada
- **WHEN** a meta de prosa por objetivo muda entre duas execuções da Etapa 5
- **THEN** `aulaJaCompleta` retorna `false` para as aulas geradas sob a meta anterior
- **AND** elas são regeneradas sem precisar de "refazer tudo"

#### Scenario: Escolha de exemplos alterada
- **WHEN** a quantidade ou o escopo dos exemplos muda entre duas execuções
- **THEN** as aulas da execução anterior deixam de contar como prontas

#### Scenario: Dimensionamento inalterado não refaz nada
- **WHEN** a Etapa 5 roda duas vezes sem mudança de dimensionamento nem de definição
- **THEN** as aulas já prontas continuam sendo puladas

#### Scenario: A tela diz por que a aula está sendo refeita
- **WHEN** uma aula existente é refeita porque o dimensionamento mudou
- **THEN** o cliente recebe uma mensagem nomeando a meta anterior e a atual

#### Scenario: Aula gravada antes desta mudança
- **WHEN** `estadoAulas` traz uma aula sem o dimensionamento registrado
- **THEN** ela não conta como pronta e é regenerada

### Requirement: Abort signal propagado
O abort signal do cliente SHALL ser passado às chamadas de score, realinhamento, PPC, metodologia, ementa e estilos visuais.

#### Scenario: Cliente desconecta no PPC
- **WHEN** o cliente fecha a conexão durante a geração do PPC
- **THEN** a chamada à OpenAI é abortada
