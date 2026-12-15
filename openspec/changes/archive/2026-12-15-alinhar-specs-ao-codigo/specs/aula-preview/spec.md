# Spec Delta

## MODIFIED Requirements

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
