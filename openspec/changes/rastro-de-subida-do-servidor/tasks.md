## 1. Linha de subida (`server.js`)

- [ ] 1.1 Em `server.js`, acrescentar a escrita da linha de subida (data/hora + PID) pelo caminho já existente de `registrarFalhaFatal`/`arquivoDeFalhas`, com rótulo visualmente distinto de um rastro de exceção
- [ ] 1.2 Posicionar a escrita dentro de `require.main === module` e **antes** de `servidor.listen`, para que uma subida que falhe por porta ocupada também deixe marca
- [ ] 1.3 Garantir que a falha de escrita na subida não propague nem impeça o servidor de subir (mesma tolerância já aplicada ao registro de falha)
- [ ] 1.4 Conferir que a linha de subida NÃO é emitida quando `server.js` é apenas importado (nos testes), para não sujar o arquivo a cada suíte

## 2. Documentação

- [ ] 2.1 JSDoc em português na função ou no trecho novo, explicando por que a marca é na subida e não no encerramento
- [ ] 2.2 Registrar em `.env.example`, junto de `ARQUIVO_FALHAS`, que o arquivo passa a receber linha de subida em operação normal
- [ ] 2.3 Rodar `npm run lint:docs` e `npm run docs`, incluindo `docs/tutoriais/catalogo-de-prompts.md` no commit

## 3. Testes

- [ ] 3.1 `tests/unit/falha-fatal.test.js` — a subida acrescenta ao arquivo uma linha com PID, distinguível de um rastro de exceção
- [ ] 3.2 `tests/unit/falha-fatal.test.js` — subida com o arquivo inacessível (caminho que é diretório) não lança e não impede o servidor de subir
- [ ] 3.3 `tests/unit/falha-fatal.test.js` — importar `server.js` sem executá-lo como processo principal não escreve linha de subida
- [ ] 3.4 `tests/unit/falha-fatal.test.js` — sequência subida → exceção → subida fica legível: as asserções cobrem a ordem e a distinção entre os dois tipos de linha
- [ ] 3.5 `npm test` verde (suíte inteira) e `npm run test:coverage` acima do gate de 70%
