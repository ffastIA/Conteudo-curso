# Spec Delta

## MODIFIED Requirements

### Requirement: Confirmar importação e sobrescrever artefato
O sistema SHALL sobrescrever o `.txt` da etapa identificada somente após confirmação explícita do cliente, atualizando também o `projeto.json`. Quando a etapa importada for uma aula, o sistema SHALL reconstruir o conteúdo consolidado em memória a partir das aulas, de modo que o entregável final reflita a versão importada.

#### Scenario: Confirmação com estágio identificado
- **WHEN** o cliente faz `POST /api/importar/confirmar` com `{ stage: "aula03_conteudo", texto: "..." }`
- **THEN** o sistema sobrescreve `aula03_conteudo.txt` em `courseScrDir(sess)` (`/scr` dentro de `pastaProjeto`; `saídas/{slug}/scr/` só no fallback legado, ver capability `project-folder`), atualiza `sess.conteudoPorAula[2].texto`, atualiza `projeto.json` com `stages["aula03_conteudo"] = { fonte: "usuario", geradoEm: ISO8601 }` e retorna `{ ok: true, stage: "aula03_conteudo" }`

#### Scenario: Confirmação para etapa consolidada (conteudo, plano_de_ensino, etc.)
- **WHEN** o cliente confirma importação para `plano_de_ensino`
- **THEN** o sistema sobrescreve `plano_de_ensino.txt` e atualiza `sess.planoEnsino`

#### Scenario: Stage inválido na confirmação
- **WHEN** o cliente envia stage que não existe nos artefatos conhecidos
- **THEN** o sistema retorna status 400 com `{ error: "Stage desconhecido" }`

#### Scenario: Aula importada chega ao entregável final
- **WHEN** o cliente importa `aula03_conteudo` editada e em seguida chama `POST /api/finalizar-conteudo`
- **THEN** o consolidado gerado contém a versão importada da aula 3, na posição correta, com as demais aulas preservadas
