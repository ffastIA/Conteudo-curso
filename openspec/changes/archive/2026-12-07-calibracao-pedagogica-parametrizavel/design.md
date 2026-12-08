## Decisão: mesclar, não substituir

`fatoresNivel` é um objeto, e um objeto parcial vindo do ambiente poderia zerar
os níveis não mencionados. A função mescla sobre os padrões:

```js
const f = { ...FATORES_NIVEL, ...fatoresNivel };
```

Definir só `FATOR_NIVEL_AVANCADO` ajusta o avançado e deixa básico e padrão como
estão. O contrário — exigir os três sempre — transformaria um ajuste pequeno
numa chance de errar os outros dois em silêncio.

## Decisão: por que estes três e não todos os números do módulo

`PESO_SINTESE` (0,5), `MAX_SECOES` (12) e `FATOR_MINIMO` (0,8) continuam fixos.
Não é esquecimento: eles descrevem **o desenho da geração por seções** — quanto
a síntese pesa em relação às demais, quantas seções o roteiro pode ter, a partir
de quanto uma seção é considerada curta. Mudá-los por ambiente alteraria a
estrutura do material, não a sua calibração.

Os três desta change são de outra natureza: densidade por nível, piso de
tamanho e expectativa de crescimento numa reescrita. São parâmetros de ajuste,
e é por isso que alguém quereria mexer neles sem recompilar nada.

O critério, para a próxima vez: **se o número responde "quão grande", é
parâmetro; se responde "de que forma", é desenho.**

## Decisão: o fator de expansão é um botão de comportamento, não só um número

`FATOR_EXPANSAO_REESCRITA` entra na conta que decide se o prompt da Etapa 6
autoriza reescrever a aula inteira. Subir o valor torna a autorização mais rara
e o patch por seção mais frequente — ou seja, é um botão que muda o que o modelo
recebe, não apenas um teto.

Isso o torna mais importante de expor, não menos: é justamente o tipo de ajuste
que alguém vai querer fazer depois de observar o comportamento em produção, e
que hoje exigiria editar o `server.js`.
