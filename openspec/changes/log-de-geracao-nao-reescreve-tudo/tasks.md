# Tarefas

## 1. Gravação em JSON Lines (`server.js`)
- [x] 1.1 `anexarGeracaoLog` grava uma entrada compacta por linha em `geracao_log.jsonl` com `fs.appendFileSync`.
- [x] 1.2 Manter o comportamento de nunca interromper a geração (o `try/catch` que já existe).
- [x] 1.3 Poda ocasional por tamanho do arquivo, não por chamada, preservando o teto de entradas.

## 2. Leitura compatível
- [x] 2.1 Função de leitura que aceita `.jsonl` quando existe e `.json` como alternativa, ignorando linha corrompida sem derrubar o resto.
- [x] 2.2 `scripts/gerar-baseline.js` e `scripts/calibrar-fator-tokens.js` passam a usá-la.
- [x] 2.3 Conferir que `docs/baseline/capcut/geracao_log.json` segue sendo lido sem conversão.

## 3. Achado lateral
- [x] 3.1 Verificar se a escrita atômica limpa o `.tmp-*` quando falha (há um `uso.json.tmp-40868` órfão em disco); corrigir se não limpar.

## 4. Testes
- [x] 4.1 Append não relê o arquivo: N entradas gravadas sem reler o histórico.
- [x] 4.2 Custo por entrada não cresce com o histórico (comparar com log grande e pequeno).
- [x] 4.3 Leitura aceita os dois formatos, inclusive o baseline versionado.
- [x] 4.4 Linha corrompida no `.jsonl` não derruba a leitura das demais.
- [x] 4.5 A poda respeita o teto e não roda a cada escrita.
- [x] 4.6 Sabotagem de cada garantia.
- [x] 4.7 `npm test`, `npm run lint:docs`, `npm run docs`, `openspec validate --all`.
