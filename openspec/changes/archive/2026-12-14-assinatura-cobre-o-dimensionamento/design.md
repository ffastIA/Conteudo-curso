## Context

`assinaturaAula(sess, aula)` é o hash que decide se uma aula de execução anterior
ainda vale. Hoje cobre título, módulo, objetivos, nível, público, duração,
pré-requisitos e o fingerprint da pesquisa por módulo. `aulaJaCompleta` exige
três coisas: estado `completa` **ou `curta`**, assinatura igual e `.txt` em
disco.

Aceitar `curta` é deliberado — uma aula curta é utilizável, só não alcançou a
ambição declarada — e é justamente o que torna a lacuna visível: depois de uma
recalibração, 20 aulas marcadas `curta` sob a meta antiga continuam passando por
prontas.

## Goals / Non-Goals

**Goals**

- Recalibrar o dimensionamento invalida as aulas dimensionadas pelo valor antigo.
- A refação por dimensionamento é dita em números, não deduzida.

**Non-Goals**

- Confirmar com o usuário antes de refazer, ou refazer fora da Etapa 5.
- Reavaliar o estado de um `.txt` antigo sem regerá-lo.
- Pôr o modelo de redação na assinatura.

## Decisões

### Decisão 1 — O que entra na assinatura são os números aplicados, não as constantes

A assinatura recebe o resultado de `metaDeProsa`, não `PALAVRAS_MAX_POR_OBJETIVO`.
A diferença importa: a meta aplicada é o produto de quatro limites — teto do
`.env`, orçamento de tokens, entrega medida e fator de nível — mais o piso. Duas
configurações diferentes podem levar à mesma meta aplicada, e aí não há nada a
refazer; hashear a constante bruta refaria o curso à toa.

Entram quatro valores:

- `objetivo` — `metaDeProsa({ nivel, exemplos })`, a meta da seção de objetivo
- `consolidacao` — `metaDeProsa({ nivel, exemplos: 0 })`, a base da síntese e do
  sinótico
- `exemplos` e `escopo` — a escolha de artefatos, que muda o contrato da seção
  (quantos blocos numerados ela deve entregar) e não só o seu tamanho

`nivel` já estava na assinatura, mas por si só não captura nada disso: o mesmo
nível rende metas diferentes quando a calibração muda.

### Decisão 2 — Gravar o dimensionamento, não só hasheá-lo

O hash detecta a diferença; não a explica. `estadoAulas[NN].dimensionamento`
guarda os quatro valores em claro, e é dele que sai a mensagem "a meta por
objetivo era 1.350 e agora é 810".

Sem isso, a única forma de explicar seria inferir do `secoes[].meta` gravado —
que existe, mas confunde a meta do objetivo com a da consolidação e não registra
a escolha de exemplos.

### Decisão 3 — A mensagem é a parte da mudança que protege o usuário

A invalidação, sozinha, troca um defeito por outro: em vez de recalibrar sem
efeito, o usuário clicaria "Gerar" esperando retomar e veria o curso inteiro
sendo regerado, sem explicação e sem saber o preço.

Por isso a mensagem é requisito, não enfeite. Ela sai por aula refeita, antes da
geração, dizendo o número antigo e o novo. Por aula, e não uma vez por execução,
porque o cliente pode reconectar no meio e perder o aviso único — e porque uma
linha por aula é o que já acontece com "mantida".

Distinguir dimensionamento de definição é possível porque o dimensionamento está
gravado em claro: se o registrado difere do atual, a causa é essa; se não, a
definição da aula mudou e a mensagem não é emitida (o comportamento de hoje).

### Decisão 4 — Nenhuma migração

Aula gravada antes desta mudança não tem `dimensionamento`. Ela não casa com a
assinatura atual e é refeita. É o resultado correto: foi gerada sob um
dimensionamento que o registro não conhece, e presumir que era o atual é
exatamente o erro que a mudança corrige.

A mensagem, nesse caso, diz que o dimensionamento anterior não foi registrado,
em vez de inventar um número.

## Risks / Trade-offs

- **Invalidação única e geral.** Na primeira execução após a mudança, todo
  projeto com aulas geradas as vê desatualizadas. É o preço de passar a detectar
  o que não se detectava; a mensagem torna o custo visível antes de ser pago, e
  o seletor de aulas continua permitindo regerar uma por vez.
- **Assinatura mais sensível.** Qualquer ajuste de `.env` que mova a meta
  aplicada passa a invalidar o curso. É o comportamento pedido, e é o mesmo que
  já vale para a pesquisa por módulo — mas convém saber antes de experimentar
  números no `.env` com um curso de 20 aulas pronto.
- **`metaDeProsa` passa a ser chamada por aula** dentro de `assinaturaAula`. É
  aritmética sobre variáveis de ambiente, sem I/O; o custo é desprezível perto
  de uma chamada ao modelo. Não há cache porque não há leitura de disco a evitar
  — diferente do fingerprint da pesquisa, que cacheia em `sess._modFP`.

## Migration Plan

Nenhuma. O primeiro `/api/conteudo` após a mudança trata as aulas existentes
como desatualizadas e as regenera, anunciando a razão.

## Open Questions

Nenhuma.
