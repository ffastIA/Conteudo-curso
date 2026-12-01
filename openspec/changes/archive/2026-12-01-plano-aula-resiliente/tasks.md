## 1. Loop resiliente em /api/plano-aula (server.js)

- [x] 1.1 Envolver a chamada a `gerarComContinuacao` (~linha 3965) em try/catch por aula: em caso de erro, logar com `logger.error`, enviar evento SSE `progress` de aviso (⚠️ Aula N falhou) e usar `continue` para prosseguir; tratar `client.disconnected` com `break`
- [x] 1.2 Adicionar verificação de completude antes de `persistStage` (~linha 3973): usar `aulas.some((_, i) => !fs.existsSync(arquivoAula(i)))` para detectar aulas faltando
- [x] 1.3 Quando todas as aulas estão prontas: chamar `persistStage`, apagar manifesto e arquivos individuais, enviar `done` sem campo extra (comportamento atual mantido)
- [x] 1.4 Quando há aulas faltando: NÃO chamar `persistStage`, preservar manifesto e arquivos individuais em disco, enviar `done` com `incompleto: true`

## 2. Testes

- [x] 2.1 Adicionar teste unitário/integração em `/api/plano-aula`: mock de `gerarComContinuacao` que falha na 2ª de 3 aulas → verificar que a 3ª aula é gerada e `done` é emitido com `incompleto: true`
- [x] 2.2 Verificar que na retomada (segunda execução com arquivo da aula 2 ausente) apenas a aula 2 é regerada e o consolidado é gravado normalmente
- [x] 2.3 Rodar `npm test` e confirmar 923 testes passando (924 após o novo teste de retomada)
