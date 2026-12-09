# structured-logging Specification

## Purpose
TBD - created by archiving change custo-e-logs. Update Purpose after archive.
## Requirements
### Requirement: Logger estruturado em JSON
O sistema SHALL fornecer um logger próprio, sem dependência externa, que escreve uma linha JSON por evento com `nivel`, `etapa`, `aula`, `reqId` e `mensagem`, respeitando `LOG_LEVEL`, e SHALL substituir o uso de `console.log` solto nas rotas.

#### Scenario: Evento de geração
- **WHEN** uma aula termina de ser gerada
- **THEN** uma linha JSON com `nivel`, `etapa`, `aula` e `reqId` é escrita

#### Scenario: Nível de log
- **WHEN** `LOG_LEVEL=error`
- **THEN** eventos `info` e `warn` não são escritos

### Requirement: Id de requisição
Cada requisição SHALL receber um id único, usado no logger, nos eventos SSE e como `traceId` da observabilidade.

#### Scenario: Id propagado
- **WHEN** uma requisição SSE inicia
- **THEN** o mesmo `reqId` aparece nos logs e nos eventos enviados ao cliente

### Requirement: Segredos fora dos logs
O logger SHALL NOT escrever chaves de API, cookies nem conteúdo de `.env`.

#### Scenario: Erro com cabeçalho de autorização
- **WHEN** um erro contém o cabeçalho `Authorization`
- **THEN** o valor é omitido ou mascarado no log

### Requirement: Falha fora de rota não derruba o servidor
O sistema SHALL registrar a exceção não tratada e a rejeição de promessa que
nascem fora de uma rota — callback de timer, handler de stream — e SHALL manter
o processo de pé: as sessões vivem só em memória, e encerrar apaga a geração em curso de
todos os projetos abertos. O rastro SHALL ir ao console e a um arquivo local
(`ARQUIVO_FALHAS`, por padrão `falhas.log` na raiz), com a mesma máscara de
segredos dos demais logs, porque a rolagem do terminal se perde. Falha ao abrir a
porta é a exceção: SHALL encerrar o processo, já que um servidor que não atende
ninguém é pior de pé do que caído.

O sistema SHALL ainda registrar nesse mesmo arquivo uma linha de subida a cada
início de processo, com data/hora e PID, de modo que um reinício seja visível
sem inspecionar os processos do sistema operacional. O sistema SHALL NOT
prometer rastro da morte causada por sinal ou por supervisor (`node --watch`,
encerramento da janela, OOM): foi medido que o processo filho é encerrado sem
sinal e sem evento `exit`, portanto sem instante em que possa escrever. Duas
linhas de subida consecutivas, sem exceção registrada entre elas, SHALL ser
lidas como morte vinda de fora.

#### Scenario: Exceção em callback de timer
- **WHEN** uma exceção não tratada ocorre fora de uma rota
- **THEN** o rastro completo é escrito no console e no arquivo de falhas
- **AND** o processo continua atendendo as sessões abertas

#### Scenario: Porta ocupada
- **WHEN** a porta já está em uso na subida do servidor
- **THEN** a mensagem diz qual porta e o processo encerra com código 1

#### Scenario: Arquivo de falhas não pode ser escrito
- **WHEN** a gravação do arquivo falha (disco cheio, sem permissão)
- **THEN** o erro não se propaga e o rastro continua indo ao console

#### Scenario: Subida do servidor deixa marca
- **WHEN** o processo do servidor inicia
- **THEN** uma linha com data/hora e PID é acrescentada ao arquivo de falhas
- **AND** a linha é distinguível de um rastro de exceção na leitura

#### Scenario: Reinício por supervisor é reconhecível
- **WHEN** o arquivo termina em duas linhas de subida sem nenhuma exceção entre elas
- **THEN** a leitura conclui que o processo anterior foi encerrado de fora, e não que a rede de segurança falhou

#### Scenario: Subida não quebra quando o arquivo não pode ser escrito
- **WHEN** o arquivo de falhas não pode ser gravado no momento da subida
- **THEN** o servidor sobe normalmente e o erro não se propaga

