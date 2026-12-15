## 1. Apagar o corte residual

- [x] 1.1 `skills.js`: remover `truncateAula` (conferir antes que não há chamada nem export)

## 2. Fechar o caminho de volta

- [x] 2.1 `tests/integration/avaliacao-integral.test.js`: a varredura estática passa a ler `skills.js` além de `server.js`
- [x] 2.2 Teste: nenhuma função de truncamento de aula existe em nenhum dos dois arquivos

## 3. Specs

- [x] 3.1 Delta `quality-certification` REMOVED "Controle de tokens na análise de cursos extensos"
- [x] 3.2 Delta `quality-certification` MODIFIED: conteúdo inteiro no prompt, remetendo a `full-content-evaluation`
- [x] 3.3 Delta `quality-certification`: "Pipeline incompleto" passa a descrever o evento `error` com a mensagem real

## 4. Verificação

- [x] 4.1 `openspec validate --all` sem erros
- [x] 4.2 `npm run lint:docs` sem avisos e `npm run docs` atualizado
- [x] 4.3 `npm test` verde
- [x] 4.4 Sabotagem: devolver `truncateAula` a `skills.js` derruba o teste ampliado
