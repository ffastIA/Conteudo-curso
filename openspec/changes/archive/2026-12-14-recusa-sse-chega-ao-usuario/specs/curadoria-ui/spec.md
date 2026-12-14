## MODIFIED Requirements

### Requirement: Botão para adicionar tema faltante
O frontend SHALL permitir ao usuário solicitar pesquisa complementar para um tema não coberto
pela pesquisa inicial. A recusa SHALL chegar como evento SSE `error` — a rota é consumida por
`EventSource`, que não lê corpo de resposta não-200 — e o evento da recusa por duplicata SHALL
levar `status: 409` para o frontend distingui-la das demais.

#### Scenario: Adição de tema complementar com sucesso
- **WHEN** o usuário clica em "Adicionar tema" e digita nome do tema
- **THEN** o frontend aciona SSE `/api/curadoria/pesquisa-complementar?tema=<nome>`
- **THEN** exibe progresso de busca web em tempo real
- **THEN** ao concluir, o novo tema aparece na tabela com badge "Complementar"

#### Scenario: Tentativa de adicionar tema duplicado
- **WHEN** o usuário digita nome de tema já existente no catálogo
- **THEN** a rota responde 200 com um evento `error` com `status: 409` e a mensagem citando o tema existente
- **THEN** o frontend exibe "⚠️ Tema já existe no catálogo."
- **THEN** nenhum item novo é adicionado à tabela

#### Scenario: Tema pedido sem catálogo no projeto da sessão
- **WHEN** o usuário pede um tema complementar e o projeto carregado não tem catálogo em disco
- **THEN** a tela exibe a mensagem que explica o que falta ("Catálogo de temas não encontrado. Execute a consolidação antes de adicionar temas.")
- **THEN** o botão de adicionar volta a ficar habilitado

## ADDED Requirements

### Requirement: O catálogo exibido é o do projeto carregado na sessão
Ao carregar um projeto, o frontend SHALL exibir o catálogo de temas desse projeto e SHALL apagar o que estiver na tela quando o projeto carregado não tiver catálogo. A limpeza SHALL alcançar a tabela, o cartão que a contém, o estado em memória da seleção e a marca de Etapa 2.5 concluída. Sem isso o catálogo do projeto anterior permanece visível e selecionável sobre uma sessão que já é de outro projeto: foi assim que, em 10/12/2026, um pedido de tema complementar saiu contra um catálogo inexistente.

#### Scenario: Projeto carregado não tem catálogo
- **WHEN** um projeto sem `catalogo_temas.json` é carregado enquanto a tela exibe o catálogo de um projeto anterior
- **THEN** a tabela de temas fica vazia, o cartão do catálogo some e a Etapa 2.5 deixa de constar como concluída
- **AND** a seleção em memória do catálogo anterior é descartada

#### Scenario: Projeto carregado tem catálogo
- **WHEN** um projeto com catálogo é carregado
- **THEN** a tabela é renderizada com os temas desse projeto e a Etapa 2.5 consta como concluída
