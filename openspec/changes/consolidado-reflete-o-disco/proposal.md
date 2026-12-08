## Why

O conteúdo consolidado em memória (`sess.conteudo`) é a fonte do
`conteudo_final.docx` e do export da Etapa 5 — o que o usuário leva embora. Dois
caminhos o deixam divergir do que está em disco, e nenhum avisa.

**1. A desconexão na Etapa 6 encolhe o curso.**
`GET /api/aplicar-melhorias/confirmar` reescreve o curso aula a aula. O laço
interrompe corretamente quando o cliente desconecta — mas logo depois do laço o
código sobrescreve o curso inteiro em memória com **apenas as aulas que deram
tempo de rodar**. Fechar a aba na aula 3 de 10 deixa `sess.conteudo` com 3 aulas.

A partir daí nada repara: `restoreConteudoPorAula` retorna cedo porque o campo
já está preenchido. As outras 7 aulas continuam em disco, intactas, e o
consolidado em memória segue com 3 — até alguém recarregar o projeto e não
entender o que aconteceu.

**2. Reimportar uma aula editada não reconstrói o consolidado.**
O usuário pode editar uma aula fora do sistema e reimportá-la. O import grava o
`.txt`, regenera o `.docx` e atualiza `sess.conteudoPorAula[i].texto` — e para
por aí. `sess.conteudo` não é reconstruído, e é dele que saem o
`conteudo_final.docx` (`POST /api/finalizar-conteudo`) e o export da Etapa 5.

Resultado: o usuário edita, reimporta, vê a aula atualizada na tela, gera o
entregável final — e recebe a versão antiga.

Os dois casos têm a mesma raiz: **o consolidado em memória é tratado como
autoritativo quando o disco é que é.**

## What Changes

- A desconexão durante o ciclo de melhorias deixa de sobrescrever
  `sess.conteudo` com o resultado parcial.
- A importação de uma aula passa a reconstruir o consolidado a partir de
  `conteudoPorAula`, de modo que o entregável final reflita o que foi importado.

## Capabilities

### Modified Capabilities

- `improvement-application-cycle`: a desconexão no meio do ciclo preserva o
  curso completo em vez de reduzi-lo às aulas processadas.
- `stage-import`: confirmar a importação de uma aula reconstrói o consolidado,
  não só o arquivo e o item da lista.

## Non-goals

- **Retomar o ciclo de melhorias de onde parou.** A aula interrompida é refeita
  inteira numa próxima execução; esta change só impede a perda do que já estava
  pronto.
- **Mudar o painel agregado da interface.** A spec `stage-import` já determina
  que a importação de uma aula não sobrescreva a visão agregada na tela; isso
  continua valendo e não é afetado.
- `restoreConteudoPorAula` — a função está correta; o defeito é o estado que ela
  encontra já preenchido.
- Nenhuma dependência npm nova.

## Impact

- `server.js` — o trecho pós-laço de `/api/aplicar-melhorias/confirmar` e o
  bloco "Atualiza sessão" de `POST /api/salvar-stage`
- `tests/integration/avaliacao-integral.test.js` e o teste de integração do
  import — casos novos
- Gap **G04** (Persistência) do PROJECT.md §9: a sessão deve ser reconstruível
  do disco, e hoje a memória diverge dele silenciosamente
