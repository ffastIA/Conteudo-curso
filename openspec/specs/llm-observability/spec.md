# llm-observability Specification

## Purpose
TBD - created by archiving change observabilidade-langfuse. Update Purpose after archive.
## Requirements
### Requirement: Integração opcional e sem dependência nova
O sistema SHALL integrar com o Langfuse por módulo próprio usando `fetch` nativo, SHALL ficar desligado quando `LANGFUSE_ENABLED` não for verdadeiro ou as chaves não existirem, e SHALL ler as chaves apenas de variáveis de ambiente.

#### Scenario: Sem chaves
- **WHEN** `LANGFUSE_PUBLIC_KEY` ou `LANGFUSE_SECRET_KEY` não estão definidas
- **THEN** nenhuma requisição ao Langfuse é feita e a geração funciona normalmente

### Requirement: Transporte OTLP para o Langfuse autohospedado
O envio SHALL usar OTLP/HTTP JSON em `POST {LANGFUSE_HOST}/api/public/otel/v1/traces` com `Authorization: Basic` (chave pública:secreta) e `x-langfuse-ingestion-version: 4`, mapeando generations e spans para os atributos `langfuse.*`, e SHALL enviar notas de qualidade por `POST /api/public/scores`.

#### Scenario: Envio de uma generation
- **WHEN** uma generation é enviada
- **THEN** a requisição vai ao endpoint OTLP com os cabeçalhos exigidos e o span contém modelo, `usage_details` e `cost_details`

### Requirement: Falha do Langfuse não afeta a geração
O envio SHALL usar fila assíncrona em lote com timeout curto e flush no encerramento; erros do Langfuse SHALL gerar apenas aviso no log local e SHALL NOT interromper nem atrasar uma geração.

#### Scenario: Langfuse fora do ar
- **WHEN** o host do Langfuse não responde
- **THEN** a geração termina sem erro e sem atraso perceptível, e um aviso é registrado no log

#### Scenario: Encerramento do servidor
- **WHEN** o processo recebe sinal de encerramento com eventos na fila
- **THEN** a fila é esvaziada com timeout curto antes de sair

### Requirement: Modelo de rastreamento
O sistema SHALL criar um trace por operação do usuário com `sessionId` igual à sessão do projeto e `traceId` igual ao id da requisição, spans por etapa/módulo/aula/seção, e uma `generation` por chamada à OpenAI contendo modelo, parâmetros, usage, `finish_reason`, latência, tentativas e custo. Chamadas externas não-LLM SHALL virar spans com status e duração.

#### Scenario: Chamada OpenAI registrada
- **WHEN** qualquer chamada à OpenAI é concluída
- **THEN** uma `generation` com tokens, custo e `finish_reason` é enfileirada

### Requirement: Ponto único de instrumentação
Todas as chamadas à OpenAI, incluindo pesquisa web e continuações, SHALL passar pelo wrapper de instrumentação, e um teste estático SHALL falhar quando houver chamada fora dele.

#### Scenario: Chamada fora do wrapper
- **WHEN** o código contém `openai.chat.completions.create` ou `openai.responses.create` fora do wrapper
- **THEN** o teste estático falha

### Requirement: Privacidade e captura
O modo `LANGFUSE_CAPTURE=metadados` (padrão) SHALL enviar apenas tamanhos, tokens, custo e ids, sem texto de prompts ou respostas. Em qualquer modo, e-mails e tokens SHALL ser mascarados e chaves, cookies, caminhos de pastas do usuário e conteúdo de `.env` SHALL NOT ser enviados.

#### Scenario: Modo metadados
- **WHEN** uma generation é enfileirada em modo `metadados`
- **THEN** o payload não contém o texto do prompt nem da resposta

#### Scenario: Segredos no texto
- **WHEN** o texto capturado contém e-mail ou token
- **THEN** o payload contém o valor mascarado

### Requirement: Custo e scores
O app SHALL calcular o custo com tabela de preços configurável, coincidente com o calculado a partir do `usage`, e SHALL enviar como scores do trace as notas por critério, componente determinístico, fundamentação em fontes, completude por seção e marcador de aula incompleta quando disponíveis.

#### Scenario: Custo coerente
- **WHEN** o custo é calculado a partir do `usage` de uma resposta
- **THEN** o valor do app coincide com o enviado à generation

### Requirement: Amostragem e visibilidade na interface
A amostragem SHALL ser configurável por `LANGFUSE_SAMPLE_RATE`, capturando sempre 100% das falhas e das aulas incompletas. Ao final de cada etapa a UI SHALL mostrar o custo real e, quando habilitado, o link do trace, e o log de geração SHALL guardar o `traceId`. O nome do arquivo não é parte do requisito: o que importa é que o `traceId` fique registrado em disco.

#### Scenario: Falha amostrada
- **WHEN** uma chamada falha com taxa de amostragem 0
- **THEN** a falha ainda é enviada ao Langfuse

#### Scenario: Fim de etapa
- **WHEN** uma etapa termina
- **THEN** o evento `done` inclui custo e, se habilitado, a URL do trace

### Requirement: O custo de registrar uma chamada não depende do histórico
Gravar uma entrada no log de geração SHALL custar o tamanho da entrada, não o tamanho do log acumulado. O formato SHALL admitir acréscimo (uma entrada por linha), e a gravação SHALL usar append.

Um array JSON não admite acréscimo: para somar uma linha é preciso reescrever o todo. Com teto de entradas isso não desaparece, apenas satura — passado o teto, toda chamada paga o custo cheio, para sempre. Medido em 09/12/2026: 1968 entradas, 665 KB, 16 ms para ler e parsear mais 7 ms para serializar, por chamada ao modelo, numa pasta que costuma ser sincronizada.

O teto de entradas SHALL continuar valendo, mas a poda SHALL ser ocasional, disparada pelo tamanho do arquivo, e NÃO a cada gravação: podar é reler e reescrever, que é justamente o que se quer evitar.

A gravação SHALL continuar sem nunca interromper a geração.

#### Scenario: Acrescentar não relê o histórico
- **WHEN** uma entrada é gravada num log que já tem milhares de entradas
- **THEN** o arquivo anterior não é lido nem reserializado
- **AND** o tempo de gravação é equivalente ao de um log vazio

#### Scenario: Poda não é cobrada por chamada
- **WHEN** o log está abaixo do tamanho que dispara a poda
- **THEN** nenhuma gravação relê o arquivo para podá-lo

#### Scenario: Poda preserva o teto
- **WHEN** o log ultrapassa o tamanho que dispara a poda
- **THEN** as entradas mais antigas são descartadas até o teto
- **AND** as mais recentes são preservadas

#### Scenario: Falha ao gravar não derruba a geração
- **WHEN** a gravação do log falha
- **THEN** a etapa em curso segue normalmente

### Requirement: O histórico já em disco continua legível
A leitura do log de geração SHALL aceitar tanto o formato de acréscimo quanto o array JSON anterior, porque há histórico em disco nos projetos dos usuários e uma linha de base versionada no formato antigo.

Nenhuma conversão SHALL ser feita por conta própria em arquivo de curso: converter ao subir mexeria sem pedir no que o usuário tem em disco, e uma conversão interrompida no meio deixaria o histórico truncado.

Uma linha ilegível SHALL ser ignorada sem derrubar a leitura das demais: num arquivo de acréscimo, uma escrita interrompida corrompe a última linha, não o arquivo.

#### Scenario: Formato novo
- **WHEN** existe log no formato de acréscimo
- **THEN** ele é lido e as entradas voltam na ordem em que foram gravadas

#### Scenario: Formato antigo preservado
- **WHEN** existe apenas o log no formato de array JSON
- **THEN** ele é lido sem conversão e sem ser reescrito

#### Scenario: Linha corrompida
- **WHEN** a última linha do log está incompleta
- **THEN** as demais entradas são lidas normalmente
