## Context

Cinco defeitos independentes no caminho do preview produzem o mesmo sintoma
visível. A cadeia observada pelo usuário foi: preview da aula 7 → disjuntor
disparou → novo clique gerou a aula 1 sem popup.

Ordem causal (do gatilho ao sintoma):

1. `server.js:4367` replaneja `sess.aulas` sempre que o tamanho difere de
   `numAulasEsperado`, e `planLessons` é não-determinístico → a lista encolhe
   entre o `GET /api/aulas` do modal e o `GET /api/conteudo` do SSE.
2. `server.js:4401` descarta um `aulaIdx` fora do intervalo e usa `0` → gera a
   aula 1 em silêncio.
3. `server.js:4595` retorna antes de `server.js:4609` → o disjuntor fica
   pendente após o preview e trava todas as execuções seguintes.
4. `public/orcamento.js` não fecha o overlay após a decisão → o painel cobre a
   Etapa 5.
5. `public/app.js:1229` trata lista vazia como "uma aula" → sem popup, aula 1.
   `server.js:1699` é o que pode esvaziar a lista no disco.

## Goals / Non-Goals

**Goals**
- Nenhuma dessas falhas pode degradar em silêncio: ou funciona, ou emite erro.
- O índice escolhido no modal vale até o fim da requisição.
- Um preview não pode deixar estado que bloqueie a geração completa.

**Non-Goals**
- Mudar gatilhos ou limites do disjuntor.
- Mudar quando o preview é exigido (`precisaPreview`).
- Persistir arquivos no modo preview.

## Decisions

### Decisão 1 — índice inválido emite `error` em vez de cair para 0

Alternativa descartada: *clamp* para a última aula. Clamp continua entregando
uma aula diferente da escolhida sem o usuário saber — é a mesma classe de
defeito. Erro explícito é o único resultado que o usuário consegue interpretar
("a lista mudou, escolha de novo").

O fallback para `0` fica **apenas** quando `aulaIdx` não foi enviado, para não
quebrar `executarPreview()` sem argumento nem o contrato já especificado
("Preview é gerado sem persistir arquivos" usa `?preview=1` puro).

### Decisão 2 — `>=` em vez de `===` na reutilização do plano

```js
// antes
let aulas = (sess.aulas && sess.aulas.length === numAulasEsperado) ? sess.aulas : await planLessons(...)
// depois
let aulas = (sess.aulas?.length >= numAulasEsperado) ? sess.aulas : await planLessons(...)
```

Coerente com o comentário já existente em `server.js:4370-4372` ("Não corta
quando retorna mais — a fórmula é estimativa mínima"). A expansão mecânica das
linhas 4373-4386 continua cobrindo o caso `<`. Efeito colateral positivo:
elimina uma chamada de LLM por requisição em projetos com aulas extras.

Em preview, replanejar é sempre errado (mudaria a lista que o modal mostrou),
então o preview nunca chama `planLessons`: sem plano, responde `error`.

### Decisão 3 — limpar o disjuntor só no sucesso do preview

Limpar também no `catch` quebraria o diálogo de decisão: `POST /api/orcamento`
(`orcamento.js:988`) recusa a decisão com "Não há disparo do disjuntor
aguardando decisão" quando `uso.disjuntor` é nulo. Portanto o reset entra no
bloco `if (preview)` de sucesso, espelhando `server.js:4609`.

### Decisão 4 — fechar o overlay dentro de `decidirDisjuntor`/`decidirPausaOrcamento`

`confirmarEstimativa` já faz isso (linhas 408-411). As duas outras funções
retornam a promessa sem aguardá-la, e `app.js:329` chama `decidir()` sem
`await` — ninguém fecha. A correção é local: aguardar a promessa dentro da
própria função e esconder os dois elementos antes de retornar.

### Decisão 5 — `aulas.length === 1` e aviso em lista vazia

`<= 1` junta dois casos diferentes. Passa a ser:
- `length === 1` → segue direto, sem modal (comportamento especificado);
- `length === 0` → avisa e aborta, sem chamar `onSelect`.

O `catch` do `fetch` deixa de ser silencioso; a lista vazia resultante cai no
segundo caso.

## Risks / Trade-offs

- **Risco:** com `>=`, um projeto cujo `carga`/`duracao` mudou para mais aulas
  continua replanejando (`length < esperado`) — correto, é o caso que *deve*
  replanejar. Mudança para menos aulas mantém o plano maior, o que é o
  comportamento já documentado.
- **Risco:** o erro de índice inválido é um novo caminho de `error` no SSE de
  preview. Mitigado pela capability `sse-error-contract`, que já prevê `error`
  como evento terminal.
- **Trade-off:** não há migração de `uso.json` para disjuntores já pendentes de
  previews anteriores; o usuário resolve pelo diálogo normal uma única vez.

## Migration Plan

Nenhuma migração de dados. Todas as mudanças são de comportamento em tempo de
execução e entram em vigor no próximo `node server.js`.
