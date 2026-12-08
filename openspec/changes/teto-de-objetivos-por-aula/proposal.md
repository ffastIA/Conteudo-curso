# Teto de objetivos por aula

## Why

O dimensionamento do material passou a ser **por objetivo de aprendizagem**: cada
objetivo pede `PALAVRAS_MAX_POR_OBJETIVO` inteiro, e o total da aula é
consequência de quantos objetivos ela tem. Com o padrão de 6.000, 12 objetivos
autorizam ~78.000 palavras numa única aula.

O freio para isso já existia — `MAX_SECOES = 12`, constante privada de
`conteudo-secoes.js` — mas em três sentidos errados:

1. **Invisível.** Não exportada, ausente do `.env.example`, não mencionada em
   nenhum prompt. Um limite que ninguém pode ver nem ajustar.
2. **Conta a coisa errada.** Conta seções, não objetivos. Síntese e quadro
   sinótico são seções sem serem objetivos de aprendizagem, então uma aula de 12
   objetivos soma 14 seções e é recusada por um limite de 12.
3. **Falha mal.** Ao ser atingido, `parseRoteiroAula` devolve `null`, a
   retentativa reenvia **o mesmo prompt** sem dizer ao modelo o que houve, e a
   segunda recusa rebaixa a aula ao modo de passada única — justamente o modo
   que a geração por seções substituiu. O aviso ao usuário diz apenas "o roteiro
   das seções veio inválido": não nomeia a causa nem o que ajustar.

O projeto já sabe fazer a retentativa guiada: `planLessonsSkill` recebe
`correcao` e diz ao modelo quantas aulas ele declarou contra quantas são
exigidas. O padrão existe e não foi aplicado ao roteiro.

## What Changes

- Novo parâmetro `MAX_OBJETIVOS_POR_AULA` (padrão **12**, que preserva o
  comportamento de hoje), contando só seções de `tipo === 'conteudo'`.
- Guarda de sanidade separada e **não configurável** (`MAX_SECOES_ABSOLUTO`, 20)
  para resposta degenerada do modelo.
- O limite passa a ser **dito ao modelo** no roteiro, e a retentativa informa
  quantos objetivos vieram e manda agrupar — não descartar.
- O aviso de desistência nomeia a causa, o número e o parâmetro.
- Corrige texto obsoleto em `roteiroAulaSkill`, que ainda apresentava a meta como
  sendo "no total, distribuídas pelas seções" depois que ela virou por objetivo.

## Impact

- Specs: `sectioned-lesson-generation`
- Código: `conteudo-secoes.js`, `skills.js`, `server.js`
- Configuração: `.env.example`, `PROJECT.md §3.4`
- **Não** muda o comportamento entregue com a configuração padrão: 12 continua
  sendo o teto efetivo. A mudança é estrutural.
- **Não** é proteção contra truncamento: a invariante do orçamento é por chamada
  e cada seção é uma chamada — vale igual com 2 ou com 12 objetivos.
