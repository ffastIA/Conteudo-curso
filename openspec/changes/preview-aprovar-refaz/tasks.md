## 1. Frontend — detectar aulas existentes ao aprovar preview

- [x] 1.1 Em `public/app.js`, no handler `btnAprovarPreview` (após salvar `state.previewAprovado`): verificar se `state.estadoAulas` tem pelo menos uma aula com estado `completa` ou `curta`; se sim, chamar `executarConteudo({ refazer: true })` em vez de `executarConteudo()`.

## 2. Testes

- [x] 2.1 Em `tests/integration/conteudo-secoes.test.js` (ou novo arquivo de teste de integração UI): verificar que a lógica de detecção de aulas existentes funciona — `Object.values(estadoAulas).some(e => ['completa','curta'].includes(e.estado))` retorna `true` quando há aulas completas e `false` para estadoAulas vazio.
  > Nota: a lógica de frontend pode ser coberta como unit test isolado (extraindo a função) ou via comentário no teste de integração existente — não requer teste E2E com browser.

## 3. Spec — sync delta para main spec

- [x] 3.1 Atualizar `openspec/specs/aula-preview/spec.md` com os dois novos scenarios: "Aprovação com aulas existentes força regeneração completa" e "Aprovação sem aulas existentes usa geração normal".

## 4. Verificação

- [x] 4.1 Rodar `npm test` — todos os testes devem ficar verdes.
- [x] 4.2 Rodar `npm run lint:docs` — sem avisos.
- [x] 4.3 Rodar `npm run docs` — catálogo regenerado.
