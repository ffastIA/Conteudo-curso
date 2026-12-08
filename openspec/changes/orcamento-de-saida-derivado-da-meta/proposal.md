## Why

O truncamento de conteúdo é por **tokens**, e sua causa é estrutural: em nenhum
dos quatro pontos de geração existe relação entre **o tamanho pedido** e **o
orçamento reservado**.

O tamanho-alvo da aula é derivado em `conteudo-secoes.js:153-157`
(`minutos × 30 × fator(nível)`, limitado a [800, 6.000] palavras). O número de
seções vem de `roteiroAulaSkill`, que manda "uma seção para CADA objetivo de
aprendizagem, mais uma Síntese" — ou seja, dos objetivos da aula. O teto de
tokens, por sua vez, é um número fixo escolhido à parte. Ninguém confere se um
cabe no outro.

| Chamada | Teto | Tamanho pedido | Relação |
|---|---|---|---|
| Etapa 5, seção (`server.js:4275`) | `SECAO_MAX_TOKENS` 4.000 fixo | meta da seção | **nenhuma** |
| Etapa 5, modo `unico` (`:4361`) | `MAX_TOKENS_AULA` 16.000 | meta da aula | nenhuma |
| Etapa 4, plano de aula (`:3180`) | `PLANO_AULA_MAX_TOKENS` 8.000 | **nenhum tamanho declarado** | nenhuma |
| Etapa 6, melhorias (`:5746`) | `MAX_TOKENS_AULA` 16.000 | patch por seção — ou a aula inteira, pela escapatória | nenhuma |

Uma aula de 180 min com 2 objetivos gera 3 seções para 5.400 palavras: ~2.160
palavras por seção. Isso ocupa ~3.888 tokens contra um teto de 4.000 — folga de
**3%**. Estoura por desenho, não por azar.

A redação do pedido piora: `secaoConteudoSkill` diz "Meta: cerca de N palavras.
Escreva a seção COMPLETA, sem interrompê-la" — "cerca de" não é limite, e "não
interrompa" empurra o modelo a seguir adiante.

E a spec atual **manda que seja assim**: o requisito
*"Teto uniforme de tokens de saída por aula"* de `content-generation` determina
que todas as gerações usem `max_tokens = MAX_TOKENS_AULA`. A uniformidade é
exatamente o defeito — ela dá 3% de folga à seção grande e 100% à pequena.

## What Changes

- **O `max_tokens` passa a ser derivado do tamanho declarado no pedido**:
  `min(teto_do_modelo, ceil(metaPalavras × fator × margem))`, com fator ≈ 1,8
  token/palavra e margem 1,25. A folga vira 25% em todas as chamadas, grandes e
  pequenas.
- **A meta vira limite superior no prompt**: "no máximo N palavras" em vez de
  "cerca de N".
- **A escapatória da Etapa 6 passa a ser condicional**: o servidor calcula antes
  da chamada se a aula inteira cabe; se não couber, monta o prompt **sem** a
  autorização de reescrita integral, obrigando o patch por seção.
- **A Etapa 4 passa a declarar tamanho**, calibrado no que os planos já produzem
  hoje — o produto não muda; o que passa a existir é a relação.
- **Os literais de `estimarMetaPalavrasAula` viram constantes nomeadas e
  parâmetros**, configuráveis por ambiente no `server.js`, com o teto efetivo
  sempre limitado ao que cabe (`Math.min`). O módulo `conteudo-secoes.js`
  continua puro — ele não lê `process.env`.
- **O fator é calibrado com dados reais** (`scr/geracao_log.json`,
  `docs/baseline/`), não chutado.

## Capabilities

### Modified Capabilities

- `content-generation`: o teto uniforme por aula é substituído por orçamento
  derivado da meta declarada.
- `sectioned-lesson-generation`: a meta por seção passa a ser limite superior, e
  o teto da chamada deriva dela.
- `improvement-application-cycle`: a reescrita integral só é autorizada quando
  couber no orçamento.
- `model-configuration`: teto do modelo, fator, margem, `META_PALAVRAS_MAX` e
  `PALAVRAS_POR_MINUTO` passam a ser configuráveis, com os valores atuais como
  padrão.

## Non-goals

- **Subdividir seções.** Com o teto efetivo limitado ao que cabe, nenhuma seção
  pode pedir mais do que o modelo entrega — subdividir deixa de ser necessário
  por construção.
- **Mudar os valores padrão.** 6.000 continua 6.000 e 30 continua 30. A change
  nomeia, parametriza e protege.
- **Alterar o tamanho-alvo da aula** (`minutos × 30 × fator`). É decisão
  pedagógica; mudá-la altera todo curso novo.
- `MAX_CONTINUACOES_CONTEUDO` e `MAX_CONTINUACOES_MELHORIA`. São recuperação
  depois do corte, não orçamento — revisar depois de medir, não antes.
- **Garantir que o modelo obedeça ao limite.** Isso não existe. Ver "o que é
  garantido" no design.

## Impact

- `conteudo-secoes.js` — funções puras novas; literais viram constantes
  exportadas e parâmetros opcionais. **Sem `process.env`** (o `@module` garante
  "sem I/O, testável de forma isolada")
- `server.js` — os quatro pontos de chamada; `:4526` aplica o `Math.min` e avisa
- `skills.js` — `secaoConteudoSkill`, `planoAulaSkill`, `aplicarMelhoriasSkill`
- `.env.example`, `PROJECT.md`
- Gap **G05** (Confiabilidade) do PROJECT.md §9
