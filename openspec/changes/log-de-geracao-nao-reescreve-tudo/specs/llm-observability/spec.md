## ADDED Requirements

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

## MODIFIED Requirements

### Requirement: Amostragem e visibilidade na interface
A amostragem SHALL ser configurável por `LANGFUSE_SAMPLE_RATE`, capturando sempre 100% das falhas e das aulas incompletas. Ao final de cada etapa a UI SHALL mostrar o custo real e, quando habilitado, o link do trace, e o log de geração SHALL guardar o `traceId`. O nome do arquivo não é parte do requisito: o que importa é que o `traceId` fique registrado em disco.

#### Scenario: Falha amostrada
- **WHEN** uma chamada falha com taxa de amostragem 0
- **THEN** a falha ainda é enviada ao Langfuse

#### Scenario: Fim de etapa
- **WHEN** uma etapa termina
- **THEN** o evento `done` inclui custo e, se habilitado, a URL do trace
