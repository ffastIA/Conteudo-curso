## Why

`textSimilarity(a, b)` compara apenas as **primeiras 120 palavras** de cada
texto. Isso é razoável para o que a função foi escrita: detectar aulas
duplicadas entre si, onde a abertura já denuncia a cópia.

Mas ela virou também o **detector de "esta aula mudou"** no ciclo de melhorias —
e aí a truncagem inverte o resultado. Uma aula de 3.000 palavras cuja introdução
permaneceu igual e cujo corpo inteiro foi reescrito mede similaridade ≈ 1,00.
Para o sistema, nada mudou.

A consequência atravessa três lugares:

- `scr/ciclo_{NNN}/meta.json` registra `similaridade` por aula — números que não
  descrevem o que aconteceu.
- O evento SSE avisa "conteúdo pouco alterado — verifique se as observações
  foram aplicadas" numa aula que foi inteiramente reescrita.
- A seção `## Auditoria do Ciclo` do relatório pode declarar **"Nenhuma nova
  implementação detectada neste ciclo"** depois de um ciclo que reescreveu o
  curso.

A medida é usada para afirmar algo sobre o documento inteiro a partir de uma
amostra da sua abertura.

## What Changes

- `textSimilarity` ganha um parâmetro de limite de palavras. Nenhum chamador
  muda de comportamento por omissão — o padrão continua 120.
- Os chamadores do ciclo de melhorias passam a comparar o **texto completo**.
- O uso original (detecção de aulas duplicadas entre si) permanece truncado, que
  é onde a truncagem é adequada e barata.

## Capabilities

### Modified Capabilities

- `improvement-cycle-history`: a similaridade usada como detector de mudança
  cobre o texto inteiro da aula; a truncagem continua válida apenas para o uso
  original.

## Non-goals

- **Mudar o limiar de 90%.** Ele passa a incidir sobre uma medida honesta; se
  depois disso ele se mostrar mal calibrado, é outra decisão, tomada com dados.
- **Trocar Jaccard por outra métrica.** A medida não é o problema; a amostra é.
- **Unificar `textSimilarity` com `LIMIAR_SECAO_SUSPEITA`** ou com a verificação
  mecânica de melhorias. São checagens distintas com limiares próprios.
- Nenhuma dependência npm nova.

## Impact

- `server.js` — `textSimilarity` (parâmetro novo) e os dois ou três chamadores
- testes: um unitário da função e um de integração da Etapa 6
- Gap **G11** (Qualidade) do PROJECT.md §9 é da mesma família: avaliação sobre
  texto truncado. Aquele foi resolvido para a revisão e o score; este é o mesmo
  erro sobrevivendo no detector de mudança

## Dependência

**Esta change depende de `suite-no-modo-de-producao`.** `plans/017` declara
`Depends on: plano 015`: sem a suíte rodando no modo `secoes` que produção usa,
o teste comportamental da Etapa 6 é frágil e pode passar por acidente. A
primeira tarefa é confirmar que aquela change foi concluída.
