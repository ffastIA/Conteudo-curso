# Import Sync Docx Specification

## Purpose
TBD

## Requirements

### Requirement: Import atualiza o .docx em disco
Ao importar um arquivo editado pelo usuário, o sistema SHALL gravar o `.docx` correspondente na raiz do projeto além do `.txt` em `scr/`, mantendo os dois arquivos em sincronia.

#### Scenario: Import atualiza .docx
- **WHEN** o usuário importa uma pesquisa editada via `/api/importar/confirmar`
- **THEN** `pesquisa.docx` na raiz do projeto é sobrescrito com o texto importado

#### Scenario: Falha no .docx não bloqueia o import
- **WHEN** `buildDocx` ou `Packer.toBuffer` falham durante o import
- **THEN** a resposta `{ ok: true }` é retornada normalmente (o `.txt` já foi gravado)
- **THEN** o erro é logado mas não propagado ao cliente

#### Scenario: Stages sem .docx individual não são afetados
- **WHEN** o usuário importa `aula{NN}_conteudo` ou `roteiroAvatar{NN}`
- **THEN** o sistema NÃO grava um `.docx` genérico (esses stages têm tratamento próprio)
