## Context

A sessão do servidor vive só em memória (`express-session` com armazenamento em
memória). Trocar o processo a esvazia; o cookie sobrevive; a página continua
exibindo um projeto que o servidor já não conhece.

O projeto, porém, está inteiro em disco, e o navegador guarda a pasta em
`localStorage` sob a chave `geradorConteudo.pastaProjeto`
(`lembrarPastaProjeto`, `public/app.js`). `POST /api/carregar-projeto`
reconstrói a sessão a partir desses arquivos sem nenhuma chamada à OpenAI.

Hoje a perda de sessão é detectada em quatro pontos, e todos fazem a mesma
coisa: acender a faixa vermelha e esperar um clique.

| Ponto | Quando dispara |
|---|---|
| evento SSE `error` com `semProjeto` | o servidor recusou a etapa por falta de projeto |
| `buscarEstadoAulas()` | `GET /api/aulas` respondeu `semProjeto: true` |
| `abrirModalSelecionarAula()` | a lista de aulas veio vazia por falta de projeto |
| `verificarSessao()` | a janela ganhou foco ou voltou a ficar visível |

Nenhum deles acontece com um SSE transmitindo: os dois primeiros são o fim de
uma tentativa que falhou, e os dois últimos são consultas.

Caso observado em 10/12/2026, 20:10: reinício rotineiro do servidor (pid 32896
encerrado, pid 43280 no ar às 20:02:50, `falhas.log`), projeto íntegro em disco
com as Etapas 0–4 concluídas, pasta guardada no navegador — e ainda assim um
clique exigido para voltar ao trabalho.

## Goals / Non-Goals

**Goals**

- Eliminar o clique quando o sistema tem todos os dados para decidir sozinho.
- Não apagar nada que o usuário tenha digitado e ainda não salvo.
- Não transformar uma falha de restauração em laço de retentativas.
- Manter a faixa vermelha intacta para quando não houver como resolver sozinho.

**Non-Goals**

- Persistir a sessão no servidor, ou gravar nele um ponteiro para o último
  projeto. Proibido pela própria spec que esta change altera.
- Retomar sozinho a etapa que estava em curso quando a sessão caiu.
- Limpar o resto do estado de tela que `carregarProjetoPorPasta` não limpa ao
  trocar de projeto.

## Decisões

### Decisão 1 — Um ponto único de reação, atrás dos quatro detectores

Os quatro pontos passam a chamar `avisarSessaoPerdida()`; `mostrarAvisoSessao()`
continua sendo função de DOM pura, sem efeito colateral.

A alternativa — colocar a restauração dentro de `mostrarAvisoSessao(true)` —
economizaria quatro trocas, mas poria uma requisição de rede e uma reescrita da
tela dentro de uma função cujo nome promete apenas mostrar um aviso. Quem
chamasse `mostrarAvisoSessao` em qualquer outro contexto dispararia uma carga de
projeto sem saber.

`avisarSessaoPerdida()` decide nesta ordem:

1. sem pasta guardada → acende a faixa (sem botão, como hoje) e sai;
2. uma restauração anterior já falhou → acende a faixa (com botão) e sai;
3. restauração em curso → devolve a mesma promessa;
4. caso contrário → restaura em modo silencioso; sucesso apaga a faixa e
   anuncia, falha acende a faixa e marca a falha.

### Decisão 2 — Preservar campo a campo, em vez de recusar a restauração

Recarregar sobrescreve os campos da Etapa 1 (`data.config`) e os de texto livre
das Etapas 2–4 (`data.inputs`). É o único motivo pelo qual o clique existia.

Duas saídas foram consideradas:

- **Não restaurar quando a tela tem edição pendente**, caindo para o clique.
  Rejeitada: na prática quase toda tela em uso tem alguma edição posterior à
  última carga, e a restauração automática quase nunca aconteceria — a change
  entregaria o nome e não o efeito.
- **Restaurar sempre, preservando os campos editados** (escolhida). O usuário
  nunca perde o que digitou, e tudo o mais volta do disco. O campo editado
  continua divergindo do que o servidor acabou de ler, exatamente como diverge
  em qualquer momento antes de a etapa ser executada: o valor da tela é o que
  vai no pedido.

"Editado" é registrado por um `Set` de ids, alimentado por um único listener
delegado de `input` em `document`, filtrado pelos ids que
`carregarProjetoPorPasta` repõe. O `Set` é esvaziado quando tela e disco voltam
a concordar: no fim de uma carga de projeto e no sucesso do `POST /api/config`.

Um listener delegado, e não um por campo: os campos existem desde o carregamento
do HTML, mas um listener só é mais barato de manter e não precisa ser religado
se algum campo passar a ser criado dinamicamente.

### Decisão 3 — Uma tentativa por perda, com marca de falha persistente na página

`verificarSessao()` roda a cada foco e a cada `visibilitychange`. Sem guarda,
uma restauração que falha (pasta renomeada, disco indisponível, projeto apagado)
viraria uma requisição por alternância de janela, para sempre.

Duas variáveis de módulo: a promessa em curso (coalescência) e um booleano de
falha (trava). A trava não se solta sozinha; solta-se quando o usuário usa o
botão da faixa, que é a declaração explícita de "tente de novo".

### Decisão 4 — A restauração se anuncia reusando o banner verde

`carregarProjetoPorPasta` já escreve em `#bannerProjetoCarregado`
("✅ Projeto X carregado — N etapas restauradas."). A restauração automática
precisa dizer mais: que houve reinício e que nada foi regerado — senão o usuário
vê a tela mudar sozinha sem saber por quê, e pode concluir que perdeu trabalho.

Elemento novo não se justifica: é a mesma informação, no mesmo lugar, com
redação própria.

### Decisão 5 — `carregarProjetoPorPasta` ganha opções, com os padrões de hoje

```js
carregarProjetoPorPasta(pasta, { silencioso = false, preservarCamposEditados = false })
```

Ambas `false` por padrão: a carga manual pela lista de projetos não muda em nada
— continua sobrescrevendo tudo (é troca de projeto, não restauração) e
continua mostrando `alert` quando falha. A função passa a devolver
`Promise<boolean>` para que quem restaura saiba se deu certo.

### Decisão 6 — O título do requisito na spec não muda

O requisito alterado continua se chamando "Perda de sessão é anunciada no ponto
de uso e recuperável em um clique". `RENAMED` existe no OpenSpec, mas é
documentado como "name changes only": combiná-lo com `MODIFIED` do mesmo
requisito não tem precedente neste repositório e arrisca a sincronia no
arquivamento. O clique continua existindo como caminho de exceção, então o
título segue verdadeiro, ainda que incompleto; o corpo do requisito é quem
manda.

## Risks / Trade-offs

- **A tela muda sozinha.** Mitigado pelo anúncio da Decisão 4. Sem ele, a
  restauração automática seria mais assustadora que o problema que resolve.
- **Campo preservado diverge da sessão do servidor.** É o estado normal de
  qualquer campo digitado e ainda não submetido; a etapa envia o valor da tela.
- **Restauração contra o projeto errado.** Só pode acontecer se a pasta guardada
  no navegador não for a do projeto na tela. As duas são escritas juntas
  (`lembrarPastaProjeto` no sucesso do `POST /api/config` e na carga), então
  divergir exigiria adulterar o `localStorage` à mão.
- **Interação com `reconexao-sse-geracao`** (change ativa): a restauração é
  disparada por um evento SSE `error`, isto é, depois de a geração ter falhado.
  Não há stream vivo para atrapalhar. Conferido na implementação.

## Migration Plan

Mudança apenas de frontend, sem estado persistido novo e sem contrato de rota
novo. Basta recarregar a página. Projetos existentes não são afetados.

## Open Questions

Nenhuma.
