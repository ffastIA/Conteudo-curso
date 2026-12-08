> Passo a passo detalhado: `plans/007-melhorias-desconexao-trunca-curso.md` e
> `plans/012-import-reconstroi-sessao.md`. Este arquivo é o checklist.

## 1. Desconexão não encolhe o curso (plano 007)

- [x] 1.1 `server.js`, `/api/aplicar-melhorias/confirmar` — identificar o trecho
      pós-laço que sobrescreve `sess.conteudo` e condicioná-lo à execução ter
      chegado ao fim
- [x] 1.2 Teste: desconectar na aula 3 de 10 preserva as 10 aulas em
      `sess.conteudo`; as 7 não processadas continuam com o texto anterior

## 2. Import reconstrói o consolidado (plano 012)

- [x] 2.1 `server.js`, bloco "Atualiza sessão" de `POST /api/salvar-stage` —
      reconstruir `sess.conteudo` a partir de `conteudoPorAula` após gravar a aula
- [x] 2.2 **Não** alterar o comportamento do painel agregado da interface — a
      spec `stage-import` exige que importar uma aula não o sobrescreva
- [x] 2.3 Teste: importar `aula03_conteudo` editada e então chamar
      `POST /api/finalizar-conteudo` produz um consolidado com o texto importado
- [x] 2.4 O teste compara **aula a aula**, não por substring — um teste que só
      procura o texto importado passa mesmo com a ordem trocada

## 3. Verificação de que os testes pegam o bug

- [x] 3.1 Reverter 1.1 temporariamente — o teste de 1.2 deve **falhar**
- [x] 3.2 Reverter 2.1 temporariamente — o teste de 2.3 deve **falhar**
- [x] 3.3 Restaurar as duas correções

## 4. Fechamento

- [x] 4.1 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 4.2 `plans/README.md` — atualizar as linhas dos planos 007 e 012
- [x] 4.3 Delta sincronizado e change arquivada

## Notas da execução (2026-12-07)

- **O helper `consolidarConteudoDasAulas` foi extraído.** A montagem do
  consolidado estava escrita inline no `restoreConteudoPorAula`; duplicá-la no
  import seria repetir o erro que a change conserta. Agora os dois chamam a
  mesma função, e o formato não pode divergir.
- **O teste da desconexão (007) é ESTRUTURAL, não comportamental.** O mock da
  OpenAI resolve sem I/O real, então o laço das 3 aulas termina antes de a
  desconexão do socket propagar — forçá-la no meio não é determinístico. Mesma
  limitação já registrada em `tests/integration/reconexao-sse.test.js:133-136` e
  em `tests/integration/sse.test.js`, e mesma saída.
  A primeira versão desse teste ancorava na primeira `if (client.disconnected)`
  da rota e **passava mesmo com a guarda movida para depois da atribuição** — o
  bug exato. Foi reancorada na mensagem de log da guarda certa, e agora falha
  quando a ordem é invertida.
- O teste do import (012) é comportamental e compara **aula a aula** (ordem,
  títulos e corpo), não por substring: procurar só o texto importado passaria
  com a ordem trocada ou uma aula faltando.
