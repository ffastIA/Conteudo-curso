## Context

A Etapa 3 é a porta por onde um tema aprovado entra no curso ou desaparece dele.
O plano de ensino é a referência oficial das Etapas 4 e 5: tema que não entra no
plano não entra no plano de aula nem no conteúdo.

O prompt já pede: "Os seguintes temas foram validados pela curadoria e DEVEM
aparecer em ao menos um módulo". Pedir não é conferir.

## Goals / Non-Goals

**Goals**
- Nenhum tema aprovado sai do curso em silêncio.
- Uma tentativa de consertar, com o que faltou dito ao modelo.
- Custo limitado e previsível: no máximo uma chamada extra.

**Non-Goals**
- Mudar o formato do plano para carregar `ids` por módulo.
- Garantir que o plano *ensine* o tema — só que o nomeie.
- Mais de uma nova tentativa.

## Decisions

### A conferência é por nome e sinônimos, porque por `id` é impossível

`curadoria-temas` prometia que "cada módulo lista os `ids` dos temas que cobre".
Nunca foi implementado, e não é por descuido: `planoEnsinoSkill` monta o bloco de
temas com nome, sinônimos e nível — nunca com `id` —, e a resposta é um documento
em prosa, sem campo estruturado nenhum.

Havia duas saídas: mudar o formato do plano para declarar os `ids`, ou conferir o
que existe. Mudar o formato mexeria no documento que o usuário leva embora e no
que as Etapas 4 e 5 leem — mudança maior que o defeito. Conferimos o texto.

### Casamento delimitado, não substring

`termoAparece` exige borda não alfanumérica dos dois lados. Sem isso o tema "JS"
se daria por coberto dentro de "JSON" e "IA" dentro de "diagrama" — a conferência
passaria a aprovar qualquer coisa, que é pior que não conferir, porque dá
confiança falsa.

O hífen é borda, então "CSS-in-JS" conta como menção a "CSS". E deve contar: quem
escreveu aquilo nomeou o tema. Termo de uma letra é ignorado, por não haver como
distingui-lo de ruído.

### Uma nova tentativa, e ela não é streaming

**Uma**, porque o segundo erro do mesmo tema não é falta de insistência: é sinal
de que o tema não cabe no curso como está, e isso é decisão do usuário, não de
mais uma chamada paga.

**Não streaming**, porque o cliente já recebeu a primeira passada token a token.
`streamSSE` acumula `token` e só substitui o texto inteiro no evento `done` —
streamar a segunda emendaria um plano no outro na tela até o `done` corrigir. Como
não streamamos, o usuário vê a primeira versão, lê o aviso no log e recebe a
versão final de uma vez.

### A segunda versão só entra se não for pior

Um plano novo que cobre menos temas que o anterior não é melhor por ser mais
novo. A troca é condicionada a `temasNaoCobertos(novo) <= faltantes`, e na dúvida
fica o primeiro. Sem essa guarda, pedir a cobertura de um tema poderia custar a
cobertura de outro — exatamente o que o prompt da segunda tentativa já manda não
fazer, mas pedir não é conferir (foi o que nos trouxe aqui).

### Avisar é parte da entrega, não consolo

Faltando tema depois da segunda tentativa, o plano sai mesmo assim — bloquear a
Etapa 3 por um tema de dezenas seria pior que entregar com ressalva. Mas o aviso
vai à tela (`warning`) **e** ao log, nomeando os temas e dizendo o que fazer:
rever na Curadoria ou pedir no campo de ajustes.

Era exatamente essa a parte que faltava. `plano-ensino-estruturado` prometia "o
sistema loga aviso com o tema não coberto", e nem o log existia.

### Sem `avisarUmaVez`

O plano de ensino é gerado uma vez por requisição; não há laço em que o mesmo
aviso se repita. A deduplicação de `orcamento-etapa5.js` existe para avisos de
limite que seriam emitidos a cada seção de cada aula — aqui seria peso sem efeito.

## Risks / Trade-offs

- **Falso negativo**: o plano ensina o tema com outras palavras, sem nomeá-lo nem
  por sinônimo. Custa uma chamada extra à toa e um aviso que o usuário lê e
  descarta. Preferível ao falso positivo, que é o silêncio de hoje.
- **Falso positivo**: o nome aparece numa frase que não ensina nada ("não
  trataremos de Sass"). A conferência mecânica não distingue; o aviso some e o
  tema passa. É o limite declarado — a mesma classe de limite da verificação de
  completude de seção.
- **Uma chamada a mais** quando a conferência acusa. Medido no modelo de
  economia, é o menor dos custos do pipeline, e só paga quando há o que consertar.

## Migration Plan

Nenhuma. Plano já gerado não é reavaliado: a conferência roda na geração. Quem
quiser conferir um plano antigo regera a Etapa 3.
