# Design

## Por que um controle estruturado, e não texto livre

O desenho anterior tirava a estratégia de exemplos das "Orientações ao
Instrutor" e pedia ao modelo que a traduzisse em números. Duas falhas:

- **Não é verificável.** "A cada objetivo gere um exemplo" é uma frase.
  `verificarCompletude` não tem como conferir o texto contra ela — e a spec
  `content-generation` determina que o texto livre do instrutor não seja
  reescrito nem filtrado, ou seja, é **especificado** como opaco.
- **Já falhou neste projeto.** `orientacoesRegras` existe porque a geração por
  seções remonta o prompt a cada chamada: "termine com uma dica" virava uma dica
  por seção. A solução foi regra mecânica com palavra-chave fixa.

Um controle de escopo + quantidade faz a decisão **nascer como número**. O texto
livre continua opaco, como a spec exige.

## O delimitador: `#### Exemplo N`

Cabeçalho de nível 4, dentro de `### Exemplos práticos`.

- **Contável** por regex, sem ambiguidade.
- **Agnóstico de domínio**: serve a algoritmo, receita, cláusula contratual ou
  procedimento igualmente. Contar blocos cercados (```) seria específico de
  programação — exatamente o viés que o usuário apontou.
- **Já é Markdown.** Não inventar marcador novo (`<<<EXEMPLO>>>`) enquanto um
  cabeçalho servir: menos superfície, e o `.docx` o renderiza sem trabalho extra.

## A contagem remove o artefato, não a subseção

`contarPalavrasSemExemplos` remove os blocos `#### Exemplo N` (do cabeçalho até
o próximo `####`, `###` ou `##`) e conta o resto.

Remover a subseção `### Exemplos práticos` inteira seria mais simples e estaria
**errado**: ela contém também a analogia em prosa, que hoje conta para a meta.
Com quantidade 0 nada é removido, e a escolha "0 = comportamento de hoje" fica
literalmente sem efeito sobre a contagem — propriedade que um teste fixa.

## Quem declara os exemplos

| Escopo | Quem atribui | O que a máquina valida |
|---|---|---|
| por objetivo | mecânico: toda seção `tipo === 'conteudo'` recebe N | nada |
| por aula | o modelo, no campo `exemplos` do roteiro | a soma bate com N |

Em "por objetivo" o modelo não é consultado: a distribuição é determinada, e
pedir ao modelo o que já se sabe só cria superfície para erro.

Em "por aula" a decisão é de domínio — em culinária uma receita pode servir a
dois objetivos — e cabe ao modelo, que lê os objetivos. A máquina confere a
soma. É o padrão "modelo declara, máquina verifica" que o projeto já usa, e
importa porque `server.js` registra um caso real de o modelo declarar melhorias
que nunca fez.

## O orçamento

Exemplos fora da meta de prosa ficariam fora do orçamento, e o corte cairia no
artefato, que vem por último — reintroduzindo a classe de bug que
`orcamento-de-saida-derivado-da-meta` fechou. A restrição passa a ser:

```
metaProsa + exemplos × PALAVRAS_POR_EXEMPLO  ≤  palavrasQueCabem(teto) = 7111
```

O ponto de aplicação já existe: `metaMaxPorObjetivo()` faz o `Math.min` contra
`palavrasQueCabem()` e avisa quando limita. Ganha um termo; a garantia segue
**estrutural**, não assertada.

O clamp usa a quantidade **máxima** que qualquer seção pode carregar — N, mesmo
no escopo "por aula", onde só uma seção o carregaria. Conservador de propósito:
mantém a invariante válida sem condicional e sem depender de qual seção o modelo
escolheu.

## O número que não pode ser medido

`PALAVRAS_POR_EXEMPLO` não tem medição possível hoje: a linha de base tem zero
artefatos. Qualquer valor escolhido agora seria outro número sem justificativa —
a crítica que abriu esta linha de trabalho. Valor inicial conservador de 400,
marcado no código como **não medido**, e `scripts/calibrar-fator-tokens.js`
estendido para medi-lo quando o primeiro curso rodar sob as regras novas. Errar
para cima é o lado seguro: orçamento sobrando não trunca.

## Compatibilidade

- Roteiro antigo, sem o campo `exemplos`, continua sendo aceito — projetos já
  gerados não quebram ao serem retomados.
- Config antiga, sem as duas opções, cai no padrão (por objetivo, 1).
- Conteúdo já gerado não tem `#### Exemplo N`; a verificação só cobra exemplos
  quando a seção os declara.

## Fora deste desenho

- **Julgar a qualidade do exemplo.** A verificação conta artefatos; não avalia
  se o algoritmo está correto ou se a receita funciona. Isso é da revisão humana
  da Etapa 5★, e nenhuma automação aqui muda isso.
- **O ciclo de melhorias (Etapa 6).** Ele reescreve seções e pode descartar
  exemplos declarados. Buraco real, registrado, tratado à parte.
