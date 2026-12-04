## MODIFIED Requirements

### Requirement: Conteúdo sem recomeço
`/api/conteudo` SHALL pular aulas já `completa` usando `aulaJaCompleta`, SHALL oferecer
a opção explícita "refazer tudo" para regenerar todas, SHALL persistir `estadoAulas` em
`projeto.json` após cada aula individualmente completa (não apenas ao final de todas),
e SHALL restaurar `estadoAulas` do `projeto.json` ao iniciar uma nova requisição quando
`sess.estadoAulas` estiver vazio mas o projeto estiver configurado — permitindo retomada
correta após restart do servidor.

#### Scenario: Reexecução
- **WHEN** a Etapa 5 é executada com 6 de 10 aulas completas
- **THEN** só as 4 restantes são geradas

#### Scenario: Refazer tudo
- **WHEN** o usuário escolhe "refazer tudo"
- **THEN** todas as aulas são regeneradas

#### Scenario: Retomada após restart do servidor
- **WHEN** o servidor é reiniciado após 4 de 8 aulas terem sido geradas
- **AND** `sess.estadoAulas` está vazio em memória
- **AND** `projeto.json` contém `estadoAulas` com as 4 aulas já completas
- **THEN** `GET /api/conteudo` restaura `sess.estadoAulas` do `projeto.json` antes do loop
- **AND** `aulaJaCompleta` retorna `true` para as 4 aulas já completas
- **AND** apenas as aulas 5–8 são geradas

#### Scenario: estadoAulas persistido após cada aula completa
- **WHEN** a aula 3 de 8 é gerada com sucesso (`.txt` gravado em disco)
- **THEN** `saveProject(sess)` é chamado imediatamente, gravando `estadoAulas` atualizado em `projeto.json`
- **AND** um restart subsequente preserva o progresso das aulas 1–3
