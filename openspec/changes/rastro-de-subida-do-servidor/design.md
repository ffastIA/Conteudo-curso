## Context

Em 08/12/2026, depois de três desaparecimentos do servidor no meio de gerações,
foi criada a rede de segurança de falhas fatais: `uncaughtException` e
`unhandledRejection` passam por `registrarFalhaFatal`, que escreve o rastro no
console e em `falhas.log`, mantendo o processo de pé. A premissa declarada no
commit era "o servidor caiu três vezes esta noite".

Em 09/12/2026 a premissa caiu. O servidor rodava sob `node --watch server.js`:
o processo que atendia a porta era **filho** do supervisor, e o supervisor o
mata e recria a cada alteração em um módulo observado. Não era queda — era
reinício.

Três medições nesta máquina (Windows 11, Node 22) sustentam o diagnóstico:

| Experimento | Resultado |
|---|---|
| Tocar arquivo lido com `readFileSync`, ou criar arquivo sem relação na mesma pasta | **não** reinicia |
| Tocar módulo `require`d | `Restarting '<entry>.js'` e novo PID |
| Filho termina por conta própria | `Failed running ... Waiting for file changes before restarting...` — **não** ressuscita |
| Filho com handlers de `SIGTERM`, `SIGINT`, `SIGHUP`, `SIGBREAK` e `exit`, morto pelo reinício | **nenhum** handler executou; só a linha de subida do filho seguinte apareceu no arquivo |

O terceiro experimento é o que fecha a lógica: um filho vivo e recém-iniciado
só pode ter vindo de uma mudança de arquivo, porque queda não gera reinício. O
quarto é o que define o escopo desta change: não existe instante em que o
processo morto possa escrever.

A rede de segurança não está errada no que faz. O que falta é o registro que
torna o silêncio dela interpretável — hoje, um `falhas.log` vazio depois de um
desaparecimento é indistinguível de uma rede que não funcionou.

## Goals / Non-Goals

**Goals:**

- Tornar um reinício visível no próprio arquivo, sem inspecionar processos do
  sistema operacional.
- Transformar o silêncio da rede em informação positiva ("morto de fora"), em
  vez de ambiguidade.
- Registrar no spec o limite real da rede, para que a próxima investigação não
  repita a inferência errada.

**Non-Goals:**

- Capturar a morte por sinal ou por supervisor — medido como impossível aqui.
- Supervisor próprio, reinício automático, healthcheck.
- Persistir sessão em disco (G04, fora daqui).
- Proibir `--watch` em código; a advertência já está em `CLAUDE.md` e
  `PROJECT.md` §7.
- Rotação do `falhas.log`.

## Decisions

### D1 — A linha de subida vai no mesmo arquivo das falhas

O valor da linha está na **justaposição**: é a vizinhança entre subidas e
rastros que diz o que aconteceu. Em arquivos separados, responder "foi reinício
ou quebra?" voltaria a exigir cruzar duas fontes por horário — exatamente o
trabalho que esta change existe para eliminar.

*Alternativa descartada:* linha só no log estruturado do `logger`. Ele respeita
`LOG_LEVEL` e vai para o console, que é justamente o que se perde na rolagem —
o problema original.

### D2 — Reusar `registrarFalhaFatal`, não criar outro caminho de escrita

A função já resolve o que importa: anexa ao arquivo de `arquivoDeFalhas()`,
aplica `logger.ocultar(...)` e engole erro de escrita sem propagar. A subida é
mais um rótulo passando pelo mesmo caminho, não um mecanismo novo a manter em
paralelo. O rótulo precisa ser visualmente distinto de um rastro de exceção,
para leitura a olho.

### D3 — Escrever na subida, não no encerramento

O encerramento é justamente o que não se consegue observar (medição 4). Marcar
a subida é o complemento exato: o fim de um processo é inferido pelo começo do
seguinte. É também o único instante garantido — todo processo que chega a
atender passou por ele.

### D4 — Antes de ouvir a porta

A linha é escrita antes de `listen`, de modo que uma subida que falhe por porta
ocupada também deixe marca. Sem isso, a tentativa frustrada seria invisível, e
"subiu e morreu na hora" se pareceria com "não subiu".

### D5 — O spec declara o que a rede NÃO cobre

Requisito que só promete costuma ser lido como garantia total. O limite entra
no texto normativo, não num comentário de código, porque foi a ausência dele
que permitiu a inferência errada de ontem — e um comentário em `server.js` não
seria lido por quem investiga a partir do spec.

## Risks / Trade-offs

- **O arquivo cresce em operação normal** → uma linha por subida; mesmo dezenas
  de reinícios por dia são alguns KB por mês. Rotação fica fora de escopo, e o
  arquivo está no `.gitignore`.
- **Ruído diluindo os rastros de exceção** → mitigado por D2: o rótulo da
  subida é distinto e a varredura por exceção continua trivial.
- **O PID ser pouco útil isolado** → ele é o que liga a linha ao processo visto
  no sistema operacional; foi exatamente o dado que fechou o diagnóstico de
  09/12.
- **A medição valer só para este ambiente** → os experimentos foram feitos em
  Windows 11 com Node 22, que é o ambiente do projeto (o seletor de pasta já é
  Windows-only por design, G09). Em outro sistema o filho pode receber sinal; a
  linha de subida continua correta, apenas haveria mais rastro disponível.

## Migration Plan

Nenhuma. O arquivo é anexado; execuções anteriores continuam legíveis. Rollback
é reverter o commit.

## Open Questions

- Vale registrar também a versão do Node e se o processo tem um pai diferente do
  shell (indício de supervisor)? Resolveria o diagnóstico de 09/12 sem nenhuma
  inspeção externa, mas aumenta o escopo; fica para quando houver um segundo
  caso que a linha simples não explique.
