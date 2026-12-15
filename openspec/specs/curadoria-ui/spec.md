# curadoria-ui Specification

## Purpose

Tela de curadoria humana de temas (Etapa 2.5): permite ao usuário revisar, selecionar, ajustar
e confirmar os temas educacionais extraídos pela pesquisa web antes de gerar o plano de ensino.

## Requirements

### Requirement: Tela de curadoria humana de temas
O frontend SHALL exibir seção de Curadoria de Temas entre as Etapas 2 e 3, com tabela interativa
de temas, controles de seleção e filtros. A coluna de origem SHALL distinguir os três valores do
catálogo — `pesquisa`, `objetivo` e `complementar` — porque a procedência mais forte que um tema
pode ter, a de ter sido declarado nos objetivos do curso, é informação de decisão para o usuário.

O estado inicial de cada checkbox SHALL seguir o campo `selecionado` do catálogo,
e SHALL NOT seguir `sugerido`. São coisas diferentes: `sugerido` é a recomendação
do modelo, `selecionado` é a decisão do servidor depois de aplicar o filtro de
níveis e a exceção dos temas dos objetivos. Marcar por `sugerido` reintroduziria
na tela o tema que o filtro de nível tinha deixado de fora. Pelo mesmo motivo o
filtro "Sugeridos" SHALL separar as linhas por `selecionado`.

Os alertas ao desmarcar um tema SHALL ser informativos: a desseleção já
aconteceu, e o usuário a desfaz remarcando o checkbox.

#### Scenario: Tela exibida após consolidação concluída
- **WHEN** `/api/curadoria/consolidar` emite `done`
- **THEN** a seção de Curadoria de Temas é exibida com tabela contendo todos os temas do catálogo
- **THEN** cada linha exibe: nome do tema, nível (Básico/Intermediário/Avançado), frequência, fonte(s), origem, checkbox de seleção
- **THEN** temas com `selecionado: true` têm checkbox marcado
- **THEN** temas com `selecionado: false` têm checkbox desmarcado, mesmo que tenham `sugerido: true`

#### Scenario: Filtros de visualização
- **WHEN** o usuário clica em "Todos / Sugeridos / Descartados"
- **THEN** a tabela exibe apenas os temas correspondentes ao filtro ativo
- **THEN** "Sugeridos" mostra as linhas com checkbox marcado e "Descartados" as demais

#### Scenario: Alerta ao desmarcar tema de alta frequência
- **WHEN** o usuário desmarca um tema cuja frequência exibida é de 50% ou mais
- **THEN** o sistema exibe alerta inline dizendo que percentual das consultas da pesquisa aquele tema cobre
- **THEN** o alerta some quando nenhum tema de alta frequência está desmarcado

#### Scenario: Nível do tema editável
- **WHEN** o usuário altera o nível de um tema (dropdown Básico/Intermediário/Avançado)
- **THEN** o novo nível é salvo localmente (refletido na confirmação posterior)

#### Scenario: Selo de origem por procedência
- **WHEN** a tabela é renderizada
- **THEN** tema com `origem: "objetivo"` exibe selo próprio, distinto do de pesquisa
- **THEN** tema com `origem: "complementar"` exibe o selo de pesquisa complementar
- **THEN** tema com `origem: "pesquisa"` exibe o selo de pesquisa

#### Scenario: Alerta ao desmarcar tema dos objetivos
- **WHEN** o usuário desmarca um tema com `origem: "objetivo"`
- **THEN** o sistema exibe alerta inline dizendo que o tema foi declarado nos objetivos do curso
- **THEN** esse alerta tem precedência sobre o de alta frequência

### Requirement: Confirmação das decisões de curadoria
O sistema SHALL persistir as decisões humanas de curadoria em `catalogo_temas.json` e registrar
em `curadoria_log.json` ao confirmar. O arquivo SHALL ser próprio da curadoria: o
`revisao_log.json` pertence à revisão de qualidade (Etapa 5★), guarda um objeto e é
sobrescrito por ela.

O botão de confirmar SHALL ficar desabilitado apenas enquanto a requisição de
confirmação está em curso e SHALL voltar a ficar habilitado no encerramento dela,
qualquer que seja o desfecho. Além disso, qualquer alteração da seleção de temas —
marcar, desmarcar ou trocar o nível de um tema — SHALL habilitar o botão de
confirmar e SHALL limpar a mensagem de erro pendente da curadoria. O sistema SHALL
aceitar quantas confirmações o usuário fizer sem exigir nova consolidação nem
recarga do projeto: a seleção é revisável enquanto o catálogo está na tela.

#### Scenario: Confirmação bem-sucedida
- **WHEN** o usuário clica em "Confirmar Temas" após fazer suas seleções
- **THEN** o frontend envia `POST /api/curadoria/confirmar` com `{ temas: [{ id, selecionado, nivel, motivo_exclusao? }] }`
- **THEN** o backend atualiza `scr/catalogo_temas.json` com os valores recebidos
- **THEN** o backend acrescenta entrada em `scr/curadoria_log.json` com timestamp e resumo das decisões
- **THEN** o frontend exibe confirmação de sucesso e habilita o botão de Etapa 3

#### Scenario: Confirmação sem nenhum tema selecionado bloqueada
- **WHEN** o usuário tenta confirmar com todos os temas desmarcados
- **THEN** o sistema exibe erro: "Selecione ao menos um tema para continuar."
- **THEN** o `POST /api/curadoria/confirmar` não é enviado

#### Scenario: Confirmação com motivo de exclusão
- **WHEN** o usuário desmarca um tema e preenche campo de motivo opcional
- **THEN** o `motivo_exclusao` é incluído no payload de confirmação
- **THEN** o campo `motivo_exclusao` é gravado no `catalogo_temas.json` para o tema descartado

#### Scenario: Botão volta a ficar habilitado depois de confirmar
- **WHEN** a confirmação termina com sucesso e o usuário retorna à Etapa 2.5
- **THEN** o botão de confirmar está habilitado
- **AND** nenhuma nova consolidação é necessária para poder confirmar de novo

#### Scenario: Marcar um tema a mais reabilita o botão
- **WHEN** o usuário marca o checkbox de um tema antes descartado
- **THEN** o botão de confirmar fica habilitado
- **AND** o `POST` seguinte envia a seleção com esse tema marcado

#### Scenario: Desmarcar um tema reabilita o botão
- **WHEN** o usuário desmarca o checkbox de um tema antes selecionado
- **THEN** o botão de confirmar fica habilitado

#### Scenario: Trocar o nível de um tema reabilita o botão
- **WHEN** o usuário troca o nível de um tema no dropdown, sem mexer em nenhum checkbox
- **THEN** o botão de confirmar fica habilitado, porque o nível entra no payload e governa a profundidade do conteúdo

#### Scenario: Alteração da seleção limpa o erro pendente
- **WHEN** a mensagem "Selecione ao menos um tema antes de confirmar" está visível
- **AND** o usuário marca um tema
- **THEN** a mensagem deixa de ser exibida

#### Scenario: Falha na confirmação não deixa o botão travado
- **WHEN** o `POST /api/curadoria/confirmar` responde erro
- **THEN** a mensagem de erro é exibida
- **AND** o botão de confirmar volta a ficar habilitado para uma nova tentativa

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

### Requirement: Reconfirmação avisa que o plano de ensino envelheceu
O sistema SHALL avisar que o plano de ensino precisa ser regerado quando o usuário
confirmar uma seleção de temas diferente da última confirmada na mesma sessão. O
aviso SHALL aparecer na Etapa 3, onde a confirmação deixa o usuário e onde está o
botão que regera o plano — um aviso na Etapa 2.5 sairia de vista com a navegação. A comparação SHALL ser pelo conjunto de temas
selecionados, não pela quantidade: trocar um tema por outro mantém o total e
muda o curso. O aviso SHALL informar sem bloquear a navegação — o usuário decide
quando regerar. Na primeira confirmação de uma sessão, sem seleção anterior
conhecida, o sistema SHALL NOT exibir o aviso, porque não há plano de ensino
anterior a invalidar.

#### Scenario: Seleção diferente da última confirmada
- **WHEN** o usuário confirma uma seleção que inclui um tema ausente da confirmação anterior
- **THEN** a Etapa 3 exibe aviso de que o plano de ensino precisa ser regerado antes de voltar à Etapa 4
- **AND** a navegação para a Etapa 3 acontece normalmente, com o aviso visível ao chegar

#### Scenario: Troca de um tema por outro, mesmo total
- **WHEN** o usuário desmarca um tema e marca outro, mantendo a mesma quantidade de temas selecionados
- **THEN** o aviso é exibido, porque o conjunto confirmado mudou

#### Scenario: Reconfirmação sem mudança de seleção
- **WHEN** o usuário confirma a mesma seleção já confirmada
- **THEN** nenhum aviso de plano de ensino desatualizado é exibido

#### Scenario: Primeira confirmação da sessão
- **WHEN** o usuário confirma a curadoria pela primeira vez na sessão
- **THEN** nenhum aviso é exibido

#### Scenario: Projeto restaurado parte da seleção em disco
- **WHEN** um projeto é restaurado e o catálogo é renderizado a partir do disco
- **THEN** a seleção carregada é tratada como a última confirmada
- **AND** confirmar sem alterar nada não dispara o aviso

### Requirement: O catálogo exibido é o do projeto carregado na sessão
Ao carregar um projeto, o frontend SHALL exibir o catálogo de temas desse projeto e SHALL apagar o que estiver na tela quando o projeto carregado não tiver catálogo. A limpeza SHALL alcançar a tabela, o cartão que a contém, o estado em memória da seleção e a marca de Etapa 2.5 concluída. Sem isso o catálogo do projeto anterior permanece visível e selecionável sobre uma sessão que já é de outro projeto: foi assim que, em 10/12/2026, um pedido de tema complementar saiu contra um catálogo inexistente.

#### Scenario: Projeto carregado não tem catálogo
- **WHEN** um projeto sem `catalogo_temas.json` é carregado enquanto a tela exibe o catálogo de um projeto anterior
- **THEN** a tabela de temas fica vazia, o cartão do catálogo some e a Etapa 2.5 deixa de constar como concluída
- **AND** a seleção em memória do catálogo anterior é descartada

#### Scenario: Projeto carregado tem catálogo
- **WHEN** um projeto com catálogo é carregado
- **THEN** a tabela é renderizada com os temas desse projeto e a Etapa 2.5 consta como concluída
