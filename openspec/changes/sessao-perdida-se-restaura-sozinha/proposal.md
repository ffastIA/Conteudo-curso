## Why

A sessão do servidor vive só em memória. Trocar o processo a esvazia, o cookie
sobrevive, e a tela continua exibindo um projeto que o servidor não tem mais.
Hoje isso acende a faixa "A sessão do servidor não tem projeto", com um botão
"Recarregar projeto" que reconstrói tudo a partir do disco.

Em 10/12/2026, às 20:10, a faixa acendeu outra vez depois de um reinício
rotineiro. Nada estava quebrado — e é justamente esse o problema: **o sistema
sabia tudo de que precisava para resolver sozinho**. O navegador guardava a
pasta do projeto (`localStorage`), o projeto estava íntegro em disco, e a
reconstrução não custa nenhuma chamada paga. Ainda assim, exigiu um clique.

Um pedágio que o sistema poderia pagar sozinho é um pedágio que o usuário paga
por nada, a cada reinício do servidor — e o clique só existe porque recarregar
sobrescreve os campos da tela, podendo apagar texto digitado e não salvo.

## What Changes

- Detectada a perda de sessão, com pasta de projeto guardada no navegador, a
  página reconstrói a sessão a partir do disco **sem perguntar**.
- Os quatro pontos que hoje acendem a faixa passam a pedir a restauração a uma
  função única, em vez de acender a faixa direto.
- Campos que o usuário editou desde a última sincronia com o disco são
  **preservados** na restauração automática: é a razão pela qual o clique
  existia, e some com ela.
- A restauração se anuncia na tela (reusando o banner verde de projeto
  carregado), dizendo que o servidor havia reiniciado e que nada foi regerado.
- A faixa vermelha continua existindo, agora só quando não há como resolver
  sozinho: sem pasta guardada, ou depois de uma restauração que falhou.
- Falha não vira laço: uma tentativa automática por perda detectada, e o botão
  continua disponível para o usuário insistir.
- Pedir a lista de aulas numa sessão perdida deixa de ser beco sem saída: se a
  restauração deu certo, a lista é buscada de novo e o modal abre.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `session-persistence`: o requisito "Perda de sessão é anunciada no ponto de
  uso e recuperável em um clique" passa a exigir recuperação **automática**
  quando o navegador sabe a pasta, com preservação do que o usuário digitou;
  o anúncio fica para quando não há pasta guardada ou a restauração falha.

## Impact

- `public/app.js`: função nova `avisarSessaoPerdida`, registro dos campos
  editados, `carregarProjetoPorPasta` ganha opções, `verificarSessao` passa a
  aguardar a tentativa, e os quatro pontos de detecção (evento SSE `error` com
  `semProjeto`, `buscarEstadoAulas`, `abrirModalSelecionarAula`,
  `verificarSessao`) passam a chamar a função nova.
- `public/index.html`: nenhum elemento novo; a faixa e o botão seguem iguais.
- Testes de UI novos em `tests/unit/`.
- Sem dependência nova, sem rota nova, sem mudança de custo: a restauração usa
  `POST /api/carregar-projeto`, que já existe e não chama a OpenAI.

## Non-goals

- Persistir a sessão do servidor em disco, ou gravar no servidor um ponteiro
  para o último projeto aberto. A spec proíbe, e seria caminho pessoal em
  arquivo do servidor. A pasta continua só no navegador.
- Restaurar sozinho **sem** pasta guardada, adivinhando o projeto pelo nome na
  tela ou pela última pasta do seletor nativo (`.ultima-pasta.json`, da
  capability `native-folder-picker`): esse arquivo serve ao diálogo de seleção,
  não à sessão, e usá-lo reataria projetos que o usuário talvez não queira.
- Limpar o resto do estado que `carregarProjetoPorPasta` não limpa ao trocar de
  projeto (metodologia, selos de origem, demais etapas concluídas). Defeito
  próprio, já anotado como change futura.
- Retomar automaticamente a etapa que estava em curso quando a sessão caiu. A
  restauração devolve o projeto; o que fazer em seguida é decisão do usuário.
