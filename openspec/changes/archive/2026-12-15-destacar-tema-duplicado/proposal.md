## Why

Pedir um tema que já está no catálogo é o erro mais fácil de cometer na
curadoria: a tabela tem dezenas de linhas, e o usuário digita o nome de memória.
Duas specs dizem coisas diferentes sobre o que acontece então:

- `curadoria-temas` manda **destacar a linha existente** em vez de criar duplicata.
- `curadoria-ui` manda **recusar** com evento `error` carregando `status: 409`.

O código recusa com 409 — e não destaca nada. A tela escreve "⚠️ Tema já existe
no catálogo" num rótulo acima do campo, e o usuário fica com a tarefa de achar,
numa tabela longa, o tema que ele acabou de pedir. A informação de que a busca
custaria nada existe; a de **onde** está o tema, não.

As duas specs não se excluem: recusar é o comportamento do servidor (não gastar
uma pesquisa web para devolver duplicata), destacar é o da tela. Decidido em
15/12/2026: as duas coisas.

Junto sai uma duplicação interna de `curadoria-temas`. Ela tem **dois** cenários
para a mesma busca complementar: "Nova pesquisa focada", que manda pesquisar
*"como ensinar \<tema>"*, e "Nova pesquisa focada no conteúdo", que manda
pesquisar o conteúdo. O código pede conteúdo, aplicações práticas e referências —
e tem de ser isso mesmo: o eixo `didatica` existe para as consultas sobre ensino,
e um tema que falta no catálogo falta como assunto, não como método.

## What Changes

- Ao receber o 409, a tela **rola até a linha do tema existente e a realça** por
  alguns segundos, além da mensagem que já exibe.
- `curadoria-temas` e `curadoria-ui` passam a descrever a mesma coisa: recusa
  `status: 409` nomeando o tema **e** realce da linha.
- O cenário "Nova pesquisa focada" (o de "como ensinar") é removido: duplicava a
  mesma busca com o eixo errado.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `curadoria-temas`: a deduplicação da pesquisa complementar passa a ser recusa
  409 com realce na tela, e a busca tem um cenário só, o de conteúdo.
- `curadoria-ui`: o tratamento do 409 inclui localizar, rolar até e realçar a
  linha do tema existente.

## Impact

- `public/app.js`: o ramo `msg.status === 409` do handler da pesquisa
  complementar.
- `public/style.css`: uma classe de realce.
- Nada no servidor: `sseError(..., { status: 409, tema: duplicata })` já manda o
  tema inteiro, com `id`. O dado para achar a linha sempre esteve chegando.
- Sem rota nova, sem dependência nova, sem chamada paga a mais.

## Non-goals

- **Mudar a deduplicação em si.** Quem decide se o tema é duplicata continua
  sendo o servidor, com a comparação de nomes e sinônimos que já faz.
- **Oferecer "adicionar mesmo assim".** Criar duplicata deliberada é outra
  decisão, e nenhuma spec a pede.
- **Realçar em outras recusas.** Só a de duplicata aponta para uma linha
  existente; as demais não têm o que destacar.
