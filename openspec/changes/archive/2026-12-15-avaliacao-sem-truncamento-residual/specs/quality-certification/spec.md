# Spec Delta

## MODIFIED Requirements

### Requirement: Agente de Qualidade disponível após conclusão do pipeline
O sistema SHALL disponibilizar o Agente de Qualidade Pedagógica após a conclusão da Etapa 5 (ou Etapa 6, se executada), como etapa final do fluxo, via endpoint `GET /api/qualidade` com resposta em SSE.

O conteúdo de cada aula SHALL chegar **inteiro** ao prompt da `qualidadeSkill`,
sem corte por caracteres. O controle de tamanho é a análise por módulo com
síntese final descrita em `full-content-evaluation` — avaliar os primeiros 1.500
caracteres de uma aula de milhares de palavras é avaliar o começo e deduzir o
resto.

A recusa por pipeline incompleto SHALL chegar como evento `error` em resposta
200, e não como status 4xx: a rota é consumida por `EventSource`, que não lê
corpo de resposta não-200 (ver `sse-error-contract`).

#### Scenario: Acionamento do Agente de Qualidade
- **WHEN** o usuário clica em "Gerar Relatório de Qualidade" após concluir o pipeline
- **THEN** o sistema inicia stream SSE com eventos `progress`, `token`, `done` e `error`, seguindo o padrão existente do sistema

#### Scenario: Pipeline incompleto
- **WHEN** o usuário tenta acionar o Agente de Qualidade sem ter concluído ao menos a Etapa 5
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Conclua ao menos a Etapa 5 antes de gerar o relatório de qualidade."

#### Scenario: Nenhuma função de corte por caracteres sobrevive no código
- **WHEN** a suíte varre `server.js` e `skills.js` atrás de corte por caracteres
- **THEN** nenhuma função de truncamento de aula existe em qualquer um dos dois

## REMOVED Requirements

### Requirement: Controle de tokens na análise de cursos extensos
