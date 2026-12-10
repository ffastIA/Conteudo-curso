# O log de geração deixa de reescrever tudo a cada chamada

## Why

`anexarGeracaoLog` grava uma entrada por chamada ao LLM. Para acrescentar
**uma** linha ele lê o arquivo inteiro, faz `JSON.parse`, dá um `push` e
reserializa tudo com `JSON.stringify(..., null, 2)`.

O formato é a causa: array JSON não admite append. O teto de 2000 entradas
faz o custo **saturar, não desaparecer** — passado o teto, toda chamada paga
o preço cheio, para sempre.

Medido em 09/12/2026 num log de teste saturado: 1968 entradas, 665 KB,
**16 ms para ler+parsear e 7 ms para serializar, por chamada**, mais a escrita
do arquivo inteiro.

Isso não é custo de teste, é do produto. A pasta do curso costuma viver numa
pasta sincronizada (OneDrive): cada chamada ao modelo manda 665 KB para
ressincronizar. Um curso de 40 aulas faz centenas de chamadas, e a Etapa 5
sozinha faz uma por aula.

## What Changes

- O log de geração passa a ser **JSON Lines**: uma entrada compacta por linha,
  acrescentada com append. O custo por chamada deixa de depender do histórico.
- O teto de entradas continua valendo, mas a poda deixa de ser cobrada a cada
  escrita: passa a ser ocasional, disparada pelo tamanho do arquivo.
- Os leitores aceitam os dois formatos, porque há histórico em disco e uma
  linha de base versionada no formato antigo.

## Non-goals

- **Converter o formato antigo por conta própria.** Converter ao subir mexeria,
  sem pedir, em arquivo de curso que o usuário tem em disco, e uma conversão
  interrompida deixaria o histórico truncado. Os leitores aceitam os dois.
- **Mudar os campos da entrada ou o que a UI mostra.** É mudança de como se
  grava, não do que se grava.
- **Garantir a contagem exata de entradas a cada instante.** Com a poda disparada
  por tamanho, o arquivo passa do teto entre uma poda e outra; o que fica
  garantido é que ele não passa do limiar.

## Impact

- Spec: `llm-observability`.
- Código: `server.js` (`anexarGeracaoLog`), `scripts/gerar-baseline.js`,
  `scripts/calibrar-fator-tokens.js`.
- Nenhuma dependência nova. Nenhuma rota nova. Nenhum dado perdido.
