## 1. Botão de confirmar deixa de travar (public/app.js)

- [x] 1.1 Em `confirmarTemas()`, mover `btn.disabled = false` do `catch` para um
      bloco `finally`, mantendo no `catch` apenas a exibição da mensagem de erro.
- [x] 1.2 No handler de `change` de `.curadoria-check` em `#tbodyCatalogo`,
      reabilitar `#btnConfirmarTemas` e ocultar `#alertaCuradoria`.
- [x] 1.3 No handler de `change` de `.curadoria-nivel` em `#tbodyCatalogo`,
      reabilitar `#btnConfirmarTemas` e ocultar `#alertaCuradoria`.
- [x] 1.4 Extrair um auxiliar (`liberarConfirmacaoDeTemas()`) usado pelos dois
      handlers, com JSDoc em português explicando por que a alteração da seleção
      reabre a confirmação.
- [x] 1.5 Chamar o mesmo auxiliar quando um tema complementar é adicionado: a
      linha é inserida direto na tabela, sem passar pelos handlers de `change`,
      e acrescentar tema é a alteração de seleção "para mais" do caso de uso.

## 2. Aviso de plano de ensino desatualizado (public/app.js)

- [x] 2.1 Guardar em `temasConfirmados` o conjunto de ids selecionados no último
      `POST /api/curadoria/confirmar` bem-sucedido; iniciar em `null`.
- [x] 2.2 Em `renderizarCatalogo()`, preencher `temasConfirmados` com a seleção
      vinda do disco, para que projeto restaurado não avise sem motivo.
- [x] 2.3 Acrescentar em `public/index.html` o parágrafo de aviso na Etapa 3, ao
      lado do botão de gerar o plano de ensino, oculto por padrão.
- [x] 2.4 Em `confirmarTemas()`, comparar o conjunto confirmado agora com
      `temasConfirmados` e, havendo diferença e referência anterior, exibir o
      aviso na Etapa 3 — não na 2.5, de onde a navegação tira o usuário.
- [x] 2.5 Atualizar `temasConfirmados` após o aviso, para que a confirmação
      seguinte sem mudança não repita a mensagem.

## 3. Painel da Etapa 4 orienta pelo sinal da divergência (public/app.js)

- [x] 3.1 Em `mostrarPainelAulasNaoCabem()`, derivar do sinal de
      `obtido - esperado` a frase de contagem (sobram N / falta N).
- [x] 3.2 Trocar a frase de ação por uma condicional: retirar tema quando sobram
      aulas, acrescentar tema quando faltam.
- [x] 3.3 Condicionar a explicação sobre "temas demais para as aulas disponíveis"
      ao caso de sobra; no caso de falta, explicar que o plano de ensino cobre
      menos do que a carga horária comporta.
- [x] 3.4 Ajustar o rótulo do botão para "Ajustar temas na Etapa 2.5", que serve
      aos dois sentidos.

## 4. Testes (tests/)

- [x] 4.1 Criar `tests/unit/curadoria-confirmar-botao.test.js` cobrindo o estado
      do botão: habilitado após sucesso, após erro, ao marcar, ao desmarcar e ao
      trocar o nível; e o erro pendente limpo na alteração.
- [x] 4.2 No mesmo arquivo, cobrir o aviso de plano de ensino: seleção diferente
      avisa, troca de tema com mesmo total avisa, seleção igual não avisa,
      primeira confirmação não avisa, projeto restaurado não avisa.
- [x] 4.3 Criar `tests/unit/painel-aulas-nao-cabem.test.js` cobrindo os dois
      sentidos da divergência: sobra manda retirar, falta manda acrescentar e não
      afirma "temas demais".
- [x] 4.4 Rodar `npm test`, `npm run lint:docs` e `npm run docs`; incluir
      `docs/tutoriais/catalogo-de-prompts.md` no commit se mudar.
