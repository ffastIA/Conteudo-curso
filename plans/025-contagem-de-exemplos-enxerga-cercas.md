# Plan 025: A contagem de exemplos deixa de confundir código citado com artefato real

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- conteudo-secoes.js tests/unit/conteudo-secoes.test.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

Desde `b5091ff`, o cabeçalho `#### Exemplo N` é o delimitador mecânico de um
artefato pedagógico: é por ele que o sistema conta quantos exemplos a seção
entregou, e é por ele que a contagem de palavras separa prosa de artefato.

As duas funções que fazem isso usam uma regex sobre o texto cru e **não
enxergam cercas de código**. Um `#### Exemplo 1` escrito *dentro* de uma cerca
— porque o material está mostrando ao aluno o modelo que ele deve preencher — é
tratado como artefato de verdade.

Medido no código atual, com este texto de entrada:

```
### Conteudo
Texto.
```markdown
#### Exemplo 1
modelo que o aluno deve preencher
```
Mais texto depois da cerca.
```

- `contarExemplos` devolve **1** (deveria ser 0).
- `contarPalavrasSemExemplos` devolve **4**, de 19 palavras reais: como não há
  cabeçalho posterior fora da cerca, o bloco "de exemplo" é comido até o fim da
  entrada, levando junto a prosa que vinha depois.

Isso produz duas falhas opostas e igualmente ruins:

1. Uma seção boa é vista como tendo 4 palavras contra uma meta de ~6.000, é
   marcada `curta`, e a passada de expansão a reescreve à toa — gastando uma
   chamada à OpenAI e degradando um texto que estava certo.
2. Uma seção que declarou 1 exemplo e **não entregou nenhum** passa na
   verificação, porque o modelo citado dentro da cerca foi contado.

A probabilidade depende do domínio do curso: material sobre documentação,
Markdown, modelos de documento ou redação técnica cai nisso com naturalidade.

O código já sabe que cercas importam — `blocoDeCodigoAberto`
(`conteudo-secoes.js:501`) existe exatamente para isso. Falta aplicar o mesmo
cuidado aqui.

## Estado atual

### Arquivo envolvido

- `conteudo-secoes.js` — módulo **puro**: sem `require`, sem `process.env`, sem
  I/O, sem chamadas à OpenAI. O bloco `@module` promete isso e há um teste que
  falha se for violado (`tests/unit/orcamento-de-saida.test.js:197`).

### `conteudo-secoes.js:128-131` — a remoção dos blocos

```js
function semBlocosDeExemplo(texto) {
  // `$(?![\s\S])` é fim de ENTRADA. Um `$` simples, com a flag `m`, casaria no
  // fim da própria linha do cabeçalho e removeria só ela, deixando o corpo.
  return String(texto || '').replace(/^#{4}[ \t]*Exemplo\b[\s\S]*?(?=^#{2,4}[ \t]|$(?![\s\S]))/gim, '');
}
```

### `conteudo-secoes.js:160-163` — a contagem dos artefatos

```js
function contarExemplos(texto) {
  const m = String(texto || '').match(/^#{4}[ \t]*Exemplo\b/gim);
  return m ? m.length : 0;
}
```

### `conteudo-secoes.js:501-503` — o exemplar de detecção de cerca já existente no arquivo

```js
function blocoDeCodigoAberto(texto) {
  return ((String(texto || '').match(/^\s*```/gm)) || []).length % 2 === 1;
}
```

Note a convenção: cerca é **três crases no início da linha** (com espaço opcional
antes). Mantenha exatamente essa definição, para que as duas funções concordem
sobre o que é uma cerca.

### Quem consome estas funções

- `verificarCompletude` (mesmo arquivo) usa `contarPalavrasSemExemplos` para
  decidir `curta`, e `contarExemplos` para decidir `semExemplos`. As duas listas
  alimentam a passada de expansão no `server.js`.
- `contarPalavras` (linha 112) é a contagem base — divide por espaço em branco.
  **O texto dentro de uma cerca conta normalmente** e deve continuar contando:
  um algoritmo é conteúdo. A correção não pode mudar isso.

### Convenções do repositório a seguir

- **Comentários JSDoc em português** em toda função alterada: descrição (o quê e
  por quê), `@param`, `@returns`, `@example` quando ajudar. Os comentários atuais
  de `semBlocosDeExemplo` e `contarExemplos` explicam *por que* as decisões foram
  tomadas — preserve esse tom e atualize-os.
- Dentro de JSDoc, **nunca escreva três crases literais** — elas abrem uma cerca
  de markdown que engole as tags e quebra o `lint:docs`. A convenção do arquivo é
  escrever "três crases" por extenso; veja o comentário de `blocoDeCodigoAberto`.
- O módulo continua **puro**.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes (tudo) | `npm test` | 65 suítes, 995 testes, exit 0 |
| Testes (filtrado) | `npm test -- conteudo-secoes` | verde |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `conteudo-secoes.js`
- `tests/unit/conteudo-secoes.test.js`

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `contarPalavras` (linha 112) — a contagem base não muda. Texto dentro de cerca
  continua contando como palavra.
- `blocoDeCodigoAberto` (linha 501) — está correta para o que faz (detectar
  cerca não fechada) e é usada por outro caminho de verificação.
- Cercas com til (`~~~`), que o Markdown também aceita. O arquivo inteiro trata
  só crase; introduzir til aqui criaria divergência entre as funções. Fica
  registrado nas notas de manutenção.
- `server.js` — nenhuma mudança de assinatura sai deste plano.
- O formato `#### Exemplo N` em si, e os prompts de `skills.js` que o pedem.

## Git

- Branch: `advisor/025-contagem-enxerga-cercas`
- Commit **em português**, imperativo, no estilo do `git log`. Exemplo real:
  "Trata exemplo como artefato, com escopo e quantidade escolhidos na Etapa 5".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: escrever o teste que falha hoje

Antes de corrigir, acrescente a `tests/unit/conteudo-secoes.test.js` os casos
abaixo e **confirme que falham** contra o código atual. É regra desta base de
código verificar cada correção contra o bug revertido; aqui a ordem inversa
(teste primeiro) dá a mesma garantia de graça.

Casos obrigatórios:

1. `contarExemplos` devolve **0** para um texto cujo único `#### Exemplo 1` está
   dentro de uma cerca de três crases.
2. `contarPalavrasSemExemplos` **preserva** a prosa que vem depois de uma cerca
   que contém `#### Exemplo`. Use um texto com contagem conhecida e asserte o
   número exato, não "maior que zero".
3. O caso de regressão oposto, que já funciona e deve continuar funcionando: um
   `#### Exemplo 1` **real** (fora de cerca) contendo uma cerca de código dentro
   dele é contado como 1 artefato, e todo o seu corpo — cerca inclusive — sai da
   contagem de prosa.
4. Uma cerca **aberta e não fechada** depois de um `#### Exemplo` real: o bloco
   corre até o fim da entrada, como hoje. (Comportamento preservado, não um bug.)

**Verifique**: `npm test -- conteudo-secoes` → os casos 1 e 2 **falham**; 3 e 4
passam. Se o caso 1 ou o 2 passar antes da correção, pare: o teste não está
medindo o que diz medir.

### Passo 2: reescrever as duas funções como varredura de linhas

Troque a abordagem de regex sobre o texto inteiro por uma varredura linha a
linha que mantém o estado "dentro de cerca". Isso resolve os dois problemas de
uma vez e fica mais legível que uma regex com lookahead.

Forma alvo (adapte, mas preserve a semântica):

```js
// Percorre as linhas mantendo o estado de cerca de código (três crases no
// início da linha, a mesma definição de `blocoDeCodigoAberto`) e informa, para
// cada linha, se ela está dentro de uma cerca. É o que impede que um
// `#### Exemplo` CITADO dentro de um bloco de código seja confundido com um
// artefato real — caso corriqueiro em material sobre documentação ou modelos.
function linhasComEstadoDeCerca(texto) {
  let dentro = false;
  return String(texto || '').split('\n').map((linha) => {
    const cerca = /^\s*```/.test(linha);
    const estava = dentro;
    if (cerca) dentro = !dentro;
    return { linha, dentro: estava || cerca };
  });
}
```

Com isso:

- `contarExemplos` conta as linhas que casam `/^#{4}[ \t]*Exemplo\b/i` **e** têm
  `dentro === false`.
- `semBlocosDeExemplo` percorre as linhas; ao encontrar um cabeçalho de exemplo
  fora de cerca, entra em modo "descartando" e descarta até encontrar a próxima
  linha que casa `/^#{2,4}[ \t]/` **fora de cerca** (que é mantida) ou o fim da
  entrada. Junta de volta com `\n`.

Decida se `linhasComEstadoDeCerca` é exportada. Se não for, ela ainda precisa de
JSDoc (o `lint:docs` cobre o arquivo inteiro), mas não entra em
`module.exports`. Preferível **não exportar**: é detalhe de implementação, e a
superfície pública do módulo já é grande.

Atualize o JSDoc das duas funções: o comentário de `semBlocosDeExemplo` hoje
explica o truque `$(?![\s\S])`, que deixa de existir. Substitua por uma frase
sobre por que a varredura por linha é necessária (a cerca).

**Verifique**: `npm test -- conteudo-secoes` → os quatro casos do Passo 1 passam.

### Passo 3: conferir que nada mais regrediu

A mudança toca a contagem que decide `curta`, que por sua vez decide se a
passada de expansão roda. A suíte de integração dos exemplos é a que exercita o
padrão de produção.

**Verifique**:
- `npm test -- exemplos-artefato` → verde
- `npm test` → 65 suítes verdes, 995 + os testes novos

Se algum teste fora do escopo falhar, **não o ajuste**: é condição de PARADA.

### Passo 4: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro. Se `docs/tutoriais/catalogo-de-prompts.md`
mudou, inclua-o no commit.

## Plano de teste

Testes novos em `tests/unit/conteudo-secoes.test.js`, seguindo o padrão
estrutural dos testes de contagem que já existem nesse arquivo (texto literal
montado no próprio teste, asserção sobre número exato, comentário dizendo qual
confusão o teste impede).

Lista: os quatro casos do Passo 1, mais

5. Um texto **sem nenhuma cerca** produz exatamente o mesmo resultado em
   `contarExemplos` e `contarPalavrasSemExemplos` que antes da mudança — a
   correção não pode alterar o caminho comum. Use um texto com dois
   `#### Exemplo` reais e prosa em volta, com contagem conhecida.
6. Texto vazio, `null` e `undefined` continuam devolvendo 0 e `''` sem lançar.

Verificação: `npm test -- conteudo-secoes` → verde, com **pelo menos 6 testes a
mais**.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 1001
- [ ] `grep -n '\$(?!\[\\s\\S\])' conteudo-secoes.js` não retorna nada (a regex antiga saiu)
- [ ] `grep -n "process.env\|require(" conteudo-secoes.js` não retorna nada (o módulo continua puro)
- [ ] Este comando imprime `0` e `19`:
      `node -e "const c=require('./conteudo-secoes');const t='### Conteudo\nTexto.\n\`\`\`markdown\n#### Exemplo 1\nmodelo que o aluno deve preencher\n\`\`\`\nMais texto depois da cerca.';console.log(c.contarExemplos(t), c.contarPalavrasSemExemplos(t));"`
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- O código nos pontos de "Estado atual" não bate com os trechos citados.
- No Passo 1, o caso 1 ou o caso 2 **passar** antes da correção. Significa que
  você montou o texto de entrada de um jeito que não reproduz o bug; corrija o
  texto, não a asserção. Se mesmo assim passar, reporte.
- Um teste fora da lista "Em escopo" começar a falhar. Em particular
  `tests/integration/exemplos-artefato.test.js`: se ele quebrar, a varredura por
  linha mudou o comportamento no caminho comum, e isso é regressão, não ajuste.
- A correção parecer exigir mudar `contarPalavras` ou o `server.js`.
- Você descobrir que o material real gerado usa cercas com til (`~~~`) em vez de
  crases. Reporte em vez de estender o escopo.

## Notas de manutenção

- **O que vai interagir com isto**: qualquer mudança no formato do delimitador de
  artefato. Hoje é `#### Exemplo N`, pedido pelos prompts de `skills.js`
  (`blocoExemplos`, `secaoConteudoSkill`). Se o delimitador mudar, as duas
  funções deste plano e a varredura de cerca mudam junto.
- **O que o revisor deve olhar**: se o caso 5 (texto sem cerca nenhuma) de fato
  prova equivalência com o comportamento anterior. É o teste que impede a
  reescrita de alterar silenciosamente o caminho que 99% do material percorre.
- **Deliberadamente fora**: cercas com til, cercas indentadas de quatro espaços
  (blocos de código no estilo antigo do Markdown), e HTML inline. Nenhum deles
  aparece no material gerado hoje; tratar todos exigiria um parser de Markdown,
  e o projeto já tem um (`public/markdown.js`) cujo acoplamento ao
  `conteudo-secoes.js` quebraria a pureza do módulo.
