# Sessão perdida não engana mais o usuário

## Why

A Etapa 4 concluiu com as 20 aulas. Um clique em "Pré-visualizar", 54 segundos
depois, devolveu:

> Não foi possível obter a lista de aulas do projeto. Verifique se a Etapa 4
> (plano de aula) foi concluída e tente de novo.

A mensagem é falsa e o conselho é caro: manda refazer uma etapa **paga** que
tinha acabado de dar certo.

O que houve de verdade está no `falhas.log`: **47 subidas do servidor no dia**,
sete delas em 65 segundos, duas separadas por 1 segundo. Esse padrão não é
alguém reiniciando — é `node --watch` (o `npm run dev` do projeto) reagindo a
cada toque do OneDrive na pasta. As sessões vivem só em memória: o processo
morreu às 20:28:42 e levou a sessão junto.

Nada se perdeu em disco — `scr/projeto.json` tem as 20 aulas. O servidor apenas
não sabe mais em que pasta olhar, e nenhuma peça da tela soube dizer isso.

O projeto **já tem** detecção de sessão perdida (banner, `verificarSessao()`,
`GET /api/sessao`, o campo `semProjeto`). Três buracos a deixaram calada:

1. `GET /api/aulas` responde 200 com lista vazia e **sem `semProjeto`** —
   indistinguível de "a Etapa 4 ainda não rodou".
2. O modal de escolha da aula não olha `semProjeto` nem `r.ok`: trata todas as
   causas como uma só.
3. `verificarSessao()` só roda em `focus`/`visibilitychange`, e o usuário nunca
   saiu da janela.

## What Changes

- **Guarda nova**: sob supervisor de recarga automática (`node --watch`), as
  rotas SSE geradoras **recusam** iniciar, porque uma geração que dura minutos
  morre no meio ao primeiro toque de arquivo. Escotilha explícita por variável
  de ambiente. A UI e as rotas de leitura seguem funcionando.
- `GET /api/aulas` passa a sinalizar `semProjeto` quando a sessão não tem
  projeto, entrando na detecção que já existe.
- O modal da prévia distingue **três** causas hoje fundidas: sessão perdida,
  falha de comunicação e Etapa 4 ausente — e só a terceira manda rodar a Etapa 4.
- O banner de sessão perdida deixa de ser texto passivo e ganha
  **"Recarregar projeto"**, reusando a rota de carga que já existe. As 20 aulas
  voltam sem refazer nenhuma etapa paga.

## Impact

- Specs: `session-persistence`, `aula-preview`, `guarda-de-recarga-automatica`
  (nova).
- Código: `server.js`, `public/app.js`, `public/index.html`, `.env.example`.
- Nenhuma dependência nova. Nenhum caminho pessoal gravado pelo servidor: a
  pasta do projeto fica no `localStorage` do navegador do usuário.
