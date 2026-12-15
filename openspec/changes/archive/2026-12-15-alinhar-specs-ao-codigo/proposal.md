## Why

Dez capabilities descrevem um sistema que não é o que está rodando. Nenhuma delas
descreve uma intenção pendente: todas descrevem um passado que o código já
abandonou, e ninguém voltou para corrigir a spec.

O efeito prático é que a spec deixa de ser verificável. Quem lê não sabe se está
lendo a regra ou a lembrança de uma regra, e quem implementa é levado a
reintroduzir o que foi removido de propósito — foi assim que `truncateAula`
sobreviveu meses a um requisito revogado.

Os dez descompassos, cada um conferido contra o código:

| Capability | Diz | É |
|---|---|---|
| `plano-ensino-estruturado` | recusa com `400 { error }` | 200 com evento `error` |
| `content-quality-review` | recusa com HTTP 400 | 200 com evento `error` |
| `content-generation` | pausa fixa de 4 s entre aulas | pausa configurável (padrão 2 s), de outra capability |
| `content-generation` | timeout para chamada com `web_search_options` | esse parâmetro não existe mais no código |
| `content-generation` | dois cenários de nível | duplicados em outro requisito, um deles com frase já corrigida |
| `improvement-application-cycle` | `maxRetries: 6` e pausa de 4 s | `maxRetries: 0`, sem pausa nenhuma nesse handler |
| `improvement-application-cycle` | `max_tokens: 16000`; parcial salvo no `.docx` | parâmetro inexistente; parcial **não** é salvo |
| `improvement-application-cycle` | "aceita (forçada por `[user]`)" | "aceita (modo estruturado — gate de score desativado)" |
| `aula-preview` | prévia é pré-condição da geração | é aviso; a geração começa de qualquer forma |
| `cost-circuit-breaker` | "quatro gatilhos", e lista cinco | cinco, todos implementados |
| `sectioned-lesson-generation` | meta "no máximo N palavras" | faixa com piso e teto, no mesmo requisito |
| `ppc-export` | salva em `saídas/{slug}` "se `pastaSaida` estiver definida" | `pastaSaida` não existe em lugar nenhum |
| `test-verification-baseline` | gate de 40%, e outro requisito diz 60/70% | 70% no `jest.config.js` |

Dois desses são contradições **internas**, de uma capability consigo mesma:
`sectioned-lesson-generation` pede faixa no enunciado e limite no cenário;
`improvement-application-cycle` manda salvar o parcial num requisito e proíbe no
outro.

## What Changes

Nenhuma linha de código. Cada requisito passa a dizer o que o sistema faz, com a
mensagem real quando há mensagem, e o que foi deliberadamente removido sai, com
nota de para onde a regra foi.

Duas regras vivas são **preservadas** no caminho, porque sairiam de carona:

- O destino do evento `warning` — linha âmbar no log da etapa — era descrito só
  dentro do requisito de `max_tokens` que sai. Vira requisito próprio, com o texto
  corrigido (é linha no log, não banner abaixo do painel).
- A pausa entre aulas de conteúdo, que existe e é configurável, não some junto com
  a pausa fixa de 4 s que foi removida. `rate-limit-handling` passa a dizer
  qual saiu e qual ficou.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `plano-ensino-estruturado`: recusa por catálogo ausente é evento `error`.
- `content-quality-review`: recusa por pré-condição é evento `error`.
- `content-generation`: sem a pausa fixa, sem o timeout de `web_search_options`,
  sem os dois cenários de nível duplicados.
- `improvement-application-cycle`: sem `maxRetries: 6`, sem `max_tokens: 16000`;
  a aceitação sem julgamento pareado é nomeada como ela é; a regra do aviso vira
  requisito próprio.
- `rate-limit-handling`: distingue a pausa fixa removida da configurável que ficou.
- `aula-preview`: nenhum cenário trata a prévia como porta; a comparação inclui
  escopo e quantidade de exemplos.
- `cost-circuit-breaker`: cinco gatilhos.
- `sectioned-lesson-generation`: sem o cenário da meta como limite.
- `ppc-export`: destino real dos arquivos; Etapa 5 como pré-condição.
- `test-verification-baseline`: um limiar só, o do `jest.config.js`.

## Impact

- Só `openspec/specs/`. Nenhum arquivo de código, teste ou documentação de produto.
- `openspec validate --all` continua em 59 itens, 0 falhas.
- Nenhum teste muda: nada do que estas specs descreviam estava sob teste pelo
  texto do cenário.

## Non-goals

- **Mudar comportamento para casar com a spec antiga.** Em todos os dez casos o
  código está certo e a spec, atrasada. Reintroduzir `maxRetries: 6` ou a pausa
  fixa de 4 s desfaria correções deliberadas.
- **Melhorar as mensagens de recusa.** Elas entram na spec como estão.
- **A validação de pasta de projeto** (`project-load`, `session-persistence`,
  `project-folder`, `local-network-boundary`), que tem decisão de produto própria
  e sai na change seguinte.
- **A pasta legada e a última pasta usada**, pelo mesmo motivo.
