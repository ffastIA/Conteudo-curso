> Passo a passo detalhado: `plans/010-plano-aula-truncado-nao-vira-oficial.md` e
> `plans/011-gate-conteudo-incompleto.md`. Este arquivo é o checklist.

## 1. Plano de aula truncado (plano 010)

- [x] 1.1 `server.js`, `GET /api/plano-aula` — ler `r.truncada` antes de gravar;
      quando truncada, escrever `${arquivoAula(i)}.partial`, registrar com
      `logger.warn` e emitir evento `warning` com o campo **`text`** (não `message`)
- [x] 1.2 `server.js` — a conclusão da etapa passa a exigir arquivo existente **e
      não vazio**; não mexer no bloco `if (!aulasFaltando)`, que naturalmente
      deixa de consolidar
- [x] 1.3 Teste de integração: aula 2 truncada não deixa `.txt` oficial, não
      consolida, preserva a aula 1, e a execução seguinte regenera **só** a aula 2

## 2. Gate do entregável final (plano 011)

- [x] 2.1 `server.js` — incluir `POST /api/finalizar-conteudo` e o export da
      Etapa 5 no gate de aula incompleta
- [x] 2.2 Teste: com uma aula `incompleta`, as duas rotas respondem o erro do
      gate em vez de produzir o arquivo

## 3. Verificação de que os testes pegam o bug

- [x] 3.1 Reverter temporariamente 1.1 — o teste de 1.3 deve **falhar**
- [x] 3.2 Reverter temporariamente 2.1 — o teste de 2.2 deve **falhar**
- [x] 3.3 Restaurar as duas correções

## 4. Fechamento

- [x] 4.1 Nenhum `console.*` novo em `server.js`
- [x] 4.2 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 4.3 `plans/README.md` — atualizar as linhas dos planos 010 e 011
- [x] 4.4 Delta sincronizado e change arquivada

## Notas da execução (2026-12-07)

- **O caminho de retomada já tratava arquivo vazio.** O laço faz
  `if (existente.trim())` no começo, então um `.txt` vazio já era regerado. O
  furo estava só na **decisão de conclusão**: quando o modelo devolve texto
  vazio na própria execução, o arquivo nasce vazio e `fs.existsSync` o dava por
  pronto — a etapa consolidava com uma aula em branco e apagava os arquivos por
  aula. O primeiro teste que escrevi para isso passava com e sem a correção;
  foi reescrito para o cenário real.
- **O gate não inclui `/api/export` inteiro.** Só `/api/export/conteudo`.
  Bloquear os demais exports impediria o usuário de exportar ementa, pesquisa ou
  planos justamente quando precisa diagnosticar uma aula incompleta. Há asserção
  explícita de que `/api/export/plano-aula` continua aberto.
- Verificado contra os bugs: sem a checagem de `truncada`, 2 testes falham; sem
  `aulaPronta`, 1 falha; sem as rotas novas no gate, o teste do gate falha.
