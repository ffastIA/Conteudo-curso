# Spec Delta

## MODIFIED Requirements

### Requirement: Seleção de aula para preview
O sistema SHALL permitir ao usuário escolher qual aula deseja usar como exemplo na pré-visualização, quando o plano de aulas já foi gerado.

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
- AND sess.config.nome está configurado (projeto carregado na sessão)
- AND projeto.json no disco contém uma lista de aulas
- THEN o servidor restaura sess.aulas a partir de projeto.json
- AND retorna { aulas: [ { idx, titulo }, ... ] } com as aulas restauradas
- AND o modal de seleção exibe as aulas corretamente

#### Scenario: GET /api/aulas restaura aulas via reconstrução quando projeto.json não tem aulas
- WHEN o cliente chama GET /api/aulas
- AND sess.aulas está vazio
- AND sess.config.nome está configurado
- AND projeto.json não contém aulas mas existem arquivos aula*_conteudo.txt no disco
- THEN o servidor reconstrói sess.aulas a partir dos arquivos de conteúdo
- AND retorna a lista reconstruída

#### Scenario: Novo Exemplo reabre o modal de seleção
- WHEN o usuário clica em "Gerar Novo Exemplo"
- THEN o modal de seleção de aula é exibido novamente
- AND o usuário pode escolher a mesma aula ou uma diferente para o novo exemplo
