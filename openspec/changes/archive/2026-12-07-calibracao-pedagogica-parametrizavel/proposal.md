## Why

A change `orcamento-de-saida-derivado-da-meta` tirou do hardcode os números que
dimensionam o orçamento de saída. Deixou três para trás — e dois deles **dentro
da própria função que estava sendo limpa**:

- **Os multiplicadores de nível (`0.9` básico, `1.15` avançado)** continuaram
  literais inline em `estimarMetaPalavrasAula`, na mesma expressão de onde o
  `30` e o `6000` haviam sido extraídos. É calibração pedagógica escondida no
  meio de um ternário.
- **`META_PALAVRAS_MIN` (800)** virou constante nomeada e parâmetro da função,
  mas o `server.js` nunca o lê do ambiente — na prática continuou fixo.
- **`FATOR_EXPANSAO_REESCRITA` (1.3)** foi nomeado mas não parametrizado. É ele
  que decide se a Etapa 6 autoriza a reescrita integral da aula ou obriga o
  patch por seção — um botão com consequência direta no comportamento.

O efeito prático é que quem quiser ajustar a densidade do material por nível, ou
o piso de uma aula curta, precisa editar código — exatamente o que a change
anterior se propôs a resolver.

## What Changes

- Os multiplicadores de nível viram `FATORES_NIVEL`, exportados e aceitos como
  parâmetro; o `server.js` os lê de `FATOR_NIVEL_BASICO`, `FATOR_NIVEL_AVANCADO`
  e `FATOR_NIVEL_PADRAO`. O objeto recebido é **mesclado** sobre os padrões:
  definir um nível não zera os outros.
- `META_PALAVRAS_MIN` passa a ser lido de `META_PALAVRAS_MIN`.
- `FATOR_EXPANSAO_REESCRITA` passa a ser lido de `FATOR_EXPANSAO_REESCRITA`.

Nenhum valor padrão muda.

## Capabilities

### Modified Capabilities

- `model-configuration`: a lista do que é configurável por ambiente passa a
  incluir a calibração pedagógica por nível, o piso de palavras por aula e o
  fator de expansão da reescrita.

## Non-goals

- **Mudar qualquer padrão.** 0,9 continua 0,9; 800 continua 800; 1,3 continua 1,3.
- **Parametrizar `PESO_SINTESE`, `MAX_SECOES` e `FATOR_MINIMO`.** São do desenho
  da geração por seções, não da calibração de tamanho, e nenhuma evidência
  sugere que alguém queira ajustá-los por ambiente.
- Ler `process.env` em `conteudo-secoes.js`. O `@module` promete "sem I/O,
  testável de forma isolada" — quem lê o ambiente continua sendo o `server.js`.

## Impact

- `conteudo-secoes.js` — `FATORES_NIVEL` (nova constante exportada) e um
  parâmetro novo em `estimarMetaPalavrasAula`
- `server.js` — `fatoresNivelDoAmbiente()` e duas leituras novas
- `.env.example`, `PROJECT.md §3.4`
