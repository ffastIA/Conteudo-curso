## MODIFIED Requirements

### Requirement: Seleção de aula para preview
O sistema SHALL permitir ao usuário escolher qual aula deseja usar como exemplo na pré-visualização, quando o plano de aulas já foi gerado. O índice pedido pelo cliente SHALL ser respeitado integralmente ou recusado com erro explícito: o servidor SHALL NOT substituir em silêncio um `aulaIdx` fora do intervalo por outro índice. A UI SHALL distinguir "o projeto tem exatamente uma aula" de "a lista de aulas não pôde ser obtida": só o primeiro caso dispensa o modal. Lista vazia SHALL ser diagnosticada em três causas distintas — sessão sem projeto, falha de comunicação e plano de aulas ausente — e só a terceira SHALL instruir o usuário a rodar a Etapa 4, porque mandar refazer uma etapa paga que já concluiu é o conselho mais caro que a tela pode dar.

#### Scenario: Modal de seleção abre ao clicar em Pré-visualizar
- WHEN o usuário clica no botão "Pré-visualizar Estilo das Aulas"
- AND sess.aulas contém mais de uma aula
- THEN a UI exibe um popup/modal listando todas as aulas no formato "Aula N — Título da Aula"
- AND o usuário pode selecionar qual aula deseja simular

#### Scenario: Preview usa a aula selecionada pelo usuário
- WHEN o usuário seleciona uma aula no modal e confirma
- THEN a UI chama GET /api/conteudo?preview=1&aulaIdx=N com o índice da aula escolhida
- AND o conteúdo gerado corresponde à aula N (não necessariamente a primeira)

#### Scenario: aulaIdx é ignorado em modo não-preview
- WHEN o cliente chama GET /api/conteudo sem preview=1
- THEN o parâmetro aulaIdx é ignorado e a geração normal prossegue para todas as aulas

#### Scenario: Modal não exibe se há apenas uma aula
- WHEN sess.aulas contém exatamente uma aula
- AND o usuário clica em "Pré-visualizar"
- THEN o preview é iniciado diretamente para a única aula disponível, sem exibir o modal

#### Scenario: GET /api/aulas retorna lista de aulas da sessão
- WHEN o cliente chama GET /api/aulas
- AND sess.aulas está populado
- THEN o servidor retorna { aulas: [ { idx, titulo }, ... ] }
- AND cada item contém o índice (idx) e o título (titulo) da aula

#### Scenario: GET /api/aulas restaura aulas do disco quando sessão está vazia
- WHEN o cliente chama GET /api/aulas
- AND sess.aulas está vazio ou nulo
- AND sess.config.nome OU sess.config.pastaProjeto está configurado (projeto carregado na sessão)
- AND projeto.json no disco contém uma lista de aulas
- THEN o servidor restaura sess.aulas a partir de projeto.json
- AND retorna { aulas: [ { idx, titulo }, ... ] } com as aulas restauradas
- AND o modal de seleção exibe as aulas corretamente

#### Scenario: GET /api/aulas restaura aulas via reconstrução quando projeto.json não tem aulas
- WHEN o cliente chama GET /api/aulas
- AND sess.aulas está vazio
- AND sess.config.nome OU sess.config.pastaProjeto está configurado
- AND projeto.json não contém aulas mas existem arquivos aula*_conteudo.txt no disco
- THEN o servidor reconstrói sess.aulas a partir dos arquivos de conteúdo
- AND retorna a lista reconstruída

#### Scenario: Novo Exemplo reabre o modal de seleção
- WHEN o usuário clica em "Gerar Novo Exemplo"
- THEN o modal de seleção de aula é exibido novamente
- AND o usuário pode escolher a mesma aula ou uma diferente para o novo exemplo

#### Scenario: aulaIdx fora do intervalo é recusado com erro
- WHEN o cliente chama GET /api/conteudo?preview=1&aulaIdx=6
- AND o plano de aulas carregado na requisição tem apenas 4 aulas
- THEN o servidor emite um evento SSE `error` informando que a aula escolhida não existe mais e que a seleção deve ser refeita
- AND NÃO gera o conteúdo de nenhuma aula
- AND NÃO substitui o índice por 0

#### Scenario: aulaIdx ausente mantém a aula 1 como padrão
- WHEN o cliente chama GET /api/conteudo?preview=1 sem o parâmetro aulaIdx
- THEN o preview é gerado para a aula 1
- AND nenhum erro é emitido

#### Scenario: Lista de aulas vazia não gera preview da aula 1
- WHEN o usuário clica em "Pré-visualizar"
- AND GET /api/aulas falha ou retorna uma lista vazia
- THEN a UI avisa o usuário de que a lista de aulas não pôde ser obtida
- AND NÃO inicia nenhuma geração
- AND NÃO chama GET /api/conteudo?preview=1

#### Scenario: Sessão sem projeto é nomeada como tal, sem mandar refazer a Etapa 4
- WHEN o usuário clica em "Pré-visualizar"
- AND GET /api/aulas responde com `semProjeto: true`
- THEN a UI avisa que o servidor reiniciou ou a sessão expirou e que o projeto precisa ser recarregado
- AND o banner de sessão perdida é aceso
- AND a mensagem NÃO instrui o usuário a concluir ou refazer a Etapa 4

#### Scenario: Falha de comunicação é distinguida de lista vazia
- WHEN o usuário clica em "Pré-visualizar"
- AND a requisição a GET /api/aulas falha na rede ou responde com status de erro
- THEN a UI avisa que não conseguiu falar com o servidor
- AND a mensagem NÃO atribui a falta de aulas à Etapa 4

#### Scenario: Projeto carregado e sem plano de aulas aponta a Etapa 4
- WHEN o usuário clica em "Pré-visualizar"
- AND GET /api/aulas responde 200, com lista vazia e SEM `semProjeto`
- THEN a UI instrui o usuário a concluir a Etapa 4
- AND NÃO acende o banner de sessão perdida
