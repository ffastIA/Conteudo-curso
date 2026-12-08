## 1. Fatores de nível

- [x] 1.1 `conteudo-secoes.js` — `FATORES_NIVEL` nomeado, documentado e exportado
- [x] 1.2 `estimarMetaPalavrasAula` aceita `fatoresNivel`, **mesclando** sobre os padrões
- [x] 1.3 `server.js` — `fatoresNivelDoAmbiente()` lendo as três variáveis

## 2. Piso e fator de expansão

- [x] 2.1 `server.js` — `META_PALAVRAS_MIN` lido do ambiente e repassado
- [x] 2.2 `server.js` — `FATOR_EXPANSAO_REESCRITA` lido do ambiente

## 3. Verificação

- [x] 3.1 Padrões preservados: 90 min avançado = 3105; 60 min básico = 1620
- [x] 3.2 Mescla funciona: definir só o avançado não altera o básico
- [x] 3.3 Testes cobrindo as três variáveis novas

## 4. Documentação

- [x] 4.1 `.env.example` — as cinco variáveis novas
- [x] 4.2 `PROJECT.md §3.4` — tabela atualizada
- [x] 4.3 `npm run lint:docs && npm run docs && npm test` verdes
