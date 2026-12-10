# Design

## Por que a ordem importa mais do que parece

As duas guardas respondem a perguntas diferentes:

- `barrarSemProjeto` — "esta sessão sabe de que curso estamos falando?"
- `barrarSobWatch` — "este processo vai sobreviver aos próximos minutos?"

Quando as duas são verdadeiras ao mesmo tempo, elas não são independentes: sob
recarga automática a sessão vazia é **efeito** do processo que acabou de morrer.
Responder à primeira pergunta devolve um diagnóstico verdadeiro e inútil — o
projeto realmente não está na sessão, e recarregá-lo realmente resolve, por
alguns segundos, até o próximo toque de arquivo.

Por isso a guarda do watch passa a ser a primeira de cada rota, e recusa
**mesmo sem projeto na sessão**. O custo aceito: numa sessão nova sob
`npm run dev`, quem nunca configurou nada ouve falar do watch antes de ouvir
falar da Etapa 1. É o que se quer — enquanto o watch estiver ligado, configurar
a Etapa 1 também não vai durar.

Onde a ordem foi parar errada: ancorei a guarda em `barrarEtapaEmCurso`, para
que ficasse colada à trava de exclusividade, sem notar que `barrarSemProjeto`
já abria a rota algumas linhas acima. `/api/conteudo` escapou por acidente — ela
não usa `barrarSemProjeto`, e por isso já estava correta.

## A mensagem precisa cobrir o passo seguinte

A recusa manda parar o servidor e subir com `node server.js`. Parar o servidor
apaga a sessão: foi exatamente o que aconteceu em seguida, e o usuário caiu na
outra mensagem. Uma instrução que produz o próximo erro está incompleta.

A mensagem passa a dizer que o projeto precisará ser recarregado, que o aviso no
topo da página faz isso em um clique, e que nada se perde em disco.

## Faixa fixa, e não rolagem automática nem controle duplicado

Três formas de levar a recuperação até os olhos do usuário:

- **Rolar a página sozinha** quando o aviso acende — tira a pessoa do lugar em
  que estava trabalhando sem pedir licença, e no meio de uma leitura é agressivo.
- **Repetir o botão no painel de log** — fica onde o olho está, mas passa a
  haver dois controles para a mesma ação, que podem divergir.
- **`position: sticky`** no aviso que já existe — ele cola no topo da janela
  enquanto estiver aceso, em qualquer rolagem e em todas as etapas.

A terceira ganha por reusar o elemento e o botão existentes e não mexer na
posição de leitura. Funciona porque não há `overflow` em `html`, `body` nem
`.main`: a página rola na janela, então a colagem é relativa a ela.

## O que isto NÃO resolve

O aviso de sessão perdida ainda pode acender sob watch, por `GET /api/aulas`,
que é rota de leitura e não passa pela guarda. O caminho que ele oferece
continua funcionando — recarregar projeto é permitido sob watch —, e com a
ordem corrigida as rotas geradoras passam a dar a mensagem do watch de qualquer
modo. Suprimir o aviso nesse caso exigiria o cliente saber do watch, o que não
vale a complexidade.
