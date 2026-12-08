> Esta change não tem plano em `plans/`; o diagnóstico completo está no
> `design.md` ao lado.

## 1. Funções puras (conteudo-secoes.js)

- [ ] 1.1 `orcamentoDeSaida(metaPalavras, { fator, margem, teto })` — único lugar
      que converte palavras em tokens. JSDoc em português com `@example`
- [ ] 1.2 `palavrasQueCabem(teto, fator, margem)` — a inversa
- [ ] 1.3 `cabeNoTeto(metaPalavras, teto)` — usada pela Etapa 6
- [ ] 1.4 Extrair os literais de `estimarMetaPalavrasAula:157` para constantes
      nomeadas e exportadas: `META_PALAVRAS_MAX = 6000`, `META_PALAVRAS_MIN = 800`,
      `PALAVRAS_POR_MINUTO = 30`; aceitá-las como parâmetros opcionais
- [ ] 1.5 **Não introduzir `process.env` neste módulo** — o `@module` garante
      "sem I/O, testável de forma isolada" e isso continua valendo

## 2. Derivar o orçamento (server.js)

- [ ] 2.1 Etapa 5, seção (`:4275`) — `maxTokens` derivado da meta da seção
- [ ] 2.2 Etapa 5, modo `unico` (`:4361`) — derivado da meta da aula
- [ ] 2.3 Etapa 6 (`:5746`) — derivado do tamanho do alvo da reescrita
- [ ] 2.4 Etapa 4 (`:3180`) — derivado da meta declarada na tarefa 4.2
- [ ] 2.5 `:4526` — ler `META_PALAVRAS_MAX` e `PALAVRAS_POR_MINUTO` do ambiente,
      aplicar `Math.min(pedido, palavrasQueCabem(...))`, avisar com `logger.warn`
      quando limitar, nomeando o valor aplicado. **Nunca `console.*`**
      (`tests/integration/custo-logs.test.js:191`)

## 3. Os prompts declaram limite, não alvo

- [ ] 3.1 `skills.js`, `secaoConteudoSkill` — "cerca de N palavras" vira "no
      máximo N palavras", mantendo a instrução de escrever a seção completa
- [ ] 3.2 `skills.js` + `server.js`, `aplicarMelhoriasSkill` — sinalizador que
      inclui ou omite a regra 4 (reescrita integral), decidido por `cabeNoTeto`
      **antes** de montar o prompt

## 4. Etapa 4 — medir antes de declarar

- [ ] 4.1 Contar as palavras dos `scr/plano_aula*.txt` já gerados e o consumo em
      `scr/geracao_log.json`
- [ ] 4.2 Declarar a meta em `planoAulaSkill` no percentil alto do medido
- [ ] 4.3 Se a medição mostrar que os planos já passam do que 8.000 tokens
      comportam, **isso é achado — reportar antes de seguir**

## 5. Calibração do fator

- [ ] 5.1 Script ou teste que derive tokens de saída ÷ palavras geradas sobre
      `docs/baseline/`, no padrão de calibração que `orcamento.js` já usa
- [ ] 5.2 Aviso quando o fator medido ultrapassar o configurado

## 6. Testes

- [ ] 6.1 Unitários de `orcamentoDeSaida`, `palavrasQueCabem` e `cabeNoTeto`
- [ ] 6.2 **Invariante como propriedade**: para qualquer `META_PALAVRAS_MAX` do
      ambiente — inclusive absurdo —, o teto efetivo nunca excede
      `palavrasQueCabem(...)`, e o aviso dispara quando limita
- [ ] 6.3 **Propriedade**: nenhuma combinação de duração × nível × nº de seções
      produz orçamento acima do teto do modelo
- [ ] 6.4 Integração: a Etapa 6 omite a regra 4 quando a aula não cabe
- [ ] 6.5 Verificar que 6.3 pega o bug: elevando `META_PALAVRAS_MAX` para um
      valor que não caiba, o teto efetivo continua dentro do limite

## 7. Fechamento

- [ ] 7.1 `.env.example` e `PROJECT.md` — variáveis novas, fator, margem, e qual
      botão faz o quê (`META_PALAVRAS_MAX` só age acima de ~200 min)
- [ ] 7.2 `npm run lint:docs && npm run docs && npm test` verdes
- [ ] 7.3 Delta sincronizado e change arquivada
