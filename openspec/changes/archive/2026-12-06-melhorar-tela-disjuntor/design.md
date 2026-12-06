## Context

O painel do disjuntor hoje mostra uma frase técnica e três controles sem
explicação, e termina pedindo reexecução manual da etapa. O usuário relatou que
não consegue decidir com o que a tela oferece: não há indicação da configuração
vigente e não existe uma ação do tipo "continue com esta aula".

A investigação mostrou que quase tudo que falta **já está disponível** no
cliente e é descartado:

- `decidirDisjuntor` faz `await atualizarOrcamento()` na primeira linha, o que
  preenche `orcamentoUI.estado` com `limites`, `perfil` e `projeto` vindos de
  `estado()` (`orcamento.js:871-908`) — e não exibe nada disso.
- O evento SSE `disjuntor` já carrega `valores = { custoUsd, estimativaUsd,
  fator }` (`orcamento.js:526-529`).
- `decidirDisjuntor` já devolve `Promise<boolean>`, mas `app.js:329` chama
  `decidir()` e ignora o retorno — a tubulação da retomada existe e está morta.

## Goals / Non-Goals

**Goals**
- Quem abre o painel entende, sem conhecer o sistema, por que parou e o que cada
  botão faz com o projeto.
- Dá para terminar a aula interrompida sem afrouxar a proteção das outras.
- Decidir é suficiente: a etapa volta sozinha.

**Non-Goals**
- Mudar gatilhos, limites padrão ou o restante do painel de orçamento.
- Criar rota nova: a decisão continua em `POST /api/orcamento`.

## Decisions

### Decisão 1 — `liberadas` espelhando `puladas`, e não um novo subsistema

`uso.puladas` já resolve o problema simétrico ("esta unidade não deve ser
gerada"). A liberação usa a mesma forma: mapa `rotulo → true` em `uso`,
helpers `unidadeLiberada` / `limparLiberada` ao lado de `unidadePulada` /
`limparPulada` (`orcamento.js:846-847`), e o mesmo ponto de verificação.

Alternativa descartada: um contador de "perdões" por unidade. Não há caso de uso
para mais de um, e um booleano mantém `uso.json` legível.

### Decisão 2 — a liberação vale para a rodada, não para sempre

`verificarUnidade` é chamada antes de **toda** chamada ao LLM dentro da unidade,
então a liberação precisa durar o resto da aula — não só uma chamada. Por outro
lado, mantê-la para sempre transformaria uma exceção pontual em configuração
permanente invisível.

Meio-termo: `uso.liberadas` é descartado nos mesmos dois pontos em que
`uso.disjuntor` já é zerado (fim da geração completa e fim do preview, em
`server.js`). Semântica para o usuário: "vale até esta rodada terminar".

### Decisão 3 — "Continuar esta aula" só para o motivo `custo`

`verificarUnidade()` avalia apenas o gatilho de custo. Oferecer o botão para
`sem_ganho`, `limite_ciclos`, `erro_repetido` ou `continuacoes` criaria um
controle que não produz efeito — pior que não ter o botão. Para esses motivos o
painel segue oferecendo `aumentar-limite`, `trocar-perfil` e `pular`, agora com
rótulos e explicações compreensíveis.

### Decisão 4 — números reais na explicação, calculados pela regra do servidor

A explicação de "Aumentar o limite" mostra o valor que passará a valer usando a
mesma regra de `orcamento.js:996` (`fatorCusto * 1.5`), lida de
`orcamentoUI.estado.limites`. Evita texto genérico ("aumenta um pouco") e evita
divergir do que o servidor fará.

### Decisão 5 — `onRetomar` opcional em `streamSSE`

Em vez de reescrever o fluxo de decisão, `streamSSE` ganha uma opção
`onRetomar`, acionada apenas quando a decisão resolve `true`:

```js
decidir().then(seguir => { if (seguir && onRetomar) onRetomar(); });
```

Só as três etapas onde o disjuntor por unidade acontece passam a opção (prévia,
conteúdo e aplicação de melhorias). As demais chamadas seguem inalteradas, e a
mensagem "execute a etapa de novo" continua correta onde não há retomada.

`executarConteudo` continua chamando `confirmarEstimativa` na retomada: ela só
abre diálogo quando a estimativa passa do saldo, e nesse caso o aviso é
desejável. `fecharAposDecisao` resolve e limpa `orcamentoUI.resolver` antes de
retornar, então não há corrida pelo mesmo overlay.

## Risks / Trade-offs

- **Risco:** a retomada automática volta a consumir créditos sem um segundo
  clique. Mitigado porque o usuário acabou de decidir explicitamente sobre custo
  no próprio painel, e "Parar por agora" existe para quem não quer seguir.
- **Risco:** `uso.json` de projetos antigos não tem `liberadas`. `carregarUso`
  faz `{ ...usoVazio(), ...lido }`, então o campo nasce vazio; os acessos usam
  `?.` como já é feito com `puladas`.
- **Trade-off:** o painel fica mais alto. Aceitável — a decisão é rara e a falta
  de contexto é justamente o problema relatado.

## Migration Plan

Nenhuma migração. `uso.json` ganha um campo novo que começa vazio; disparos já
pendentes continuam decidíveis pelas opções antigas.
