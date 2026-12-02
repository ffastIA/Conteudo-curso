# Spec Delta

## MODIFIED Requirements

### Requirement: Preview de aula antes da geração completa
O sistema SHALL gerar uma pré-visualização da primeira aula via SSE antes de iniciar a geração de todas as aulas, quando nenhuma aula foi previamente gerada para o projeto.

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

#### Scenario: UI exige aprovação antes da geração completa (primeira geração)
- WHEN o usuário clica em "Gerar Conteúdo" sem nenhuma aula gerada no projeto
- THEN a UI executa o preview (GET /api/conteudo?preview=1) em vez da geração completa
- AND exibe botões "Aprovar e Gerar Todas as Aulas", "Gerar Novo Exemplo", "Pular Prévia"
- AND a geração completa só é iniciada após o usuário clicar em um dos botões de aprovação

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

#### Scenario: Bypass do preview para projetos com conteúdo existente
- WHEN o usuário clica em "Gerar Conteúdo" e `estadoAulas` tem pelo menos uma aula completa
- THEN a UI inicia diretamente `GET /api/conteudo` sem preview
- AND nenhum painel de preview é exibido

#### Scenario: Pular prévia explicitamente
- WHEN o usuário clica em "Pular Prévia"
- THEN a geração completa inicia imediatamente sem esperar aprovação do preview

#### Scenario: Aprovação persiste em arquivo
- WHEN o usuário aprova o preview
- THEN o servidor recebe POST /api/conteudo/preview/aprovar com o textoPreview
- AND grava o texto em `scr/preview_aprovado.txt`
- AND salva `{ aprovadoEm, orientacoes }` em `projeto.json` via campo `previewAprovado`

#### Scenario: Aprovação é recuperada ao recarregar o projeto
- WHEN o cliente chama POST /api/carregar-projeto em um projeto que teve preview aprovado
- THEN `previewAprovado` é restaurado na sessão e retornado no response
- AND a UI não exige preview novamente para a mesma configuração de orientações

#### Scenario: Mudança de orientações invalida aprovação anterior
- WHEN o usuário modifica o campo orientações após ter aprovado um preview
- AND clica em "Gerar Conteúdo" sem nenhuma aula gerada
- THEN a UI detecta que `orientacoes` atual ≠ `previewAprovado.orientacoes`
- AND exibe nova prévia antes de permitir a geração completa

#### Scenario: Campo orientações fica na Etapa 5, não na Etapa 1
- WHEN o usuário acessa a Etapa 5 (Conteúdo)
- THEN o campo "Orientações ao Instrutor" está disponível nessa etapa, antes dos botões de geração
- AND não aparece mais no formulário de configuração da Etapa 1

#### Scenario: Orientações sincronizadas antes do preview
- WHEN o usuário preenche orientações na Etapa 5 e dispara a prévia
- THEN a UI chama POST /api/orientacoes com o valor atual antes de iniciar o SSE
- AND o servidor persiste o valor em sess.config.orientacoes e em projeto.json
- AND GET /api/conteudo?preview=1 usa o valor atualizado nos prompts
