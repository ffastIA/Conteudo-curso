## Why

`validarPastaProjeto` é a porta de entrada de todo projeto: ela decide se uma
pasta escolhida pelo usuário vira projeto ou é recusada. Quatro capabilities
descrevem essa decisão, e nenhuma descreve a regra inteira.

`local-network-boundary` diz que o sistema aceita "apenas pasta vazia ou que
contenha `scr/projeto.json`". O código aceita mais quatro casos, todos por motivo
registrado:

| Caso aceito | Por quê |
|---|---|
| a própria pasta já configurada | reconfigurar o mesmo projeto não pode ser recusado por ele estar lá |
| pasta inexistente | `/api/config` a cria; recusar seria exigir que o usuário a criasse à mão |
| `scr/projeto.json.corrompido-*.bak` | o carregamento preserva o corrompido como `.bak`; ainda é um projeto |
| pasta dentro de `saídas/` | é a casa dos projetos legados, que não têm `projeto.json` |

E um desconto que a spec cita mas não explica: um `scr/` **vazio** não conta como
conteúdo, porque quem o criou foi o próprio sistema ao abrir a pasta — sem o
desconto, o sistema recusava a pasta que ele mesmo tinha sujado.

Três outras capabilities descrevem o "fluxo legado" — carregar um projeto só pelos
`.txt`, sem `projeto.json` — como se valesse para qualquer pasta. Não vale: uma
pasta com `.txt` e sem `projeto.json` é **recusada** pelo validador, a menos que
esteja dentro de `saídas/`. O cenário descreve um caminho que, fora de `saídas/`,
é inalcançável.

Há ainda um descompasso de ponteiro de projeto. `session-persistence` afirma, no
enunciado e num cenário, que "o servidor SHALL NOT gravar um ponteiro para o
último projeto aberto" e que "o servidor NÃO grava nenhum arquivo apontando para o
último projeto aberto". Mas `native-folder-picker` manda gravar — e o servidor
grava — `.ultima-pasta.json` com a última pasta escolhida no diálogo nativo, que
na prática é a pasta do projeto. As duas coisas existem e são queridas; o que
falta é a spec distinguir uma da outra.

## What Changes

Nenhuma linha de código. As quatro capabilities passam a descrever a regra como
ela é:

- `local-network-boundary` lista os seis casos aceitos e a mensagem real da recusa.
- `project-load`, `project-folder` e `session-persistence` passam a dizer que o
  carregamento só pelos `.txt` vale para projetos dentro de `saídas/`.
- `session-persistence` distingue o ponteiro de projeto que o servidor não grava
  da pasta inicial do diálogo que ele grava, e nomeia o arquivo.

## Capabilities

### Modified Capabilities
- `local-network-boundary`: a validação de pasta descrita por inteiro.
- `project-load`: o fluxo legado é dos projetos em `saídas/`.
- `project-folder`: o mesmo, no cenário do fallback.
- `session-persistence`: o mesmo, mais a distinção entre ponteiro de projeto e
  pasta inicial do diálogo.

## Impact

- Só `openspec/specs/`. Nenhum código, teste ou documento de produto.
- `openspec validate --all` continua em 59 itens, 0 falhas.

## Non-goals

- **Mudar o que o validador aceita.** Os seis casos existem por motivo registrado;
  estreitá-los quebraria reconfiguração, criação de pasta e projeto legado.
- **Parar de gravar `.ultima-pasta.json`.** É conforto de interface, está no
  `.gitignore` e não reata sessão nenhuma. Quem reata é o navegador.
- **Unificar as quatro capabilities numa só.** Cada uma tem um recorte próprio
  (fronteira de rede, carregamento, layout de pasta, persistência de sessão); o
  que faltava era coerência entre elas, não fusão.
