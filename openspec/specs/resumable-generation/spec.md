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

### Requirement: Retomada de polling Gamma e HeyGen
O sistema SHALL gravar `generationId` (Gamma) e `videoId` (HeyGen) em `projeto.json` ao criar a geração, e SHALL retomar o polling com esses ids após queda.

#### Scenario: Retomada após queda
- **WHEN** o servidor reinicia com `videoId` gravado e sem arquivo baixado
- **THEN** o polling continua no mesmo `videoId`, sem criar nova geração

### Requirement: Downloads robustos
Os downloads de `exportUrl` (Gamma) e `videoUrl` (HeyGen) SHALL usar timeout, limite de tamanho e gravação em disco por stream, sem carregar o arquivo inteiro na memória, usando apenas APIs nativas do Node.

#### Scenario: Download lento
- **WHEN** o download excede o timeout
- **THEN** a operação é abortada, o arquivo temporário é removido e um erro SSE é enviado

#### Scenario: Arquivo acima do limite
- **WHEN** o tamanho excede `MAX_DOWNLOAD_BYTES`
- **THEN** o download é interrompido com erro claro

### Requirement: Abort signal propagado
O abort signal do cliente SHALL ser passado às chamadas de score, realinhamento, PPC, metodologia, ementa e estilos visuais.

#### Scenario: Cliente desconecta no PPC
- **WHEN** o cliente fecha a conexão durante a geração do PPC
- **THEN** a chamada à OpenAI é abortada

