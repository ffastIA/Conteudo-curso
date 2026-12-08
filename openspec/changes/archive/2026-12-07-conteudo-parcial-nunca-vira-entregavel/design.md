## Decisão: copiar o padrão da rota irmã, não inventar outro

`/api/conteudo` já resolve exatamente esta condição: quando a aula continua
incompleta depois das continuações, o texto vai para `aulaNN_conteudo.partial.txt`
e o `.txt` oficial não é tocado. O cliente recebe um evento explicando.

O plano de aula passa a fazer o mesmo, com o mesmo nome de sufixo e o mesmo tipo
de evento. Duas rotas que tratam a mesma condição de formas diferentes é como o
defeito nasceu — a assimetria é que tornou fácil esquecer uma delas.

## Decisão: existir não é estar pronto

A verificação atual é `fs.existsSync(arquivoAula(i))`. Um arquivo vazio — escrita
interrompida, disco cheio, processo morto no meio — existe, logo conta como
pronto, logo a etapa consolida sem aquela aula.

Passa a exigir conteúdo não vazio. É uma linha, e fecha uma classe inteira de
falha que a existência sozinha não cobre.

Deliberadamente **não** se verifica o conteúdo semanticamente (tamanho mínimo,
estrutura esperada). Isso seria adivinhar o que é um plano de aula válido, e o
sistema já tem verificação mecânica de completude para o conteúdo das aulas. Aqui
basta distinguir "arquivo com texto" de "arquivo vazio".

## Decisão: o gate cobre as rotas do entregável, não todas as rotas

O gate protege as etapas que **consomem** o conteúdo. A tentação é incluir tudo
que toca a sessão, mas isso quebraria coisas legítimas — ler o estado, exportar
uma etapa anterior, carregar o projeto precisam funcionar justamente quando há
aula incompleta, senão o usuário não tem como diagnosticar nem retomar.

O critério é: **a rota produz o artefato que o usuário leva embora?** Se sim,
entra no gate. `POST /api/finalizar-conteudo` e o export da Etapa 5 passam no
critério; `GET /api/aulas` e `POST /api/carregar-projeto` não.

## Atenção ao campo do evento SSE

O cliente lê `msg.text` em eventos `warning` e `msg.message` em `progress` e
`error`. Usar o campo errado faz a mensagem aparecer como `undefined` na tela —
sem erro, sem log, só um aviso em branco. É o tipo de defeito que passa em
revisão e só aparece em produção.

## Atenção ao `console`

`server.js` não pode usar `console.*` — `tests/integration/custo-logs.test.js:191`
falha. Use `logger.warn`.

## O que esta change NÃO resolve, e por quê isso é deliberado

O truncamento continua acontecendo com a mesma frequência. Esta change só garante
que, quando acontecer, o pedaço cortado não vire o documento oficial.

Reduzir a frequência é escopo de `orcamento-de-saida-derivado-da-meta`, que
deriva o `max_tokens` do tamanho pedido em vez de usar um teto fixo. As duas são
complementares e **esta vem primeiro**: a outra mexe no `max_tokens` de todas as
chamadas de geração, e um erro de calibração lá precisa aparecer como aviso e
`.partial` — não como plano de aula cortado gravado como oficial. Rede antes do
salto.
