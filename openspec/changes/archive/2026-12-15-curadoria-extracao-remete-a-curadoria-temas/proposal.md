## Why

A Etapa 2.5 é descrita por duas capabilities que contam a mesma história com
números diferentes. `curadoria-extracao` e `curadoria-temas` cobrem ambas a
extração de tópicos, a consolidação em catálogo e a pesquisa complementar — e,
onde discordam, é `curadoria-extracao` que está errada:

- **Limiar de sugestão.** `curadoria-extracao` sugere tema com `frequencia >= 0.5`;
  `curadoria-temas` usa `>= 0,4`, e é 0,4 o que o prompt da consolidação manda
  (`skills.js`, `consolidarCatalogoSkill`).
- **Seleção inicial.** `curadoria-extracao` diz que `selecionado` nasce `true`
  para todo tema sugerido; `curadoria-temas` diz que nasce `null`. O código faz
  uma terceira coisa, que nenhuma das duas escreve: marca o tema sugerido **só se
  o nível dele estiver entre os níveis que o usuário pediu**, e marca sempre os
  temas vindos dos objetivos.

A tela herdou a divergência: `curadoria-ui` manda marcar o checkbox por
`sugerido`, enquanto o frontend marca por `selecionado` — e é `selecionado` que
carrega a decisão do servidor. O filtro "Sugeridos" idem.

Corrigir as duas specs lado a lado perpetuaria a duplicação. `curadoria-temas` é
a descrição viva da Etapa 2.5: nasceu da change que construiu a etapa, cobre o
eixo das consultas, os objetivos na extração e o enquadramento da metodologia, e
é ela que o código segue. `curadoria-extracao` é o resto de uma proposta
anterior.

Dois fatos, porém, só existem em `curadoria-extracao` e estão **corretos**: a
consolidação usa `gpt-4o` (`modeloPesquisa()`, não o modelo de economia — e
`curadoria-temas` não nomeia modelo nenhum), e a falha de uma das N consultas não
cancela a extração das demais.

## What Changes

- Os dois fatos exclusivos de `curadoria-extracao` passam para `curadoria-temas`.
- `curadoria-temas` passa a descrever a seleção inicial como ela é: sugerido
  **e** nível entre os pedidos, com os temas dos objetivos sempre marcados.
- O filtro de níveis da consolidação (`?niveis`, padrão `basico`) ganha requisito
  próprio — hoje é regra viva sem nenhuma spec.
- `curadoria-ui` passa a falar de `selecionado` onde o código fala de
  `selecionado`, e o texto do alerta de alta frequência vira o texto real.
- `curadoria-extracao` é **aposentada**: sem requisito exclusivo, ela só repete o
  que `curadoria-temas` diz melhor.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `curadoria-temas`: ganha o modelo da consolidação, a tolerância a falha parcial
  na extração, a regra real de `selecionado` e o filtro de níveis.
- `curadoria-ui`: estado inicial do checkbox e filtro por `selecionado`; texto do
  alerta igual ao da tela.

### Removed Capabilities
- `curadoria-extracao`: duplicata de `curadoria-temas` com valores
  desatualizados. Aposentada depois de seus dois fatos exclusivos migrarem.

## Impact

- Só specs. Nenhuma linha de código muda: a mudança é escrever o que o sistema já
  faz.
- `openspec/specs/curadoria-extracao/spec.md` deixa de existir. Quem procurar a
  Etapa 2.5 passa a encontrá-la num lugar só.
- O manifesto da change declara `retire_capabilities: true` — sem ele o sync
  recusa remover o último requisito de uma capability, por desenho.

## Non-goals

- **Mudar qualquer limiar.** 0,4 fica 0,4; os 50% do alerta ao desmarcar tema de
  alta frequência ficam como estão, porque casam com o código (`>= 50`).
- **Implementar a nova tentativa por tópico órfão** que `curadoria-temas`
  promete. É defeito real, da mesma família da cobertura de temas no plano de
  ensino, e sai na change `cobertura-de-temas-no-plano-de-ensino`.
- **Tocar na deduplicação da pesquisa complementar**, que tem contradição própria
  e sai em `destacar-tema-duplicado`.
