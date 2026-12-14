## Context

`EventSource` não entrega ao JavaScript o corpo de uma resposta não-200. Status,
cabeçalhos e corpo somem: o que o cliente recebe é um `onerror` sem dado algum.
Por isso o projeto tem a capability `sse-error-contract` e o helper
`sseError(res, message)` (`server.js:2065`), cujo JSDoc já diz exatamente isso.

Mesmo assim, nove recusas de pré-condição em quatro rotas SSE respondem com
`res.status(4xx).json(...)` antes de `sseHeaders(res)`. A varredura que produziu
essa lista está abaixo, em Decisão 2.

Estado medido em 10/12/2026, que originou a change: um pedido de tema
complementar numa sessão cujo projeto não tinha catálogo em disco apareceu na
tela como "Erro de conexão ao pesquisar tema." O servidor estava no ar e não
reiniciou (`falhas.log`); a mensagem real — "Catálogo de temas não encontrado.
Execute a consolidação antes de adicionar temas." — foi emitida e descartada
pelo navegador.

O usuário chegou a pedir o tema porque a tela exibia um catálogo que não existia
mais: `carregarProjetoPorPasta` restaura o catálogo quando o projeto tem um, e
não faz nada quando não tem.

## Goals / Non-Goals

**Goals**
- Toda recusa de pré-condição dessas quatro rotas chega legível à tela.
- A reincidência é barrada por teste, não por disciplina de quem escreve a rota.
- A tela da Etapa 2.5 nunca mostra catálogo de outro projeto.

**Non-Goals**
- Mudar o texto das mensagens (a spec exige que cheguem idênticas).
- Limpar o restante do estado que o carregamento de projeto também não limpa.
- Mexer nas rotas `POST`, que seguem com 4xx + JSON.

## Decisions

### 1. `sseError` ganha um terceiro parâmetro de campos extras

A recusa por duplicata precisa carregar mais que texto: o cliente já tem o ramo
`msg.status === 409` escrito (`public/app.js:1283`), hoje inalcançável.

- **Escolhido**: `sseError(res, message, extras = {})`, que mescla `extras` no
  evento. O duplicado passa `{ status: 409, tema: duplicata }`.
- **Alternativa**: emitir o evento à mão naquele ponto (`sseHeaders` + `send` +
  `end`). Recusada: multiplica os lugares que abrem stream, que é a origem da
  divergência que esta change está consertando.

O `extras` entra depois de `type`/`message` no objeto, mas a spec exige que os
dois continuem presentes — por isso `message` é escrito por último na montagem,
para que um `extras.message` acidental não apague o motivo da recusa.

### 2. A guarda é uma varredura, não uma lista de rotas

Nove recusas escaparam de uma spec que existe desde antes delas. Uma lista de
rotas escrita à mão teria escapado igual: a rota nasce depois da lista.

A varredura percorre `server.js`, recorta cada bloco que começa em
`app.get(`/`app.post(` e, nos blocos que em algum ponto chamam `sseHeaders(res)`,
falha se encontrar `res.status(<4xx>).json` **antes** dessa chamada. O recorte
por linha inicial de rota é grosseiro de propósito: não precisa entender o
JavaScript, só achar o padrão. Foi assim que a lista das nove linhas saiu.

- **Trade-off**: um bloco que termine sem a próxima rota (fim do arquivo) ou uma
  recusa escrita de forma diferente (`res.sendStatus`, `res.status(x).send`)
  passa batido. Mitigação: além da guarda, cada uma das nove recusas tem teste de
  integração próprio, que é quem prova a mensagem.

### 3. O frontend limpa o que o projeto carregado não tem

`carregarProjetoPorPasta` hoje só acrescenta. Ganha um `else` no bloco do
catálogo: zera `catalogoLocal`, esvazia `#tbodyCatalogo`, esconde
`#catalogoCard` e `#btnRegenerarCatalogo` e desmarca a Etapa 2.5.

Desmarcar exige `unmarkDone(step)`, que não existe — `markDone` (`app.js:139`)
nunca teve inverso porque, até aqui, etapa concluída só acumulava. Vai ao lado
dela, espelhando-a.

- **Alternativa**: recarregar a página inteira ao trocar de projeto. Recusada:
  joga fora o que o usuário digitou e não restaurado do disco, e o problema
  concreto é um cartão só.
- **Limite assumido**: metodologia, badges de origem e as demais pills
  continuam sem limpeza. Está nos non-goals, e é defeito do mesmo tipo — fica
  registrado para uma change própria em vez de entrar de carona aqui.

## Risks / Trade-offs

- **Consumidor externo que dependa do 4xx** → só o frontend consome essas rotas;
  nenhum teste atual afirma status 4xx nelas (as asserções de 400 em
  `curadoria-log-proprio` e `api.test.js` são de rotas `POST`, que não mudam).
- **Mensagem alterada sem querer na conversão** → os testes de integração
  comparam a frase inteira, não um trecho.
- **A varredura dá falso positivo numa rota que legitimamente responda 4xx antes
  de virar SSE** → nenhuma existe hoje; se aparecer, a exceção tem que ser
  justificada na spec, não silenciada no teste.

## Migration Plan

Mudança de comportamento de resposta, sem estado persistido: basta subir a nova
versão. Rollback é reverter o commit. Páginas abertas durante a troca continuam
funcionando — o cliente já entende tanto o `onerror` quanto o evento `error`.

## Open Questions

Nenhuma.
