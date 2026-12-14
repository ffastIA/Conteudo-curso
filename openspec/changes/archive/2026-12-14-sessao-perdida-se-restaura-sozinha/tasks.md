## 1. Registro dos campos editados

- [x] 1.1 `public/app.js`: criar a lista dos ids que `carregarProjetoPorPasta` repõe e o `Set` dos editados, com JSDoc explicando por que o registro existe (a restauração automática não pode apagar texto não salvo)
- [x] 1.2 `public/app.js`: um único listener delegado de `input` em `document` que marca o id editado quando ele está na lista
- [x] 1.3 `public/app.js`: esvaziar o `Set` no fim de `carregarProjetoPorPasta` (tela e disco voltaram a concordar)
- [x] 1.4 `public/app.js`: esvaziar o `Set` no sucesso do `POST /api/config`, junto do `lembrarPastaProjeto` já existente

## 2. `carregarProjetoPorPasta` com opções

- [x] 2.1 `public/app.js`: assinatura `carregarProjetoPorPasta(pasta, { silencioso = false, preservarCamposEditados = false } = {})`, devolvendo `Promise<boolean>`; atualizar o JSDoc com `@param`, `@returns` e `@example`
- [x] 2.2 `public/app.js`: em `silencioso`, a falha não abre `alert` e devolve `false`; fora dele, o comportamento de hoje é idêntico
- [x] 2.3 `public/app.js`: em `preservarCamposEditados`, a reposição de `data.config` e de `data.inputs` pula os ids do `Set`
- [x] 2.4 `public/app.js`: devolver `true` no fim do caminho de sucesso

## 3. Restauração automática

- [x] 3.1 `public/app.js`: variáveis de módulo da restauração em curso e da falha travada, com comentário dizendo por que a trava não se solta sozinha
- [x] 3.2 `public/app.js`: criar `avisarSessaoPerdida()` com a ordem de decisão do design (sem pasta → faixa; falha travada → faixa; em curso → mesma promessa; senão → restaura silencioso preservando editados), com JSDoc
- [x] 3.3 `public/app.js`: anunciar a restauração automática em `#bannerProjetoCarregado`, dizendo que o servidor havia reiniciado, que a sessão veio do disco e que nada foi regerado
- [x] 3.4 `public/app.js`: `recarregarProjetoLembrado()` (botão da faixa) solta a trava de falha antes de tentar — o clique é o pedido explícito de nova tentativa

## 4. Os quatro pontos de detecção

- [x] 4.1 `public/app.js`: evento SSE `error` com `semProjeto` passa a chamar `avisarSessaoPerdida()`
- [x] 4.2 `public/app.js`: `buscarEstadoAulas()` passa a chamar `avisarSessaoPerdida()`
- [x] 4.3 `public/app.js`: `verificarSessao()` aguarda `avisarSessaoPerdida()` e devolve a verdade depois da tentativa
- [x] 4.4 `public/app.js`: `abrirModalSelecionarAula()` aguarda a restauração e, se deu certo, refaz `GET /api/aulas` uma vez e segue; se não, mantém o alerta com o texto ajustado
- [x] 4.5 Conferir que nenhum dos quatro pontos pode disparar com um SSE transmitindo (anotado no design como risco de `reconexao-sse-geracao`)

## 5. Documentação

- [x] 5.1 `PROJECT.md`: registrar que a perda de sessão se restaura sozinha quando o navegador sabe a pasta, e que a faixa vermelha ficou para a exceção

## 6. Testes

- [x] 6.1 `tests/unit/`: arquivo novo no padrão de recorte de funções do `app.js`, com bloco `@module`
- [x] 6.2 Teste: perda com pasta guardada restaura sem clique e não acende a faixa
- [x] 6.3 Teste: perda sem pasta guardada acende a faixa e não tenta restaurar
- [x] 6.4 Teste: restauração que falha acende a faixa e a detecção seguinte não tenta de novo
- [x] 6.5 Teste: duas detecções simultâneas resultam em uma única carga
- [x] 6.6 Teste: campo editado é preservado e campo não editado é reposto do disco
- [x] 6.7 Teste: carga manual (sem opções) continua sobrescrevendo tudo e continua alertando em caso de erro
- [x] 6.8 Sabotagens: tirar a checagem do `Set` (cai 6.6); tirar a trava de falha (cai 6.4); tirar a coalescência (cai 6.5); tornar `silencioso` padrão (cai 6.7)

## 7. Fechamento

- [x] 7.1 `npm run lint:docs` sem avisos
- [x] 7.2 `npm run docs` e `docs/tutoriais/catalogo-de-prompts.md` no commit
- [x] 7.3 `npm test` verde
- [x] 7.4 `openspec validate --all`
- [ ] 7.5 Verificação na tela: reiniciar o servidor com projeto aberto e ver a sessão voltar sozinha, com o anúncio e sem a faixa
- [ ] 7.6 Verificação na tela: digitar em "observações da aula", reiniciar o servidor e confirmar que o texto digitado continua lá
- [ ] 7.7 Verificação na tela: limpar o `localStorage` e confirmar que a faixa vermelha volta, agora sem o botão
