# Design

## Como detectar `node --watch`

Medido nesta máquina (Node 22, Windows): sob `node --watch`, o processo filho
tem `process.execArgv === []`. **O argumento não é visível de dentro.** O que o
Node define é a variável de ambiente `WATCH_REPORT_DEPENDENCIES`.

```
$ node --watch chk.js
{"execArgv":[],"watchEnv":["WATCH_REPORT_DEPENDENCIES"]}
```

Decisão: detectar por essa variável, e **tratar a ausência como "não dá para
saber", liberando**. `WATCH_REPORT_DEPENDENCIES` é mecanismo interno do Node,
não API pública: pode mudar de nome numa versão futura. Com a ausência
liberando, o pior caso de um Node futuro é voltar ao comportamento de hoje —
nunca uma recusa falsa que trave quem não está sob watch.

A escotilha `PERMITIR_GERACAO_SOB_WATCH=1` existe pelo mesmo motivo: uma guarda
sem saída vira cela, e quem souber o risco (projeto fora de pasta sincronizada,
curso curto) continua podendo gerar.

## Por que recusar só as rotas geradoras

A morte no meio só é cara onde há geração: a sessão SSE some, o usuário vê
"Erro de conexão com o servidor", e no Windows o filho morre sem sinal e sem
evento `exit` — não escreve em `falhas.log`, então a queda parece um crash sem
rastro. Ler config, listar projetos e servir a UI não perdem nada num reinício.
Recusar tudo transformaria `npm run dev` em inútil; recusar só a geração
preserva o modo de desenvolvimento de tela, que é para o que ele serve.

A guarda entra ao lado do `barrarSemProjeto` que já abre cada rota SSE geradora
— mesmo formato, mesma posição, mesmo contrato (`true` = barrada, o handler
retorna).

## Por que `semProjeto` aditivo em `/api/aulas`, e não `barrarSemProjetoJson`

`barrarSemProjetoJson` responde **400**. Dois consumidores quebrariam sem ganho:

- `buscarEstadoAulas` (`public/app.js`) consome a mesma rota só pelo
  `estadoAulas`, com `catch` silencioso — um 400 viraria degradação muda;
- `tests/integration/conteudo-secoes.test.js` fixa `aulas: []` com `200` para
  sessão vazia.

Manter `200` com `aulas: []` e **acrescentar** `semProjeto: true` dá ao cliente
exatamente a informação que faltava, sem mexer no contrato de quem já consome.

## Por que reagir, e não consultar

`verificarSessao()` roda em `focus`/`visibilitychange`. O incidente aconteceu
sem o usuário sair da janela, então o banner nunca acendeu. A correção **não** é
passar a consultar `/api/sessao` de tempos em tempos — polling é proibido
(PROJECT.md §8) — e sim reagir ao `semProjeto` que a resposta já carrega, no
momento em que a falta de projeto realmente estorva alguma coisa.

## Onde guardar a pasta do projeto

No `localStorage` do navegador, não no servidor.

O servidor gravar um ponteiro para "último projeto aberto" significaria
escrever um caminho pessoal em disco — e reatar sessões que o usuário talvez
não quisesse reatar. No `localStorage` o caminho fica na máquina de quem já o
digitou, some com a limpeza do navegador, e não entra em arquivo versionado.

Sem pasta guardada o botão simplesmente não aparece: o banner volta a ser o
texto de hoje, que continua correto.

## Alternativas descartadas

- **Persistir sessões em disco.** Resolveria sem clique nenhum, mas muda a
  arquitetura ("sessão em memória, projeto em disco") e cria questões de ciclo
  de vida que este incidente não justifica.
- **Reconstruir a lista do `plano_de_aula.txt`.** Os cabeçalhos `# Aula N:`
  estão lá, mas isso só cobre `projeto.json` sem `aulas` — não este incidente,
  em que a sessão não sabe sequer a pasta.
- **Bloquear `#btnPrevisualizar` sem a Etapa 4.** Trata o sintoma de um botão
  só; a mensagem certa serve a todos os caminhos.
