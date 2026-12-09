## Context

A Etapa 2.5 tem um estado local, `catalogoLocal`, que acompanha checkbox e
nível de cada tema. Os dois handlers de `change` em `#tbodyCatalogo` já escrevem
nele a cada interação — portanto o ponto exato em que a seleção muda já existe e
já é chamado; só não toca no botão.

`confirmarTemas()` desabilita o botão, faz o `POST`, e em caso de sucesso chama
`markDone(25)` e `goStep(3)`. Não há `finally`: o `btn.disabled = false` mora só
no `catch`. Como a navegação para a Etapa 3 acontece em seguida, o botão
desabilitado sai de vista e o defeito só aparece quando o usuário volta.

Quem reabilita hoje é `renderizarCatalogo()`, chamado em dois lugares: ao fim de
`/api/curadoria/consolidar` e na restauração do projeto (`app.js:2231`). Os dois
reconstroem a tabela inteira a partir do catálogo em disco — a consolidação
custa pesquisa web, e a restauração exige recarregar a página.

## Goals / Non-Goals

**Goals:**
- Reconfirmar a curadoria quantas vezes for preciso, sem nova consolidação.
- Qualquer alteração da seleção devolve o botão ao estado habilitado.
- Quem reconfirma com seleção diferente sabe que o plano de ensino ficou velho.
- O conselho do painel da Etapa 4 corresponde ao sinal da divergência.

**Non-Goals:**
- Apagar ou invalidar automaticamente plano de ensino e arquivos da Etapa 4.
- Persistir no servidor qual seleção foi confirmada por último.
- Mexer em `POST /api/curadoria/confirmar`, que já é idempotente.

## Decisions

**1. `finally`, e não `btn.disabled = false` repetido no sucesso.**
A guarda existe para a janela do `POST`; o fim da requisição é o fim da guarda,
em qualquer desfecho. `finally` diz isso em um lugar só e não tem como divergir
entre os ramos — foi a divergência entre os ramos que criou o defeito.

**2. Reabilitar nos handlers de `change` que já existem, não em um `input`
global na tabela.** Os dois handlers já são o ponto único por onde passa cada
alteração de seleção e de nível, e já atualizam `catalogoLocal`. Um terceiro
listener faria o mesmo trabalho com mais superfície.

Trocar o nível de um tema também reabilita. O nível entra no payload e governa a
profundidade do conteúdo: uma troca de nível não confirmada é uma decisão
perdida, igual a um checkbox não confirmado.

**3. A alteração da seleção limpa `#alertaCuradoria`.** O erro mais provável
ali é "Selecione ao menos um tema"; deixá-lo na tela depois de o usuário marcar
um tema contradiz o que ele acabou de fazer.

**4. Comparar com a seleção da última confirmação, guardada no cliente.**
Para avisar "o plano de ensino ficou velho" é preciso saber o que foi
confirmado antes. Guardamos no cliente o conjunto de ids selecionados no último
`POST` bem-sucedido (`temasConfirmados`), e o aviso aparece quando a seleção
confirmada agora difere dele. Não serve a contagem: trocar um tema por outro
mantém o total e muda o curso.

Sem persistência no servidor: numa sessão nova `temasConfirmados` é `null` e
nenhum aviso é dado — exatamente a primeira confirmação, onde não há plano de
ensino anterior para invalidar. Em projeto restaurado, `renderizarCatalogo()`
preenche `temasConfirmados` com a seleção que veio do disco, que é a última
confirmada.

**5. O aviso mora na Etapa 3, não na 2.5.** `confirmarTemas()` termina com
`goStep(3)`: um aviso escrito na Etapa 2.5 sairia de vista no mesmo instante em
que é escrito. A Etapa 3 é onde o usuário chega e onde está o botão que resolve o
problema, então é ali que ele precisa ler.

E o aviso informa, não bloqueia: `state.doneSteps` só governa a Etapa 5
(`app.js:50`), então desmarcar a pill da Etapa 3 não impediria nada e sugeriria
uma trava inexistente. O usuário lê e decide.

**6. O painel da Etapa 4 orienta pelo sinal de `obtido - esperado`.**
Sobrando aulas, o excesso vem do plano de ensino e o caminho é retirar tema.
Faltando aulas, o plano cobre menos do que a carga horária comporta e o caminho
é acrescentar tema — ou dividir de novo, que já é o outro botão. A frase sobre
"temas demais para as aulas disponíveis" só faz sentido no primeiro caso e não
pode ser dita no segundo.

## Risks / Trade-offs

**O usuário reconfirma e não regera o plano de ensino.** O aviso é texto; nada
obriga. Mitigado pelo que a Etapa 4 já faz: manifesto com quantidade divergente
é descartado com explicação, então a divisão é refeita sobre o plano de ensino
que estiver em disco. O risco residual é gerar aulas a partir de um plano de
ensino que não contempla o tema recém-marcado — visível no resultado, não
silencioso.

**Reabilitar o botão permite confirmar duas vezes a mesma coisa.** O custo é uma
linha a mais em `curadoria_log.json`. Nenhuma chamada de IA, nenhum arquivo de
curso alterado além do catálogo, que é regravado com o mesmo conteúdo.

**`temasConfirmados` vive só no cliente.** Recarregar a página entre confirmar e
mudar a seleção perde a referência, e o aviso não aparece. Preferível a um campo
novo no `catalogo_temas.json` para sustentar uma frase de ajuda; e a recarga
passa por `renderizarCatalogo()`, que repõe a referência a partir do disco.
