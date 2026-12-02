## Why

`GET /api/aulas` retorna `[]` quando `sess.aulas` está nulo — o que ocorre em qualquer sessão que não passou pelo `GET /api/plano-aula` naquele processo do servidor (reinício, nova sessão, navegação direta à Etapa 5). Como resultado, o modal de seleção de aula para preview é ignorado e o sistema simula sempre a aula 0 sem pedir escolha ao usuário.

## What Changes

- `GET /api/aulas` passa a restaurar `sess.aulas` do `projeto.json` em disco quando a lista está vazia e o projeto está configurado na sessão (`sess.config.nome`), antes de responder — restauração lazy sem custo extra quando os dados já estão em memória.
- Nenhuma mudança na resposta JSON nem nos contratos de chamada existentes.

## Capabilities

### New Capabilities
_(nenhuma — a funcionalidade de seleção de aula já existe em `aula-preview`)_

### Modified Capabilities
- `aula-preview`: adicionar scenario que cobre o comportamento de `GET /api/aulas` quando `sess.aulas` está vazio mas o projeto tem aulas persistidas em disco.

## Impact

- `server.js`: endpoint `GET /api/aulas` (~linha 2426) — inserir bloco de restauração lazy antes do early-return.
- `tests/integration/conteudo-secoes.test.js`: novo teste verificando que o endpoint restaura aulas do projeto.json quando `sess.aulas` é nulo.

## Non-goals

- Restaurar toda a sessão a partir do disco (isso é responsabilidade de `POST /api/carregar-projeto`).
- Alterar o comportamento quando `sess.config.nome` está ausente (sessão completamente vazia).
- Modificar `restoreConteudoPorAula` ou o fluxo de carregamento de conteúdo.
