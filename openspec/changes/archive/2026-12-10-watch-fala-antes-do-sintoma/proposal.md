# A guarda do watch fala antes do sintoma

## Why

A guarda contra `node --watch` entrou no ar e funcionou: o clique em "Gerar
plano de todas as aulas" foi recusado com a explicação certa. Cinquenta e nove
segundos depois, o mesmo clique deu outra mensagem:

> Projeto não configurado nesta sessão — o servidor pode ter sido reiniciado e
> a sessão vive só em memória. Carregue o projeto antes de gerar.

O `falhas.log`, com o marcador `sob=watch` que a mesma mudança acrescentou,
mostra que o servidor **nunca** saiu do `--watch`: entre os dois cliques houve
dois reinícios, e o segundo apagou a sessão onze segundos antes do erro.

No segundo clique as duas condições valiam ao mesmo tempo, e a rota anunciou a
errada. Sob recarga automática a perda de sessão é **consequência** do watch;
anunciá-la primeiro manda o usuário recarregar o projeto, remédio que não gruda
porque o próximo toque de arquivo o derruba de novo.

O segundo defeito é da saída que a mudança anterior construiu: o aviso de
sessão perdida, com o botão "Recarregar projeto", é o primeiro elemento da
página, acima da barra de etapas. Quem está na Etapa 4 está rolado para longe
dele. O aviso acendeu onde ninguém estava olhando — e acender fora da vista não
é avisar.

## What Changes

- A guarda de recarga automática passa a ser a **primeira** de cada rota
  geradora, antes da verificação de projeto, e recusa mesmo com a sessão vazia.
- A recusa passa a dizer o que o reinício vai custar: a sessão se perde e o
  projeto precisa ser recarregado — nada se perde em disco.
- O aviso de sessão perdida gruda no topo da janela enquanto estiver aceso, em
  vez de ficar onde a rolagem o deixou.

## Non-goals

- **Mexer no `npm run dev` ou retirá-lo.** Decidido antes que a guarda bastaria;
  o modo de recarga segue servindo ao desenvolvimento de tela.
- **Suprimir o aviso de sessão perdida quando o servidor está sob watch.** Com a
  ordem corrigida ele deixa de acender pelas rotas geradoras; `GET /api/aulas`
  ainda pode acendê-lo, e o caminho que ele oferece continua funcionando.
- **Persistir sessões em disco.** A sessão seguir em memória é o pressuposto
  desta mudança, não um problema que ela se propõe a resolver.

## Impact

- Specs: `guarda-de-recarga-automatica`, `session-persistence`.
- Código: `server.js` (ordem das guardas e mensagem), `public/index.html`.
- Nenhuma dependência nova. Nenhuma rota nova.
