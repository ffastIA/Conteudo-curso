## 1. Conferência mecânica

- [x] 1.1 `server.js`: `semAcentoMinusculo` e `termoAparece`, com o porquê da borda não alfanumérica
- [x] 1.2 `server.js`: `temasNaoCobertos(textoPlano, temas)` por nome e sinônimos, com o limite declarado no JSDoc
- [x] 1.3 `server.js`: exportar `temasNaoCobertos` para teste

## 2. Uma nova tentativa

- [x] 2.1 `skills.js`: `planoEnsinoSkill` aceita `temasFaltantes` e monta o bloco que nomeia o que faltou
- [x] 2.2 `server.js`: na rota, conferir depois do stream; faltando tema, avisar e refazer uma vez (não streaming)
- [x] 2.3 `server.js`: a segunda versão só substitui a primeira se não deixar mais temas de fora
- [x] 2.4 `server.js`: faltando ainda, `warning` + `logger.warn` nomeando os temas, e o plano é entregue

## 3. Specs

- [x] 3.1 Delta `plano-ensino-estruturado` MODIFIED: conferência, uma tentativa, aviso; sai o "sem regeneração automática — Jaccard só é informativo"
- [x] 3.2 Delta `curadoria-temas` MODIFIED: cobertura por nome e sinônimos, sem `id` por módulo

## 4. Testes

- [x] 4.1 `tests/unit/`: casamento de `temasNaoCobertos` — nome, sinônimo, borda ("JS" não casa em "JSON"), acento, texto vazio
- [x] 4.2 `tests/integration/`: plano que cobre tudo não faz chamada extra
- [x] 4.3 `tests/integration/`: plano que deixa tema de fora refaz uma vez e entrega a segunda versão
- [x] 4.4 `tests/integration/`: plano que não cobre nem na segunda avisa, entrega e não faz terceira chamada
- [x] 4.5 `tests/integration/`: segunda versão pior que a primeira é descartada
- [x] 4.6 Teste: o prompt da segunda tentativa nomeia os temas que faltaram
- [x] 4.7 Sabotagens: tirar a guarda do "não pior" (cai 4.5); permitir duas tentativas (cai 4.4); conferir por substring (cai 4.1)

## 5. Verificação

- [x] 5.1 `openspec validate --all` sem erros
- [x] 5.2 `npm run lint:docs` sem avisos e `npm run docs` atualizado
- [x] 5.3 `npm test` verde
- [ ] 5.4 **Em curso real**: gerar plano de ensino com um tema aprovado que a ementa não nomeie e conferir no log se a segunda tentativa cobriu
