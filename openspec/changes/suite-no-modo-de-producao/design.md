## Decisão: inverter o padrão, não remover o modo legado

A linha em `tests/setup-env.js` podia ser simplesmente apagada. Não basta: os
testes herdados que esperam uma resposta do mock por aula passariam a falhar em
bloco, e a reação natural seria recolocá-la.

O desenho é outro: o padrão da suíte passa a ser o de produção, e **cada teste
que precisar do legado declara isso em si mesmo**, com o motivo escrito ao lado.
A diferença é que o legado deixa de ser invisível. Hoje um teste novo nasce em
`unico` sem que ninguém perceba; depois, nascer em `unico` exige um ato
deliberado e documentado.

`unico` continua existindo em produção como caminho de rollback — isso não muda.

## Decisão: por teste, não por diretório ou flag global

Alternativas consideradas e descartadas:

- **Duas execuções da suíte** (uma em cada modo). Dobra o tempo de CI para
  provar duas vezes o que precisa ser provado uma vez no caminho real.
- **Separar em `tests/legado/`**. Move o problema para a estrutura de pastas e
  não diz *por que* cada teste é legado.
- **Variável no `package.json`**. Volta a ser global, só que em outro arquivo.

Declarar no próprio arquivo é o único formato em que a resposta à pergunta
"por que este teste roda no modo antigo?" fica ao lado do teste.

## Por que `server.js` não precisa mudar

`server.js:4050`:

```js
const conteudoModo = () => ((process.env.CONTEUDO_MODO || 'secoes').toLowerCase() === 'unico' ? 'unico' : 'secoes');
```

A leitura é **por chamada**, não na carga do módulo. Um teste pode alternar o
modo entre casos sem recarregar o servidor. Essa propriedade é o que torna a
change viável sem tocar em produção — e vale registrar, porque é fácil alguém
"otimizar" isso para uma constante de módulo e quebrar a suíte sem entender o
motivo.

## O que fazer quando um teste herdado falhar em `secoes`

Essa é a parte que exige julgamento, e o executor precisa de critério, não de
receita:

1. **O teste falha porque o mock devolve uma resposta e `secoes` pede várias** →
   adaptar o mock para o teste. O comportamento sob teste não mudou.
2. **O teste falha porque a asserção descreve o formato da passada única** (ex.:
   espera o texto inteiro num evento só) → reescrever a asserção para o formato
   real. É aqui que está o ganho da change.
3. **O teste falha porque o código tem um bug no caminho `secoes`** → **PARAR e
   reportar.** Não corrigir o bug dentro desta change: é achado, e provavelmente
   já tem plano (008, 010, 012, 017, 019 ou 021). Corrigir aqui misturaria uma
   change de teste com uma de produção.

O caso 3 é o resultado mais valioso possível desta change, e o que mais
facilmente seria mascarado por um executor apressado.

## Nota sobre a D7

A decisão D7 da change `2026-10-25-conteudo-completo-por-secoes` dizia:

> `CONTEUDO_MODO=unico` mantém a passada única (legado/rollback) […] o padrão é
> `secoes`. Os testes herdados de `/api/conteudo` rodam em `unico`
> (`tests/setup-env.js`).

A primeira metade continua válida. A segunda é o que esta change revoga. Changes
arquivadas não se reescrevem — mas uma nota apontando para esta revisão evita
que alguém leia a D7 daqui a um ano e reponha a linha.
