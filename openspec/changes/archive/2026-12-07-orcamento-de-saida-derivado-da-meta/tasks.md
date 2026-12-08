> Esta change não tem plano em `plans/`; o diagnóstico completo está no
> `design.md` ao lado.

## 1. Funções puras (conteudo-secoes.js)

- [x] 1.1 `orcamentoDeSaida(metaPalavras, { fator, margem, teto })` — único lugar
      que converte palavras em tokens. JSDoc em português com `@example`
- [x] 1.2 `palavrasQueCabem(teto, fator, margem)` — a inversa
- [x] 1.3 `cabeNoTeto(metaPalavras, teto)` — usada pela Etapa 6
- [x] 1.4 Extrair os literais de `estimarMetaPalavrasAula:157` para constantes
      nomeadas e exportadas: `META_PALAVRAS_MAX = 6000`, `META_PALAVRAS_MIN = 800`,
      `PALAVRAS_POR_MINUTO = 30`; aceitá-las como parâmetros opcionais
- [x] 1.5 **Não introduzir `process.env` neste módulo** — o `@module` garante
      "sem I/O, testável de forma isolada" e isso continua valendo

## 2. Derivar o orçamento (server.js)

- [x] 2.1 Etapa 5, seção (`:4275`) — `maxTokens` derivado da meta da seção
- [x] 2.2 Etapa 5, modo `unico` (`:4361`) — derivado da meta da aula
- [x] 2.3 Etapa 6 (`:5746`) — derivado do tamanho do alvo da reescrita
- [x] 2.4 Etapa 4 (`:3180`) — derivado da meta declarada na tarefa 4.2
- [x] 2.5 `:4526` — ler `META_PALAVRAS_MAX` e `PALAVRAS_POR_MINUTO` do ambiente,
      aplicar `Math.min(pedido, palavrasQueCabem(...))`, avisar com `logger.warn`
      quando limitar, nomeando o valor aplicado. **Nunca `console.*`**
      (`tests/integration/custo-logs.test.js:191`)

## 3. Os prompts declaram limite, não alvo

- [x] 3.1 `skills.js`, `secaoConteudoSkill` — "cerca de N palavras" vira "no
      máximo N palavras", mantendo a instrução de escrever a seção completa
- [x] 3.2 `skills.js` + `server.js`, `aplicarMelhoriasSkill` — sinalizador que
      inclui ou omite a regra 4 (reescrita integral), decidido por `cabeNoTeto`
      **antes** de montar o prompt

## 4. Etapa 4 — medir antes de declarar

- [x] 4.1 Contar as palavras dos `scr/plano_aula*.txt` já gerados e o consumo em
      `scr/geracao_log.json`
- [x] 4.2 Declarar a meta em `planoAulaSkill` no percentil alto do medido
- [x] 4.3 Se a medição mostrar que os planos já passam do que 8.000 tokens
      comportam, **isso é achado — reportar antes de seguir**

## 5. Calibração do fator

- [x] 5.1 Script ou teste que derive tokens de saída ÷ palavras geradas sobre
      `docs/baseline/`, no padrão de calibração que `orcamento.js` já usa
- [x] 5.2 Aviso quando o fator medido ultrapassar o configurado

## 6. Testes

- [x] 6.1 Unitários de `orcamentoDeSaida`, `palavrasQueCabem` e `cabeNoTeto`
- [x] 6.2 **Invariante como propriedade**: para qualquer `META_PALAVRAS_MAX` do
      ambiente — inclusive absurdo —, o teto efetivo nunca excede
      `palavrasQueCabem(...)`, e o aviso dispara quando limita
- [x] 6.3 **Propriedade**: nenhuma combinação de duração × nível × nº de seções
      produz orçamento acima do teto do modelo
- [x] 6.4 Integração: a Etapa 6 omite a regra 4 quando a aula não cabe
- [x] 6.5 Verificar que 6.3 pega o bug: elevando `META_PALAVRAS_MAX` para um
      valor que não caiba, o teto efetivo continua dentro do limite

## 7. Fechamento

- [x] 7.1 `.env.example` e `PROJECT.md` — variáveis novas, fator, margem, e qual
      botão faz o quê (`META_PALAVRAS_MAX` só age acima de ~200 min)
- [x] 7.2 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 7.3 Delta sincronizado e change arquivada

## Resultado da medição (2026-12-07)

Medido em `docs/baseline/capcut/`, com `node scripts/calibrar-fator-tokens.js`:

- **Fator real: 1,547 token/palavra**, contra 1,8 configurado. O padrão é
  conservador em 16%, então a margem efetiva é ~1,45 e não 1,25. Errar para cima
  é o lado seguro, e o script avisa se o medido passar o configurado.
- **Etapa 4: os planos ocuparam 879, 902 e 1002 tokens** contra um teto de
  8.000 — ~8x de folga. Confirma a ressalva do design: ali o truncamento é raro.

### Decisão tomada a partir da medição: a Etapa 4 declara a meta, mas não aperta o teto

Derivar o orçamento da meta daria ~2.700 tokens, contra os 8.000 de hoje —
**apertar 3x um orçamento que nunca truncou, com base em três amostras**. Isso
trocaria um problema inexistente por um risco não medido.

A invariante da change é "orçamento ≥ pedido × fator × margem". Um teto **maior**
não a viola: a fórmula dá o mínimo seguro, não o valor exato. Então a Etapa 4
ganha a meta declarada (que é o ganho real — a relação passa a existir e a ser
verificável) e mantém o teto generoso, com teste garantindo que a folga continua
válida.

## Notas da execução

- **`SECAO_MAX_TOKENS` deixou de existir.** Todas as chamadas da Etapa 5 derivam
  da meta, inclusive a expansão de seção curta, que usa a mesma meta da seção.
- **A passada única (`unico`) também deriva**, quando recebe a meta; sem ela cai
  no teto do modelo, preservando o comportamento de chamadores legados.
- **Um teste de assertiva antiga foi reescrito, não relaxado.**
  `conteudo-secoes.test.js` exigia `max_tokens === 4000` — a descrição do teto
  fixo. Passou a exigir o orçamento derivado de cada meta, e a afirmar a
  proporção: a síntese, que pede metade das palavras, recebe metade do
  orçamento. Com teto fixo as três seções receberiam o mesmo.
- **O teste de pureza do módulo tropeçava no próprio JSDoc.** A frase "este
  módulo não lê `process.env`" fazia a busca crua acusar violação; passou a
  olhar o código com os comentários removidos.
- **`PROJECT.md`: a seção nova entrou como §3.4, depois do mapa de arquivos.**
  Numerá-la como §3.3 empurraria o mapa para §3.4, e a skill `finalizar-mudanca`
  instrui atualizar a contagem de endpoints em "§2.1 e §3.3" — a renumeração
  deixaria essa instrução apontando para o lugar errado.
