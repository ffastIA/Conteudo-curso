# retomar-geracao-ui Specification

## Purpose

Exibir um botão "↻ Retomar geração" na Etapa 5 quando há aulas já persistidas em disco
mas a geração foi interrompida (por queda de conexão ou restart do servidor), permitindo
ao usuário retomar explicitamente sem risco de regenerar aulas já completas e sem precisar
entender o estado interno do sistema.

## Requirements

### Requirement: Banner de retomada de geração
A UI SHALL exibir um banner com botão "↻ Retomar geração" na Etapa 5 quando `estadoAulas`
contém pelo menos uma aula com estado `completa` ou `curta`, a geração não está ativa no
momento e o banner de conclusão (`bannerDone`) não está ativo. O botão SHALL chamar
`executarConteudo({})` ao ser clicado (sem `refazer`), de forma que o servidor pule as
aulas já completas e gere apenas as pendentes.

#### Scenario: Banner exibido após restart com aulas parcialmente geradas
- **WHEN** o servidor é reiniciado e o usuário recarrega a Etapa 5
- **AND** `estadoAulas` restaurado contém 3 aulas completas de um total de 8
- **AND** a geração não está em andamento
- **THEN** o banner "↻ Retomar geração" é exibido acima dos botões da Etapa 5

#### Scenario: Clicar em retomar inicia geração das aulas pendentes
- **WHEN** o usuário clica no botão "↻ Retomar geração"
- **THEN** `executarConteudo({})` é chamado sem `refazer`
- **AND** o servidor restaura `estadoAulas` do `projeto.json` e pula as aulas já completas
- **AND** apenas as aulas pendentes são geradas

#### Scenario: Banner oculto quando bannerDone está ativo
- **WHEN** a geração foi concluída com sucesso em sessão anterior e `bannerDone` está ativo
- **THEN** o banner "↻ Retomar geração" não é exibido

#### Scenario: Banner oculto durante geração ativa
- **WHEN** a geração está em andamento (botão "Gerar" desabilitado)
- **THEN** o banner "↻ Retomar geração" não é exibido
