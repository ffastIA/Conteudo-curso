# Spec Delta

## ADDED Requirements

### Requirement: Aviso de etapa chega ao usuário como linha âmbar no log
O sistema SHALL renderizar todo evento SSE `{ type: 'warning', text }` como uma
linha de aviso âmbar no log da etapa em curso, prefixada por `⚠`, sem interromper
o stream nem esconder o conteúdo já exibido.

Esta regra vivia dentro do requisito "Limite de tokens na geração via web search",
que sai nesta change por descrever parâmetros que não existem mais. Era o **único**
lugar em todas as capabilities a descrever o destino de um evento `warning`, e há
vinte emissores no servidor — meta de palavras desalinhada, dimensionamento mudado,
tema aprovado fora do plano de ensino, melhorias não aplicadas por truncamento.
Removê-la junto deixaria código vivo sem spec nenhuma.

O texto SHALL ser descrito como ele é: uma linha dentro do painel de log, não um
banner abaixo dele. A redação antiga dizia "banner de aviso âmbar visível abaixo
do painel de progresso", e nunca foi assim.

#### Scenario: Aviso durante uma etapa em curso
- **WHEN** o servidor emite `{ type: 'warning', text: '...' }` durante qualquer etapa
- **THEN** o log da etapa ganha uma linha âmbar com `⚠` e o texto do aviso
- **THEN** o stream continua e o conteúdo já exibido permanece visível

#### Scenario: Vários avisos na mesma etapa
- **WHEN** mais de um `warning` chega na mesma etapa
- **THEN** cada um vira uma linha própria, na ordem em que chegaram

## MODIFIED Requirements

### Requirement: Seção de scores no relatório de melhorias
O relatório `melhorias_aplicadas_<timestamp>.docx` SHALL incluir uma seção `## Scores do Ciclo` listando, para cada aula avaliada pelo gate, o score antes, o score depois e se o candidato foi aceito ou rejeitado. Para uma aula aceita sem julgamento pareado, a linha correspondente SHALL indicar
explicitamente **"aceita (modo estruturado — gate de score desativado)"** no lugar
dos valores numéricos, distinguindo-a de uma aceitação normal por score e de uma
aula não avaliada por falha técnica.

A redação anterior, "aceita (forçada por [user])", descrevia um mundo que não é
mais o atual: hoje o gate de score está desativado em modo estruturado, então toda
aula desse modo é aceita sem julgamento pareado — não só a que traz o marcador. O
marcador `[user]` SHALL continuar sendo reconhecido no parser e removido do texto
da melhoria, mas SHALL NOT ser descrito como a causa da aceitação, porque hoje não
é ele que a determina.

#### Scenario: Ciclo com aulas aceitas e rejeitadas
- **WHEN** o ciclo processa 3 aulas, 2 aceitas e 1 rejeitada pelo gate
- **THEN** a seção `## Scores do Ciclo` lista as 3 aulas com seus scores antes/depois e o resultado (aceita/rejeitada) de cada uma

#### Scenario: Aula aceita sem julgamento pareado é distinguida no relatório
- **WHEN** o ciclo processa em modo estruturado uma aula cujo candidato foi persistido sem julgamento pareado
- **THEN** a linha dessa aula na seção `## Scores do Ciclo` mostra "aceita (modo estruturado — gate de score desativado)" em vez de valores de score
- **THEN** essa aula não entra no cálculo de `ganhoMedio` do histórico de scores (mesma regra já aplicada a aulas não avaliadas por falha técnica)

#### Scenario: O marcador [user] segue reconhecido
- **WHEN** uma melhoria do documento anotado traz o marcador `[user]`
- **THEN** o parser o reconhece e o remove do texto da melhoria antes de montar o prompt
- **THEN** o marcador não é apresentado como a causa da aceitação da aula

## REMOVED Requirements

### Requirement: Resiliência a rate limit durante aplicação de melhorias

### Requirement: Limite de tokens na geração via web search
