## Context

Esta é a sexta e última change da série que fecha as contradições do manual de
regras de negócio. Como a quinta, não mexe em código: o código está certo e a
spec, incompleta.

A diferença em relação às outras é o risco de "consertar" na direção errada. Uma
spec que lista menos casos que o código parece um relaxamento indevido — a leitura
natural é apertar a validação até casar com a spec. Apertar aqui quebraria três
coisas que funcionam.

## Goals / Non-Goals

**Goals**
- A validação de pasta descrita por inteiro, num lugar só, com a mensagem real.
- Nenhuma capability prometendo um caminho inalcançável.
- Ponteiro de projeto e pasta inicial do diálogo distinguidos por escrito.

**Non-Goals**
- Mudar o que o validador aceita.
- Parar de gravar a pasta inicial do diálogo.

## Decisions

### A spec segue o código, e diz por que cada caso existe

Nos seis casos aceitos o código está certo e a spec é que ficou curta. Cada caso
tem motivo, e o motivo entra na spec junto com o caso — senão a próxima leitura
remove o caso por parecer frouxo:

- **a própria pasta** (`anterior`): sem isso, reconfigurar o mesmo projeto era
  recusado porque o projeto estava lá.
- **pasta inexistente**: `/api/config` cria a pasta logo depois de validar;
  recusá-la obrigaria o usuário a criá-la à mão antes.
- **`.bak` de `projeto.json` corrompido**: o carregamento preserva o arquivo
  corrompido com esse nome. A pasta continua sendo um projeto, e recusá-la
  trancaria o usuário para fora do que ele acabou de abrir.
- **dentro de `saídas/`**: é onde moram os projetos legados, que por definição não
  têm `projeto.json`.
- **`scr/` vazio não conta**: o sistema cria `scr/` ao abrir a pasta; sem o
  desconto, ele recusava a pasta que ele mesmo tinha sujado, e só restava apagar
  o `scr/` à mão.
- **pasta vazia**: o caso óbvio, único que a spec já tinha.

### O fluxo legado é dos projetos em `saídas/`, e isso passa a estar escrito

Três capabilities descrevem carregar um projeto só pelos `.txt`, sem
`projeto.json`. Fora de `saídas/`, esse caminho não existe: uma pasta com `.txt` e
sem `projeto.json` é recusada antes de chegar lá, com a mensagem de pasta não
vazia.

Não é defeito do validador — é a regra dele: pasta com conteúdo desconhecido e sem
`projeto.json` exige decisão de quem usa, não adivinhação nossa. O que estava
errado era a spec prometer o caminho sem dizer onde ele existe.

### Dois ponteiros diferentes, e a spec passa a saber disso

O servidor **não** grava um ponteiro para reabrir projeto: a recuperação de sessão
é dirigida pelo navegador, por `localStorage`, e some com a limpeza dele. Essa
escolha é de privacidade — caminho pessoal em arquivo de servidor, e sessões
reatadas que o usuário talvez não quisesse reatar.

O servidor **grava** `.ultima-pasta.json`, que é outra coisa: a pasta onde o
diálogo nativo abre da próxima vez. Não reata sessão, não aponta projeto para
carregar, e está no `.gitignore`.

A spec de `session-persistence` negava o segundo junto com o primeiro, em termos
absolutos ("nenhum arquivo apontando para o último projeto aberto"), o que é falso
em efeito: o caminho gravado ali geralmente **é** o da pasta do projeto. A
distinção passa a ser pelo uso — reabrir projeto contra abrir diálogo — e não pela
negação de que o arquivo exista.

## Risks / Trade-offs

- **Lista longa de casos aceitos convida a simplificar.** Por isso cada caso vem
  com o motivo e, nos dois mais fáceis de perder, com o sintoma que o motivou.
- **Spec só documenta.** Nada aqui vira teste. Os casos de `validarPastaProjeto`
  já têm teste unitário; o que não tem teste é a coerência entre as quatro
  capabilities.

## Migration Plan

Nenhuma.
