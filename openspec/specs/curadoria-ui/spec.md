# curadoria-ui Specification

## Purpose

Tela de curadoria humana de temas (Etapa 2.5): permite ao usuário revisar, selecionar, ajustar
e confirmar os temas educacionais extraídos pela pesquisa web antes de gerar o plano de ensino.

## Requirements

### Requirement: Tela de curadoria humana de temas
O frontend SHALL exibir seção de Curadoria de Temas entre as Etapas 2 e 3, com tabela interativa
de temas, controles de seleção e filtros.

#### Scenario: Tela exibida após consolidação concluída
- **WHEN** `/api/curadoria/consolidar` emite `done`
- **THEN** a seção de Curadoria de Temas é exibida com tabela contendo todos os temas do catálogo
- **THEN** cada linha exibe: nome do tema, nível (Básico/Intermediário/Avançado), frequência, fonte(s), checkbox de seleção
- **THEN** temas com `sugerido: true` têm checkbox marcado por padrão
- **THEN** temas com `selecionado: false` têm checkbox desmarcado

#### Scenario: Filtros de visualização
- **WHEN** o usuário clica em "Todos / Sugeridos / Descartados"
- **THEN** a tabela exibe apenas os temas correspondentes ao filtro ativo

#### Scenario: Alerta ao desmarcar tema de alta frequência
- **WHEN** o usuário desmarca um tema com `frequencia >= 0.5`
- **THEN** o sistema exibe alerta inline: "Este tema aparece em X% da pesquisa. Descartá-lo pode reduzir a cobertura do curso."
- **THEN** o usuário pode confirmar ou cancelar a desseleção

#### Scenario: Nível do tema editável
- **WHEN** o usuário altera o nível de um tema (dropdown Básico/Intermediário/Avançado)
- **THEN** o novo nível é salvo localmente (refletido na confirmação posterior)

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
pela pesquisa inicial.

#### Scenario: Adição de tema complementar com sucesso
- **WHEN** o usuário clica em "Adicionar tema" e digita nome do tema
- **THEN** o frontend aciona SSE `/api/curadoria/pesquisa-complementar?tema=<nome>`
- **THEN** exibe progresso de busca web em tempo real
- **THEN** ao concluir, o novo tema aparece na tabela com badge "Complementar"

#### Scenario: Tentativa de adicionar tema duplicado
- **WHEN** o usuário digita nome de tema já existente no catálogo
- **THEN** o sistema retorna `409` e o frontend exibe: "Tema já existe no catálogo: '<nome_existente>'"
- **THEN** nenhum item novo é adicionado à tabela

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
