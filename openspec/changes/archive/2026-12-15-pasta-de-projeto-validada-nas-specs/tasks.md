## 1. A validação descrita por inteiro

- [x] 1.1 `local-network-boundary` MODIFIED "Pastas de projeto validadas": os seis casos aceitos, cada um com o seu motivo
- [x] 1.2 Incluir a mensagem real da recusa, verbatim
- [x] 1.3 Registrar as duas recusas extras de `/api/config`: caminho com `..` e caminho dentro do diretório da aplicação
- [x] 1.4 Cenários novos: pasta já configurada, pasta inexistente, `.bak` de corrompido, pasta em `saídas/`

## 2. O fluxo legado tem endereço

- [x] 2.1 `project-load` MODIFIED: o cenário "Projeto sem projeto.json (legado)" vale para pasta dentro de `saídas/`
- [x] 2.2 `project-folder` MODIFIED: o mesmo no cenário do fallback `saídas/{slug}/`
- [x] 2.3 `session-persistence` MODIFIED: o mesmo no cenário "Etapas concluídas sem projeto.json"

## 3. Ponteiro de projeto × pasta do diálogo

- [x] 3.1 `session-persistence` MODIFIED: o que o servidor não grava é ponteiro para **reabrir** projeto
- [x] 3.2 Nomear `.ultima-pasta.json` e dizer que ele é pasta inicial de diálogo, não ponteiro de sessão
- [x] 3.3 Cenário novo distinguindo os dois

## 4. Verificação

- [x] 4.1 `openspec validate --all` sem erros
- [x] 4.2 `npm test` verde
- [x] 4.3 Conferir, após o sync, que nenhum cenário se perdeu
