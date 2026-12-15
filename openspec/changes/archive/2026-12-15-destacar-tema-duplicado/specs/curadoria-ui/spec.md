# Spec Delta

## MODIFIED Requirements

### Requirement: Botão para adicionar tema faltante
O frontend SHALL permitir ao usuário solicitar pesquisa complementar para um tema não coberto
pela pesquisa inicial. A recusa SHALL chegar como evento SSE `error` — a rota é consumida por
`EventSource`, que não lê corpo de resposta não-200 — e o evento da recusa por duplicata SHALL
levar `status: 409` para o frontend distingui-la das demais.

Na recusa por duplicata o frontend SHALL, além da mensagem, **localizar a linha
do tema existente pelo `id` que o evento traz, rolar até ela e realçá-la** por
alguns segundos. Dizer "já existe" numa tabela de dezenas de linhas deixa com o
usuário a tarefa de achar o que ele acabou de pedir; o `id` para achá-la já vem
no evento. Não havendo linha com esse `id` na tabela, a mensagem SHALL aparecer
assim mesmo, sem erro.

#### Scenario: Adição de tema complementar com sucesso
- **WHEN** o usuário clica em "Adicionar tema" e digita nome do tema
- **THEN** o frontend aciona SSE `/api/curadoria/pesquisa-complementar?tema=<nome>`
- **THEN** exibe progresso de busca web em tempo real
- **THEN** ao concluir, o novo tema aparece na tabela com badge "Complementar"

#### Scenario: Tentativa de adicionar tema duplicado
- **WHEN** o usuário digita nome de tema já existente no catálogo
- **THEN** a rota responde 200 com um evento `error` com `status: 409` e a mensagem citando o tema existente
- **THEN** o frontend exibe "⚠️ Tema já existe no catálogo."
- **THEN** a tela rola até a linha desse tema e a realça por alguns segundos
- **THEN** nenhum item novo é adicionado à tabela

#### Scenario: Tema duplicado cuja linha não está na tabela
- **WHEN** o evento de duplicata traz um `id` que não corresponde a nenhuma linha renderizada
- **THEN** a mensagem é exibida normalmente e nada é realçado, sem erro de script

#### Scenario: Tema pedido sem catálogo no projeto da sessão
- **WHEN** o usuário pede um tema complementar e o projeto carregado não tem catálogo em disco
- **THEN** a tela exibe a mensagem que explica o que falta ("Catálogo de temas não encontrado. Execute a consolidação antes de adicionar temas.")
- **THEN** o botão de adicionar volta a ficar habilitado
