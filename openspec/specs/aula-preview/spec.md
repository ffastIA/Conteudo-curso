# aula-preview Specification

## Purpose
Permitir ao usuário visualizar e aprovar um exemplo de aula gerado com os parâmetros reais do curso antes de iniciar a geração completa, reduzindo o risco de gerar todas as aulas com um estilo ou orientações inadequadas. A aprovação é persistida em arquivo para evitar exigir nova prévia em sessões futuras com as mesmas orientações.

## Requirements

### Requirement: Preview de aula como escolha, não como porta
O sistema SHALL oferecer a pré-visualização de uma aula via SSE em um comando próprio, e SHALL NOT exigi-la para gerar o conteúdo: "Gerar conteúdo de todas as aulas" SHALL iniciar a geração de todas as aulas em sequência, a partir da primeira, com as orientações atuais da Etapa 5.

Exigi-la fechava um ciclo sem saída: com qualquer interrupção no meio (um disparo do disjuntor, por exemplo) nenhuma aula ficava pronta, e o botão de gerar devolvia ao modal de escolha da aula-modelo, indefinidamente. Quando a prévia aprovada não representa mais o que será gerado — nunca houve aprovação, ou os ajustes da Etapa 5 mudaram desde ela — o sistema SHALL avisar no log da etapa, sem bloquear.

A comparação SHALL cobrir todos os ajustes da Etapa 5 que mudam o material: as
orientações ao instrutor, o **escopo dos exemplos** e a **quantidade de
exemplos**. Mudar de um para três artefatos muda o material tanto quanto mudar o
tom, e a prévia aprovada deixa de representar o que será gerado.

Nenhum cenário desta capability SHALL descrever a prévia como pré-condição da
geração — nem a aprovação guardada como algo que a "dispensa". A aprovação guardada
decide apenas **se a geração avisa**; ela nunca decide se a geração começa.

#### Scenario: Gerar todas as aulas não pede aula-modelo
- **WHEN** o usuário aciona "Gerar conteúdo de todas as aulas" sem nenhuma aula gerada e sem prévia aprovada
- **THEN** a geração começa pela aula 1 e segue em sequência, e o log registra que está gerando sem prévia aprovada

#### Scenario: Preview é gerado sem persistir arquivos
- WHEN o cliente chama `GET /api/conteudo?preview=1`
- THEN o sistema executa o pipeline completo de geração para a aula 1 (roteiroAulaSkill + secaoConteudoSkill)
- AND envia eventos SSE com os mesmos tipos da geração normal (token, progress, done)
- AND o evento done contém `{ preview: true, fullText }`
- AND nenhum arquivo é escrito em disco (nem .txt, nem .docx, nem .partial.txt)
- AND `sess.estadoAulas` não é modificado

#### Scenario: Orientações do instrutor estão presentes no preview
- WHEN `sess.config.orientacoes` está preenchido
- AND o cliente chama `GET /api/conteudo?preview=1`
- THEN os prompts das skills de conteúdo incluem o bloco `## Orientações do Instrutor`
- AND o conteúdo gerado reflete as orientações fornecidas

#### Scenario: Aprovação com aulas existentes força regeneração completa
- WHEN o usuário clica em "Aprovar e Gerar Todas as Aulas"
- AND `state.estadoAulas` contém pelo menos uma aula com estado `completa` ou `curta`
- THEN a UI chama `GET /api/conteudo?refazer=1` em vez de `GET /api/conteudo`
- AND todas as aulas são regeneradas com as orientações atuais
- AND o comportamento é equivalente a clicar em "Refazer Tudo"

#### Scenario: Aprovação sem aulas existentes usa geração normal
- WHEN o usuário clica em "Aprovar e Gerar Todas as Aulas"
- AND `state.estadoAulas` está vazio (primeira geração)
- THEN a UI chama `GET /api/conteudo` sem `refazer=1`
- AND o comportamento de geração normal é preservado

#### Scenario: Múltiplas tentativas de preview
- WHEN o usuário clica em "Gerar Novo Exemplo"
- THEN um novo preview é gerado chamando novamente `GET /api/conteudo?preview=1`
- AND o preview anterior é descartado

#### Scenario: Aprovação persiste em arquivo
- WHEN o usuário aprova o preview
- THEN o servidor recebe POST /api/conteudo/preview/aprovar com o textoPreview
- AND grava o texto em `scr/preview_aprovado.txt`
- AND salva `{ aprovadoEm, orientacoes }` em `projeto.json` via campo `previewAprovado`

#### Scenario: Aprovação é recuperada ao recarregar o projeto
- WHEN o cliente chama POST /api/carregar-projeto em um projeto que teve preview aprovado
- THEN `previewAprovado` é restaurado na sessão e retornado no response
- AND com os mesmos ajustes da Etapa 5, a geração começa sem nenhum aviso de prévia

#### Scenario: Ajuste mudado depois da aprovação vira aviso, não bloqueio
- WHEN o usuário muda as orientações, o escopo dos exemplos ou a quantidade de exemplos depois de ter aprovado uma prévia
- AND clica em "Gerar conteúdo de todas as aulas" sem nenhuma aula gerada
- THEN a UI detecta a diferença em relação a `previewAprovado`
- AND o log da etapa registra que o conteúdo seguirá os ajustes atuais
- AND a geração começa mesmo assim

#### Scenario: Sem prévia aprovada, o aviso aponta o caminho
- WHEN o usuário gera sem nunca ter aprovado uma prévia
- THEN o log registra que está gerando sem prévia aprovada e nomeia o comando de pré-visualização
- AND a geração começa mesmo assim

#### Scenario: Projeto com aulas prontas não compara nada
- WHEN já existe ao menos uma aula no projeto
- THEN a prévia aprovada não é consultada e nenhum aviso é emitido

#### Scenario: Campo orientações fica na Etapa 5, não na Etapa 1
- WHEN o usuário acessa a Etapa 5 (Conteúdo)
- THEN o campo "Orientações ao Instrutor" está disponível nessa etapa, antes dos botões de geração
- AND não aparece mais no formulário de configuração da Etapa 1

#### Scenario: Orientações sincronizadas antes do preview
- WHEN o usuário preenche orientações na Etapa 5 e dispara a prévia
- THEN a UI chama POST /api/orientacoes com o valor atual antes de iniciar o SSE
- AND o servidor persiste o valor em sess.config.orientacoes e em projeto.json
- AND GET /api/conteudo?preview=1 usa o valor atualizado nos prompts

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
