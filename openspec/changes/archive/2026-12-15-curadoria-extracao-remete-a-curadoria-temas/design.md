## Context

A Etapa 2.5 tem duas specs. Esta change decide qual delas fica.

Procedência: `curadoria-extracao` descreve a etapa como ela foi **proposta**;
`curadoria-temas` como ela foi **construída** e depois corrigida — o eixo das
consultas, os objetivos na extração, o enquadramento da metodologia, o filtro de
frequência sobre o eixo de conteúdo. Onde as duas discordam, o código segue
`curadoria-temas`. Conferido item a item:

| Ponto | `curadoria-extracao` | `curadoria-temas` | Código |
|---|---|---|---|
| limiar de `sugerido` | `>= 0.5` | `≥ 0,4` | 0.4 (`consolidarCatalogoSkill`) |
| `selecionado` inicial | `true` se sugerido | `null` | sugerido **e** nível pedido; objetivo sempre |
| modelo da consolidação | `gpt-4o` | não diz | `modeloPesquisa()` = `gpt-4o` |
| falha parcial na extração | tolerada | não diz | tolerada |

## Goals / Non-Goals

**Goals**
- Uma descrição só da Etapa 2.5, e que ela case com o código.
- Escrever a regra de `selecionado` e o filtro de níveis, hoje vivos e sem spec.

**Non-Goals**
- Mudar comportamento. Zero linha de código nesta change.
- Mexer na pesquisa complementar (change `destacar-tema-duplicado`) nem na
  cobertura de temas no plano de ensino (change própria).

## Decisions

### `curadoria-extracao` é aposentada, não esvaziada

Os três requisitos dela são duplicatas. Removê-los deixaria a capability sem
nenhum requisito, e `openspec archive` recusa um spec nesse estado
(`Spec must have at least one requirement`). As saídas eram duas: aposentar, ou
guardar ali um requisito com o que só ela tem.

Escolhemos aposentar. Um arquivo que existe só para hospedar dois fatos soltos
sobre uma etapa descrita em outro lugar é a própria duplicação que esta change
veio desfazer — e foi essa duplicação que deixou o limiar 0,5 sobreviver três
meses ao lado do 0,4 que o código usa.

Por isso o `.openspec.yaml` declara `retire_capabilities: true`. É marcador
deliberado: sem ele o sync se recusa a apagar um `spec.md`, e essa recusa é
proteção, não obstáculo — apagar capability por engano é perda silenciosa.

### Os dois fatos exclusivos migram **antes**

A ordem importa. Se a remoção entrasse primeiro, o sync apagaria o arquivo e os
dois fatos corretos sumiriam junto: que a consolidação usa `gpt-4o`, e que a
falha de uma consulta não cancela as outras. Ambos são decisões de desenho com
razão própria — a consolidação é a decisão mais difícil da etapa e roda uma vez;
perder uma consulta de N custa menos que perder a etapa.

Por isso o delta de `curadoria-temas` carrega esses dois fatos, e as tarefas
mandam conferir que eles chegaram lá antes de a capability ser apagada.

### A tela marca por `selecionado`, e isso vira regra escrita

`curadoria-ui` mandava marcar por `sugerido`. O frontend marca por `selecionado`
— e está certo: `sugerido` é a recomendação do modelo, `selecionado` é a decisão
do servidor depois do filtro de níveis. Seguir `sugerido` reintroduziria na tela,
marcado, justamente o tema avançado que o filtro tinha deixado de fora num curso
básico.

O filtro "Sugeridos" tem o mesmo desvio de nome: ele separa por `selecionado`. O
nome fica (é o rótulo do botão na tela), o critério passa a estar escrito.

### Três divergências menores entram junto

Estão nos mesmos cenários que esta change já reescreve, e deixá-las seria voltar
ao arquivo depois:

1. O texto do alerta de alta frequência na spec não é o texto da tela.
2. Os dois alertas prometem "confirmar ou cancelar a desseleção"; a tela não
   oferece nada disso — a desseleção já ocorreu e se desfaz remarcando.
3. Os dois alertas dividem o mesmo elemento, então o de `origem: "objetivo"` tem
   precedência sobre o de frequência. Era comportamento não escrito.

### O que *não* foi corrigido, e por quê

`curadoria-temas` prometia "tópico sem tema = erro, nova tentativa" na
consolidação. Não existe: a rota faz uma chamada, lê o JSON e grava. Como esta
change já reescreve esse requisito inteiro, a promessa sai aqui — o cenário passa
a dizer que a cobertura é **instruída ao modelo no prompt**, que é o que ocorre.

Implementar a verificação é decisão de produto separada, com custo de chamada
extra, e está nos non-goals. Ela é irmã da cobertura de temas no plano de ensino,
que tem change própria porque lá se decidiu implementar.

## Risks / Trade-offs

- **Apagar um `spec.md` é irreversível no diretório de specs.** Mitigação: o
  arquivo continua no histórico do git, e as tarefas exigem conferir a migração
  dos dois fatos antes do sync.
- **Quem procurar `curadoria-extracao` não vai achar.** É o objetivo; o nome
  `curadoria-temas` descreve a etapa inteira.
- **Escrever a regra de `selecionado` a congela.** Se um dia o filtro de níveis
  mudar, a spec terá de mudar junto — que é precisamente o que faltou quando ele
  foi introduzido sem spec nenhuma.

## Migration Plan

Não há. Nenhum dado, nenhuma rota, nenhum arquivo de projeto é tocado.
