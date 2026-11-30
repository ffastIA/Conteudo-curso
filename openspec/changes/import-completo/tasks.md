## 1. Backend — Novos stages em STAGES_FIXOS

- [x] 1.1 Em `server.js`, adicionar `'revisao_qualidade'`, `'relatorio_qualidade'` e `'ppc_completo'` a `STAGES_FIXOS` com seus `sessField` e `label` corretos
- [x] 1.2 No bloco dinâmico de `sess.aulas` em `/api/importar/confirmar`, registrar `roteiro{NN}` como stage válido (mesmo padrão de `aula{NN}_conteudo`)

## 2. Backend — Sincronização do .docx no import

- [x] 2.1 Em `/api/importar/confirmar`, após `fs.writeFileSync(.txt)`, adicionar bloco `try/catch` que chama `buildDocx(sess.config, label, texto, [])` + `Packer.toBuffer` + `fs.writeFileSync(.docx)` na raiz do projeto
- [x] 2.2 Adicionar guarda para NÃO gravar `.docx` em `aula{NN}_conteudo` e `roteiroAvatar{NN}` (regex `/^(aula\d{2}_conteudo|roteiroAvatar\d{2})$/`)
- [x] 2.3 Certificar que falha no `.docx` loga o erro mas não altera a resposta `{ ok: true }`

## 3. Frontend — Botões Importar

- [x] 3.1 Em `public/index.html`, adicionar botão Importar na seção de Revisão de Qualidade chamando `abrirImportar('revisao_qualidade')`
- [x] 3.2 Adicionar botão Importar na seção de Análise de Qualidade chamando `abrirImportar('relatorio_qualidade')`
- [x] 3.3 Adicionar botão Importar na seção de PPC chamando `abrirImportar('ppc_completo')`
- [x] 3.4 Adicionar botão Importar na seção de Roteiro de Aula chamando `abrirImportar('roteiro' + idxRoteiro)` (mesma convenção do Roteiro de Avatar)

## 4. Testes

- [x] 4.1 Executar `npm test` e confirmar que todos os testes continuam verdes
- [ ] 4.2 Teste manual: importar pesquisa editada e verificar que `pesquisa.docx` foi atualizado em disco
- [ ] 4.3 Teste manual: importar plano de ensino editado e verificar `plano_de_ensino.docx` atualizado
- [ ] 4.4 Teste manual: botão Importar abre modal corretamente em Revisão de Qualidade, Análise, PPC e Roteiro de Aula
