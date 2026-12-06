# Spec Delta

## ADDED Requirements

### Requirement: Preservação das aulas já gravadas em projeto.json
`saveProject()` SHALL NOT apagar `projeto.aulas` quando `sess.aulas` estiver ausente ou vazio. Como `saveProject()` é chamado por várias rotas que não têm relação com o plano de aulas, gravar `[]` por omissão destrói a lista no disco e impede a restauração lazy de `GET /api/aulas`. A lista em disco SHALL ser sobrescrita apenas quando a sessão realmente tiver aulas.

#### Scenario: Sessão sem aulas preserva o que está no disco
- **WHEN** `projeto.json` contém 8 aulas e `sess.aulas` está vazio ou indefinido
- **AND** uma rota qualquer chama `saveProject(sess)`
- **THEN** `projeto.aulas` continua com as 8 aulas no disco

#### Scenario: Sessão com aulas sobrescreve o disco
- **WHEN** `sess.aulas` tem 7 aulas e `saveProject(sess)` é chamado
- **THEN** `projeto.aulas` passa a ter as 7 aulas da sessão

#### Scenario: Projeto novo grava lista vazia
- **WHEN** `projeto.json` ainda não existe e `sess.aulas` está vazio
- **THEN** `projeto.aulas` é gravado como `[]`, sem erro
