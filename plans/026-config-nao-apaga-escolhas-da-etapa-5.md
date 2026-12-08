# Plan 026: Re-submeter a Etapa 1 deixa de apagar as orientações e a escolha de exemplos

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- server.js public/app.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: bug
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

`POST /api/config` faz `sess.config = req.body` — substituição total do objeto.
O payload que o frontend envia nessa rota carrega os 12 campos da Etapa 1 e mais
nada. Todo campo de `sess.config` que pertence a **outra** rota é apagado.

São três, todos gravados por `POST /api/orientacoes`:

- `orientacoes` — o texto livre de orientações ao instrutor;
- `exemplosEscopo` — "por objetivo" ou "por aula";
- `exemplosQtd` — 0 a 3.

O gatilho é banal: o usuário configura o curso, avança até a Etapa 5, escolhe 3
exemplos por objetivo, escreve as orientações, depois volta à Etapa 1 para
corrigir a duração da aula e salva. As três escolhas somem do `projeto.json`.

E somem **em silêncio**. Na recarga do projeto, `public/app.js:1875` e
`:1889-1894` restauram esses campos a partir da config; como não estão mais lá,
a tela volta aos padrões do HTML ("por objetivo", 1, orientações vazias) sem
nenhum aviso. O material seguinte é gerado com uma configuração que o usuário
não escolheu e não tem como perceber que perdeu.

A perda de `orientacoes` é pré-existente. `b5091ff` ampliou o estrago para mais
dois campos — e esses dois mudam o tamanho e o conteúdo do material gerado, não
só o seu tom.

## Estado atual

### Arquivos envolvidos

- `server.js` — `POST /api/config` (2545), com a substituição em **2574**;
  `POST /api/orientacoes` (2599), que grava os três campos.
- `public/app.js` — `salvarConfigEGerarMetodologia()` (581), que monta o payload
  enviado a `/api/config`.

### `server.js:2570-2574` — a substituição

```js
  // Campos de conteúdo pedagógico que determinam se a ementa deve ser regerada.
  const camposConteudo = ['nome', 'publico', 'carga', 'duracao', 'nivel', 'objetivos'];
  const conteudoMudou = camposConteudo.some(k => (req.body[k] || '') !== (sess.config[k] || ''));

  sess.config = req.body;
```

A desestruturação em `server.js:2547` existe só para validação; a atribuição
leva o corpo inteiro.

### `server.js:2599-2613` — quem é dono dos três campos

```js
app.post('/api/orientacoes', (req, res) => {
  const sess = getSession(req, res);
  if (!sess.config?.nome) return res.status(400).json({ error: 'Configure o curso antes.' });
  sess.config.orientacoes = (req.body.orientacoes || '').trim();
  if (req.body.exemplosEscopo !== undefined || req.body.exemplosQtd !== undefined) {
    const e = conteudoSecoes.normalizarExemplos({
      escopo: req.body.exemplosEscopo,
      quantidade: req.body.exemplosQtd
    });
    sess.config.exemplosEscopo = e.escopo;
    sess.config.exemplosQtd = e.quantidade;
  }
  saveProject(sess);
  res.json({ ok: true });
});
```

**Estes três são os únicos campos de `sess.config` gravados fora de
`/api/config`.** Conferido com
`grep -n "sess\.config\.[a-zA-Z]* *=" server.js`: além deles só aparece
`pastaProjeto` (5179 e 5193), que já faz parte do payload da Etapa 1 e portanto
não precisa de preservação.

### `public/app.js:582-598` — o payload que não carrega os três campos

```js
  const config = {
    nome: document.getElementById('nome').value.trim(),
    publico: document.getElementById('publico').value.trim(),
    carga: document.getElementById('carga').value,
    duracao: document.getElementById('duracao').value,
    nivel: Array.from(document.querySelectorAll('.nivel-check:checked')).map(cb => cb.value).join(','),
    objetivos: document.getElementById('objetivos').value.trim(),
    modalidade: document.getElementById('modalidade').value,
    // Campos condicionais por modalidade — só enviados quando a modalidade os exibe
    distribuicaoHibrida: /* … */,
    cargaSincronaPorAula: /* … */,
    proporcaoTeoricoPratico: document.getElementById('proporcaoTeoricoPratico').value.trim(),
    preRequisitos: document.getElementById('preRequisitos').value.trim(),
    pastaProjeto: document.getElementById('pastaProjeto').value.trim()
  };
```

### Convenções do repositório a seguir

- **Comentários JSDoc em português** em toda função alterada.
- **`server.js` não usa `console.*`** — use `logger.info` / `logger.warn`.
- A correção é no **servidor**, não no frontend. Mandar os três campos no payload
  da Etapa 1 "resolveria" o sintoma e deixaria a rota com a mesma armadilha para
  o próximo campo que alguma outra rota passe a gravar.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes (tudo) | `npm test` | 65 suítes, 995 testes, exit 0 |
| Testes (filtrado) | `npm test -- orientacoes` | verde |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `server.js`
- `tests/integration/exemplos-artefato.test.js` (acrescentar testes) **ou** um
  arquivo novo `tests/integration/config-preserva-etapa5.test.js`, a seu critério
  — prefira o arquivo novo se os testes ficarem com mais de ~60 linhas.

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `public/app.js` — o payload da Etapa 1 **não** deve passar a carregar os três
  campos. A tela da Etapa 1 não os exibe; mandá-los dali seria enviar valores que
  o usuário não está vendo nem editando naquele momento.
- `POST /api/orientacoes` — está correta.
- O nome da rota `/api/orientacoes`, que já ficou estreito para o que grava. Há
  um comentário em `server.js:2595-2598` explicando por que renomeá-la custa mais
  do que vale (contagens de endpoints no `PROJECT.md §2.1/§3.3`, tabela do
  `README.md`, chamada no front). Não renomeie.
- A lógica de `conteudoMudou` e de `sess._precisaGerarEmenta`.

## Git

- Branch: `advisor/026-config-preserva-etapa5`
- Commit **em português**, imperativo, no estilo do `git log`. Exemplo real:
  "Faz o consolidado em memória refletir o disco".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: escrever o teste que falha hoje

Antes de corrigir, escreva o teste de integração e **confirme que falha**.

Roteiro do teste (supertest, com `jest.mock('openai')` como nas demais suítes de
integração — veja `tests/integration/exemplos-artefato.test.js:12-19` para o
cabeçalho padrão e a montagem de pasta temporária):

1. `POST /api/config` com uma configuração válida.
2. `POST /api/orientacoes` com `{ orientacoes: 'texto do instrutor', exemplosEscopo: 'aula', exemplosQtd: 3 }`.
3. `POST /api/config` **de novo**, com a mesma configuração e `duracao` alterada
   (simula o usuário voltando à Etapa 1 para corrigir um campo).
4. Asserte que os três campos sobreviveram. Use o agente do supertest para manter
   o cookie de sessão entre as chamadas (`const agent = request.agent(app)`), como
   as demais suítes de integração fazem.

Como inspecionar o resultado: leia `projeto.json` da pasta temporária do teste,
ou use uma rota de leitura já existente. Não acrescente rota nova para isto.

**Verifique**: `npm test -- <o teste novo>` → **falha**, mostrando os três campos
ausentes ou revertidos ao padrão.

### Passo 2: preservar, na rota, os campos de que ela não é dona

Em `server.js`, substitua a atribuição da linha 2574 por uma que preserve
explicitamente os campos que pertencem a outras rotas. Forma alvo:

```js
  // `sess.config = req.body` substituía o objeto inteiro, e o payload da Etapa 1
  // não carrega os campos que a Etapa 5 grava por `POST /api/orientacoes`.
  // Resultado: voltar à Etapa 1 para corrigir um campo apagava, em silêncio, as
  // orientações ao instrutor e a escolha de exemplos. Preservados por nome, e
  // não por merge cego, para que o próximo campo de outra rota precise ser
  // acrescentado aqui de propósito — e não herde a armadilha.
  const DE_OUTRAS_ROTAS = ['orientacoes', 'exemplosEscopo', 'exemplosQtd'];
  const preservados = {};
  for (const k of DE_OUTRAS_ROTAS) {
    if (sess.config?.[k] !== undefined) preservados[k] = sess.config[k];
  }
  sess.config = { ...req.body, ...preservados };
```

Dois detalhes que importam:

- `...preservados` vem **depois** de `...req.body`: se um dia o payload da Etapa 1
  passar a mandar um desses campos, o valor já gravado continua vencendo, e a
  rota dona continua sendo a única a alterá-lo.
- Só preserva o que está definido, para não injetar chaves `undefined` no
  `projeto.json`.

**Verifique**: `npm test -- <o teste do Passo 1>` → passa.

### Passo 3: conferir que a Etapa 1 continua podendo limpar os campos que são dela

A correção não pode impedir o usuário de esvaziar um campo da Etapa 1 (por
exemplo, apagar os pré-requisitos). Acrescente um teste: `POST /api/config` com
`preRequisitos: ''` grava string vazia, e não o valor anterior.

**Verifique**: `npm test` → 65 suítes verdes.

### Passo 4: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro. Se `docs/tutoriais/catalogo-de-prompts.md`
mudou, inclua-o no commit.

## Plano de teste

Testes novos, seguindo o padrão estrutural de
`tests/integration/exemplos-artefato.test.js` (mock da OpenAI, pasta temporária
em `os.tmpdir()`, `request.agent(app)` para manter a sessão):

1. Re-submeter `/api/config` preserva `orientacoes`.
2. Re-submeter `/api/config` preserva `exemplosEscopo` e `exemplosQtd`,
   **inclusive com `exemplosQtd: 0`** — o zero é escolha legítima, e um teste que
   só usa 3 não pegaria uma correção que trate 0 como ausência.
3. Re-submeter `/api/config` continua gravando os campos que são dele, inclusive
   esvaziando um campo opcional (Passo 3).
4. Um projeto que nunca chamou `/api/orientacoes` não ganha chaves `undefined` no
   `projeto.json` depois de dois `POST /api/config`.

Verificação: `npm test` → 65 suítes verdes, com **pelo menos 4 testes a mais**.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 999
- [ ] `grep -n "sess.config = req.body;" server.js` não retorna nada
- [ ] `grep -n "exemplosEscopo" public/app.js | wc -l` tem o mesmo valor de antes da mudança (o frontend não foi tocado)
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- O código nos pontos de "Estado atual" não bate com os trechos citados.
- O teste do Passo 1 **passar** antes da correção. Significa que o cenário não
  foi reproduzido — provavelmente a sessão não está sendo mantida entre as
  requisições (use `request.agent(app)`, não `request(app)`).
- `grep -n "sess\.config\.[a-zA-Z]* *=" server.js` revelar um quarto campo
  gravado fora de `/api/config` que não está em `DE_OUTRAS_ROTAS`. Reporte o
  campo em vez de acrescentá-lo por conta própria — pode haver um motivo para
  ele dever mesmo ser reiniciado.
- Algum teste existente passar a falhar.
- A correção parecer exigir mexer em `public/app.js`.

## Notas de manutenção

- **O que vai interagir com isto**: toda rota futura que grave em `sess.config`.
  A lista `DE_OUTRAS_ROTAS` é o ponto único que precisa crescer junto, e o
  comentário acima dela diz isso. Um merge cego (`{ ...sess.config, ...req.body }`)
  resolveria o caso de hoje sem essa disciplina, mas também impediria a Etapa 1
  de esvaziar os próprios campos — por isso a lista explícita.
- **O que o revisor deve olhar**: a ordem do spread. `...preservados` depois de
  `...req.body` é o que mantém a rota dona no comando; invertido, o payload da
  Etapa 1 voltaria a poder sobrescrever.
- **Deliberadamente fora**: renomear `/api/orientacoes` para algo que descreva o
  que ela realmente grava. O custo está documentado em `server.js:2595-2598`.
