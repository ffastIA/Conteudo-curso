## Why

Terminada a curadoria, o botão "Confirmar Temas selecionados" fica desabilitado
para sempre. `confirmarTemas()` o desabilita antes do `POST` — guarda legítima
contra duplo envio — e só o reabilita no `catch`. No caminho de sucesso ele
nunca volta, e os únicos pontos que o reabilitam são `renderizarCatalogo()`:
uma nova consolidação ou a recarga do projeto.

Isso fecha justamente a saída que a Etapa 4 passou a oferecer. Quando a divisão
do curso não fecha a carga horária, o painel `aulas_nao_cabem` manda o usuário
ajustar os temas na Etapa 2.5 — e ao chegar lá ele marca o tema, muda a seleção
e não tem como confirmar. Para prosseguir, precisa refazer a consolidação, que
é pesquisa web paga, ou recarregar o projeto. O servidor não tem nada a ver com
isso: `POST /api/curadoria/confirmar` é idempotente, mescla as decisões
recebidas, regrava o catálogo e acrescenta uma linha ao log — pode ser chamado
quantas vezes for preciso.

Junto vem um defeito de direção no painel da Etapa 4, entregue na change
`aulas-cabem-na-carga-horaria`: ele sempre manda **retirar** um tema. Quando o
curso sai com MENOS aulas do que cabem — 19 para um curso de 20 —, a correção é
o contrário: falta conteúdo, e o caminho é acrescentar um tema. O painel
aconselha o oposto do que o caso exige, e foi exatamente nesse caso que o
usuário chegou à Etapa 2.5.

## What Changes

- `confirmarTemas()` passa a reabilitar o botão no encerramento da requisição,
  qualquer que seja o desfecho. A guarda contra duplo envio continua valendo
  enquanto o `POST` está em voo.
- Qualquer alteração da seleção na tabela de curadoria — marcar, desmarcar ou
  trocar o nível de um tema — reabilita o botão de confirmar e limpa a mensagem
  de erro pendente.
- Confirmar uma seleção diferente da última confirmada avisa, na Etapa 3, que o
  plano de ensino precisa ser regerado antes de voltar à Etapa 4. O aviso fica
  onde a confirmação deixa o usuário e onde está o botão que o resolve.
- O painel `aulas_nao_cabem` da Etapa 4 passa a orientar conforme o sinal da
  divergência: sobrando aulas, retirar tema; faltando aulas, acrescentar tema.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `curadoria-ui`: o requisito "Confirmação das decisões de curadoria" passa a
  exigir que o botão volte a ficar habilitado no fim da requisição e a cada
  alteração da seleção, e que reconfirmar seja possível sem nova consolidação.
- `content-generation`: o requisito "Divergência persistente devolve o curso à
  curadoria" passa a exigir orientação coerente com o sinal da divergência.

## Non-goals

- Invalidar automaticamente o plano de ensino ou os arquivos da Etapa 4 quando
  a seleção muda. O aviso informa; apagar o trabalho anterior sem o usuário
  pedir é pior que deixá-lo decidir. A Etapa 4 já descarta sozinha o manifesto
  com quantidade divergente.
- Desmarcar a pill "concluída" da Etapa 3. Hoje `state.doneSteps` só governa a
  Etapa 5; mexer nela aqui não impediria nada e daria falsa impressão de trava.
- Rever a regra de alvo exato. Um curso de 19 aulas para carga de 20 continua
  divergência: não fecha a carga horária contratada.
- Campo de motivo de exclusão por tema, previsto no spec e ainda não
  implementado na UI.

## Impact

- `public/app.js` — `confirmarTemas()`, os dois handlers de `change` de
  `#tbodyCatalogo`, o caminho de tema complementar, `mostrarPainelAulasNaoCabem()`.
- `public/index.html` — parágrafo de aviso na Etapa 3.
- `openspec/specs/curadoria-ui/spec.md`, `openspec/specs/content-generation/spec.md`.
- `tests/` — nenhum teste cobre `confirmarTemas()` nem o estado do botão hoje.
- Sem impacto no servidor, em rotas, em arquivos de projeto ou em dependências.
