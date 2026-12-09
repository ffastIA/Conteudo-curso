## Context

As rotas SSE geradoras gravam na pasta do projeto com nomes de arquivo fixos
(`plano_aula{NN}.txt`, `conteudo_aula{NN}.txt`, manifestos `*_progresso.json`) e
mantêm estado na sessão in-memory (`sess.aulas`, `sess.estadoAulas`,
`sess.catalogoTemas`). Duas execuções simultâneas da mesma sessão escrevem nos
mesmos caminhos sem se enxergar.

Em 09/12/2026 isso aconteceu na Etapa 4: duas execuções com divisões diferentes
(21 e 22 aulas) escreveram nos mesmos arquivos, e o caminho `refazer=1` da
segunda apagou o manifesto e os `.txt` enquanto a primeira ainda os escrevia. O
log na tela ficou ilegível porque o cliente limpa o painel ao iniciar uma etapa:
o histórico da primeira execução sumiu enquanto os eventos dela continuavam
chegando.

A única barreira existente é o botão principal de cada etapa se desabilitar no
cliente. Não é uma trava — é uma cortesia de UI, e não cobre o botão "Refazer do
zero" nem nada que não venha daquele clique.

Vale registrar o que **não** causou o incidente: a Etapa 4 não passa
`aoReconectar` ao `streamSSE`, logo não tem reconexão automática. A segunda
execução veio de um clique.

## Goals / Non-Goals

**Goals:**

- Impossibilitar que duas gerações da mesma sessão escrevam nos mesmos arquivos.
- Recusar de forma legível, dizendo qual etapa está em curso.
- Nunca deixar uma trava presa: o servidor vem caindo, e uma etapa inutilizável
  até o próximo reinício seria um defeito pior que o original.
- Não quebrar a reconexão automática da Etapa 5.

**Non-Goals:**

- Fila de execuções.
- Trava entre sessões ou entre processos.
- Trava em rotas `POST`/`fetch` que não geram conteúdo.
- Qualquer coisa sobre a quantidade de aulas (change `aulas-cabem-na-carga-horaria`).

## Decisions

### D1 — Guarda no molde de `barrarSemProjeto`

`server.js` já tem o padrão exato: `barrarSemProjeto(sess, res)` devolve
booleano, emite `{type:'error', message}` com HTTP 200 e encerra o stream; cada
rota SSE começa com `if (barrarSemProjeto(sess, res)) return;`. A trava entra
como uma segunda guarda da mesma forma, imediatamente abaixo. Isso dá
consistência com `sse-error-contract` de graça e mantém o diff de cada rota em
uma linha.

*Alternativa descartada:* middleware global sobre `/api`. Teria de saber quais
rotas geram e quais não, repetindo a lista em outro lugar e capturando por
engano rotas de leitura como `/api/aulas` e `/api/sessao`.

### D2 — Liberação por `res.on('close')`, não por `finally`

Um `try/finally` no handler libera nos caminhos que o autor lembrou de cobrir.
`res.on('close')` dispara em **qualquer** encerramento da resposta — conclusão,
erro tratado, desconexão do cliente, exceção que escapa para
`erroNaoTratado`. É o mesmo gancho que `clientAbort` já usa no projeto, então
não é um mecanismo novo a confiar.

Isso importa particularmente agora: o servidor vem caindo por causa ainda
desconhecida. Uma trava que só se solta no `finally` certo deixaria uma etapa
morta até o reinício. Com `res.on('close')`, e com a trava vivendo apenas na
sessão em memória, o pior caso já é autolimpante.

### D3 — Tomada de posse quando o dono já está desconectado

A Etapa 5 refaz a mesma URL após uma queda (`aoReconectar`, backoff crescente,
`retomar-geracao-ui`). Existe uma janela em que a conexão antiga já morreu e o
`close` ainda não foi processado; recusar a retomada nessa janela transformaria
uma queda recuperável em falha definitiva — e o usuário receberia "etapa em
curso" sobre uma etapa que não está rodando mais.

A trava guarda, portanto, não só "ocupada" mas **quem** ocupa: o registro de
desconexão que `clientAbort` já mantém. Dono desconectado perde a posse para
quem chegar. Dono vivo mantém.

*Alternativa descartada:* timeout na trava (expira após N minutos). Escolher N é
adivinhação — a Etapa 5 de um curso grande leva muito mais que qualquer N
confortável, e um N grande não resolveria a janela da reconexão.

### D4 — Escopo de sessão, não global

O projeto é de uso local, sessão in-memory por cookie, sem autenticação (G02).
Uma trava global impediria dois cursos distintos de serem gerados em paralelo
sem necessidade: eles escrevem em pastas diferentes. O conflito é por **arquivo**,
e os arquivos pertencem à sessão.

### D5 — Recusar, não enfileirar

Enfileirar guardaria a requisição esperando, com o `EventSource` aberto e o
usuário sem saber se algo acontece. A recusa imediata é honesta e já tem forma
pronta na UI (o log de etapa mostra o evento `error`).

## Risks / Trade-offs

- **Falso positivo travando o usuário** → mitigado por D2 (liberação em qualquer
  término) e D3 (dono morto perde a posse); e a sessão em memória significa que
  reiniciar o servidor sempre destrava.
- **A mensagem de recusa confundir com erro real** → ela nomeia a etapa em curso
  e diz o que esperar; não é um "erro do servidor" genérico.
- **Doze rotas para alterar** → o diff é de uma linha por rota, mas o risco é
  esquecer alguma. A tarefa de teste cobre a lista inteira, rota a rota.
- **Interação com a reconexão da Etapa 5** → é o ponto mais delicado da change;
  tem requisito e cenário próprios no spec, e teste dedicado.

## Migration Plan

Nada a migrar: a trava é estado em memória, criada vazia a cada início do
processo. Rollback é reverter o commit.

## Open Questions

- Vale mostrar na UI, na recusa, um atalho para a etapa que está em curso (rolar
  até ela)? Melhoraria a mensagem, mas não é necessário para a correção.
