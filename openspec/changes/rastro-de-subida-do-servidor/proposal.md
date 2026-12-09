## Why

A rede de segurança de falhas fatais (requisito "Falha fora de rota não derruba
o servidor", em `structured-logging`) foi desenhada sobre uma premissa que a
investigação de 09/12/2026 derrubou: a de que o servidor estava **morrendo
sozinho** durante as gerações. Ele não estava — estava sendo **reiniciado**.

O servidor rodava sob `node --watch server.js`. O processo que atende a porta é
um filho do supervisor, e o supervisor o mata e recria a cada alteração em
`server.js` ou em qualquer módulo que ele `require` — inclusive uma alteração
feita pelo OneDrive ao sincronizar a pasta do projeto, sem que ninguém tenha
editado nada.

Três fatos medidos nesta máquina (Windows, Node 22):

1. `--watch` reinicia apenas por mudança no arquivo de entrada ou em módulo
   `require`d; tocar em arquivo lido com `readFileSync`, ou criar arquivo sem
   relação na mesma pasta, não reinicia.
2. Quando o filho termina por conta própria, `--watch` **não** o ressuscita:
   imprime `Failed running ... Waiting for file changes before restarting...` e
   espera. Logo, um filho vivo e recém-iniciado prova reinício por mudança de
   arquivo, não recuperação de queda.
3. No reinício, o filho é encerrado **sem sinal e sem evento `exit`**: um
   processo com handlers de `SIGTERM`, `SIGINT`, `SIGHUP`, `SIGBREAK` e `exit`
   não executou nenhum deles. Não há instante em que ele possa escrever.

A consequência é que a rede de segurança **não pode**, por construção, deixar
rastro desse desaparecimento — e nada no sistema distingue "o processo foi morto
de fora" de "o processo quebrou e o rastro se perdeu". Foi exatamente essa
ambiguidade que fez a investigação de ontem apontar para a hipótese errada e
construir a rede para uma causa que não era a do incidente. A rede continua
certa para o que ela cobre; o que falta é o registro que torna o silêncio dela
legível.

## What Changes

- O servidor passa a registrar uma **linha de subida** no arquivo de falhas
  (`ARQUIVO_FALHAS`, por padrão `falhas.log`) a cada início de processo, com
  data/hora e PID.
- Com isso, o arquivo passa a responder sozinho a pergunta que ontem exigiu
  inspeção de processos do sistema operacional: duas linhas de subida seguidas,
  sem exceção entre elas, significam **morto de fora** (supervisor, OOM,
  encerramento da janela); subida precedida de rastro significa **quebrou
  sozinho**.
- O requisito existente em `structured-logging` passa a declarar o limite real
  da rede — morte por sinal ou por supervisor não é capturável — para que um
  `falhas.log` sem exceção seja lido como informação, e não como rede quebrada.
- Nenhuma mudança no comportamento de `uncaughtException`, de
  `unhandledRejection` ou da falha de porta.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `structured-logging`: o requisito "Falha fora de rota não derruba o servidor"
  ganha a linha de subida e a declaração explícita do que a rede não cobre.

## Impact

- `server.js`: `registrarFalhaFatal` / `arquivoDeFalhas` e o bloco de subida do
  servidor (dentro de `require.main === module`).
- `falhas.log` passa a ter conteúdo em operação normal, não só em falha. Segue
  fora do versionamento (`.gitignore`) e sob a máscara de segredos do logger.
- Nenhuma dependência npm nova, nenhuma rota, nenhum endpoint.
- Relacionado ao gap **G06** (observabilidade) do PROJECT.md §9.
- Documentação já registrada fora desta change: `CLAUDE.md` e `PROJECT.md` §7
  passaram a advertir que nenhuma geração deve rodar sob `node --watch`.

## Non-goals

- Capturar a morte por sinal ou por supervisor: foi medido que no Windows o
  filho não recebe sinal nem evento `exit`. Prometer isso seria prometer o que
  o sistema operacional não entrega.
- Supervisor próprio, reinício automático ou healthcheck.
- Persistir a sessão em disco para sobreviver ao reinício — é o gap G04, já
  reduzido por `session-persistence` e `session-auto-restore`, e fora daqui.
- Impedir o uso de `--watch`: é ferramenta legítima de desenvolvimento. O que
  se faz é documentar o risco (já feito) e tornar o reinício visível.
- Rotação ou limite de tamanho do `falhas.log`.
