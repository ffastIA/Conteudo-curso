## Purpose

Padronizar rotas consumidas via `EventSource` para entregar recusas de
pré-condição como um evento SSE de erro (sempre HTTP 200), em vez de um
status HTTP 4xx, preservando as mensagens já existentes.

## Requirements

### Requirement: Recusa de pré-condição em rota SSE é entregue como evento SSE
Toda rota consumida via `EventSource` que recuse a requisição por pré-condição não satisfeita SHALL responder com status 200, `Content-Type: text/event-stream`, um único evento `{"type":"error","message":"<motivo>"}` e o encerramento do stream. A rota SHALL NOT responder com status HTTP 4xx nesse caso. O evento MAY levar campos adicionais que o frontend use para distinguir o tipo de recusa (por exemplo `status`), desde que `type` e `message` continuem presentes.

#### Scenario: Qualidade sem conteúdo gerado
- **WHEN** `GET /api/qualidade` é chamado com sessão sem conteúdo da Etapa 5
- **THEN** a resposta tem status 200, `Content-Type` contém `text/event-stream` e o corpo contém um evento `data:` com `"type":"error"` e a mensagem "Conclua ao menos a Etapa 5 antes de gerar o relatório de qualidade."

#### Scenario: Revisão de qualidade sem conteúdo
- **WHEN** `GET /api/revisao-qualidade` é chamado com sessão sem conteúdo
- **THEN** a resposta é 200 + evento `error` com a mensagem "Conclua a Etapa 5 antes de gerar a revisão de qualidade."

#### Scenario: Extração da curadoria sem pesquisa
- **WHEN** `GET /api/curadoria/extrair` é chamado com sessão sem a pesquisa da Etapa 2
- **THEN** a resposta é 200 + evento `error` com a mensagem "Pesquisa não encontrada. Execute a Etapa 2 (Pesquisa Web) antes da curadoria."

#### Scenario: Consolidação sem tópicos extraídos
- **WHEN** `GET /api/curadoria/consolidar` é chamado antes da extração
- **THEN** a resposta é 200 + evento `error` com a mensagem "Tópicos extraídos não encontrados. Execute a extração antes de consolidar."

#### Scenario: Tema complementar sem catálogo em disco
- **WHEN** `GET /api/curadoria/pesquisa-complementar?tema=X` é chamado e o projeto da sessão não tem `catalogo_temas.json`
- **THEN** a resposta é 200 + evento `error` com a mensagem "Catálogo de temas não encontrado. Execute a consolidação antes de adicionar temas."
- **AND** a tela mostra essa mensagem, e não "Erro de conexão ao pesquisar tema."

#### Scenario: Plano de ensino sem curadoria
- **WHEN** `GET /api/plano-ensino` é chamado com projeto sem catálogo de temas
- **THEN** a resposta é 200 + evento `error` com a mensagem "Catálogo de temas não encontrado. Execute a Curadoria de Temas (Etapa 2.5) antes de gerar o plano de ensino."

### Requirement: Mensagens de pré-condição preservadas
As mensagens exibidas ao usuário nas recusas SHALL permanecer idênticas às previamente retornadas no campo `error` do JSON 400 correspondente.

#### Scenario: Comparação com o texto original
- **WHEN** qualquer uma das recusas de pré-condição convertidas para SSE é acionada (ex.: `/api/qualidade`, `/api/revisao-qualidade`, entre outras)
- **THEN** o campo `message` do evento SSE é byte a byte igual ao antigo campo `error` do JSON que a rota retornava antes de adotar o contrato SSE

### Requirement: Rotas não-SSE mantêm recusa HTTP convencional
Rotas consumidas via `fetch` (POST) SHALL continuar recusando pré-condições com status 4xx e corpo JSON `{error}`.

#### Scenario: POST com campo obrigatório ausente
- **WHEN** `POST /api/carregar-projeto` é chamado sem o campo `pasta`
- **THEN** a resposta é 400 com JSON contendo `error`

### Requirement: Conformidade com o contrato SSE é verificada por varredura do código
A suíte de testes SHALL verificar o contrato varrendo o `server.js`: para toda rota que em algum ponto chama `sseHeaders(res)`, SHALL falhar se houver `res.status(<4xx>).json(...)` antes dessa chamada. A verificação SHALL NOT depender de uma lista de rotas escrita à mão, porque foi exatamente assim que nove recusas em quatro rotas ficaram fora do contrato sem ninguém perceber — a rota nasce depois da spec, e a lista não acompanha.

#### Scenario: Rota nova recusa com 4xx antes de abrir o stream
- **WHEN** uma rota que chama `sseHeaders(res)` recusa uma pré-condição com `res.status(400).json(...)` antes dessa chamada
- **THEN** o teste de guarda falha, nomeando a rota e a linha

#### Scenario: Rota que recusa com `sseError`
- **WHEN** a recusa usa o helper `sseError(res, mensagem)`
- **THEN** o teste de guarda passa
