> Passo a passo detalhado: `plans/007-melhorias-desconexao-trunca-curso.md` e
> `plans/012-import-reconstroi-sessao.md`. Este arquivo é o checklist.

## 1. Desconexão não encolhe o curso (plano 007)

- [ ] 1.1 `server.js`, `/api/aplicar-melhorias/confirmar` — identificar o trecho
      pós-laço que sobrescreve `sess.conteudo` e condicioná-lo à execução ter
      chegado ao fim
- [ ] 1.2 Teste: desconectar na aula 3 de 10 preserva as 10 aulas em
      `sess.conteudo`; as 7 não processadas continuam com o texto anterior

## 2. Import reconstrói o consolidado (plano 012)

- [ ] 2.1 `server.js`, bloco "Atualiza sessão" de `POST /api/salvar-stage` —
      reconstruir `sess.conteudo` a partir de `conteudoPorAula` após gravar a aula
- [ ] 2.2 **Não** alterar o comportamento do painel agregado da interface — a
      spec `stage-import` exige que importar uma aula não o sobrescreva
- [ ] 2.3 Teste: importar `aula03_conteudo` editada e então chamar
      `POST /api/finalizar-conteudo` produz um consolidado com o texto importado
- [ ] 2.4 O teste compara **aula a aula**, não por substring — um teste que só
      procura o texto importado passa mesmo com a ordem trocada

## 3. Verificação de que os testes pegam o bug

- [ ] 3.1 Reverter 1.1 temporariamente — o teste de 1.2 deve **falhar**
- [ ] 3.2 Reverter 2.1 temporariamente — o teste de 2.3 deve **falhar**
- [ ] 3.3 Restaurar as duas correções

## 4. Fechamento

- [ ] 4.1 `npm run lint:docs && npm run docs && npm test` verdes
- [ ] 4.2 `plans/README.md` — atualizar as linhas dos planos 007 e 012
- [ ] 4.3 Delta sincronizado e change arquivada
