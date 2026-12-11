## 1. A faixa da meta

- [x] 1.1 `conteudo-secoes.js`: criar `faixaDaMeta(meta)` → `{ piso, teto }` ao lado de `FATOR_MINIMO`, com JSDoc explicando por que o piso sai da mesma constante que reprova a seção curta
- [x] 1.2 `conteudo-secoes.js`: exportar `faixaDaMeta`

## 2. O prompt pede o que a verificação cobra

- [x] 2.1 `skills.js` — `secaoConteudoSkill`: trocar "NO MÁXIMO N palavras" pela faixa, com o piso apresentado como obrigatório e o teto mantido como limite da resposta
- [x] 2.2 `skills.js` — `roteiroAulaSkill`: trocar "Meta aproximada de N palavras" pela faixa por seção de objetivo
- [x] 2.3 Conferir que `orcamentoDeSaida` continua recebendo o **teto**, nunca o piso

## 3. O número volta para a faixa medida

- [x] 3.1 `conteudo-secoes.js`: `PALAVRAS_MAX_POR_OBJETIVO` de 6000 para 1500, com a medição registrada ao lado (n=68, mediana 1.234, p10 1.053, `gpt-4o-mini`, 10/12/2026) e o caminho de recalibração
- [x] 3.2 `.env.example`: atualizar o valor comentado e o texto que descreve a aritmética da meta
- [x] 3.3 `.env` local (não versionado): `PALAVRAS_MAX_POR_OBJETIVO=1500`

## 4. Meta inalcançável é denunciada

- [x] 4.1 `server.js`: ao fechar a aula, se metade ou mais das seções voltou curta, emitir `warning` SSE e `logger.warn` nomeando `PALAVRAS_MAX_POR_OBJETIVO`
- [x] 4.2 `server.js`: usar `avisarUmaVez` para o aviso sair uma vez por geração, não por aula

## 5. Documentação

- [x] 5.1 `PROJECT.md`: registrar que a meta da seção é faixa (piso e teto) e que o piso é o mesmo da verificação de completude

## 6. Testes

- [x] 6.1 `tests/unit/`: arquivo novo com bloco `@module`, no padrão de recorte de fonte já usado nos testes de UI
- [x] 6.2 Teste: `faixaDaMeta` devolve piso = `FATOR_MINIMO` × teto, e mexer no fator move os dois juntos
- [x] 6.3 Teste: o prompt da seção cita piso e teto, e o piso é igual ao mínimo que `verificarCompletude` exige para aquela meta
- [x] 6.4 Teste: o prompt do roteiro cita a faixa por seção de objetivo
- [x] 6.5 Teste: o teto padrão cabe na entrega medida — o piso resultante não excede a mediana registrada
- [x] 6.6 Teste: `orcamentoDeSaida` continua derivado do teto (o piso não dimensiona a chamada)
- [x] 6.7 Teste: o aviso de meta desalinhada dispara com metade das seções curtas, não dispara abaixo disso e sai uma vez só
- [x] 6.8 Ajustar os testes existentes que fixam o texto "NO MÁXIMO"
- [x] 6.9 Sabotagens: voltar "NO MÁXIMO" sozinho (cai 6.3); piso com constante própria (cai 6.2); padrão de volta a 6000 (cai 6.5); orçamento derivado do piso (cai 6.6)

## 8. Correção após medir o curso gerado (11/12/2026)

- [x] 8.1 `conteudo-secoes.js`: `prosaEntreguePorChamada(exemplos)` e as constantes medidas (`PALAVRAS_ENTREGUES_POR_CHAMADA`, `PALAVRAS_POR_ARTEFATO_ENTREGUE`)
- [x] 8.2 `conteudo-secoes.js`: `PALAVRAS_MAX_POR_OBJETIVO` de 1500 para 1200 (total medido por chamada), com a medição corrigida registrada
- [x] 8.3 `orcamento-etapa5.js`: o limite medido entra em `metaMaxPorObjetivo`, com aviso único quando limita
- [x] 8.4 `conteudo-secoes.js`: `metasPorSecao` aceita `baseConsolidacao`; peso de 0,5 para 0,75
- [x] 8.5 `server.js`: calcula a base com zero exemplos e propaga por `gerarAulaPorSecoes`
- [x] 8.6 `.env` e `.env.example`: 1200
- [x] 8.7 Testes do desconto de artefato, da base da consolidação e do aviso de limite
- [x] 8.8 Sabotagens: tirar o limite medido; ignorar `baseConsolidacao`; voltar o peso a 0,5
- [x] 8.9 Redimensionar as fixtures de síntese escritas para o peso de 0,5

## 7. Fechamento

- [x] 7.1 `npm run lint:docs` sem avisos
- [x] 7.2 `npm run docs` e `docs/tutoriais/catalogo-de-prompts.md` no commit
- [x] 7.3 `npm test` verde
- [x] 7.4 `openspec validate --all`
- [x] 7.5 Medição em curso real: gerar uma aula em `?preview=1` e anotar as palavras por seção
- [x] 7.6 Comparar com a mediana atual (1.234) e registrar o par no `design.md`
- [ ] 7.7 Conferir no log que a taxa de expansão caiu dos 85% medidos em 10/12
