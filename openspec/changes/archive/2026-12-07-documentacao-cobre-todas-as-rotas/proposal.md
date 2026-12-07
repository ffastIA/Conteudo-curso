## Why

O `PROJECT.md` é o que o `CLAUDE.md` chama de "guia canônico". Ele não descreve
**7 das 37 rotas** do servidor — e quatro delas são uma etapa inteira do
produto.

**A Etapa 2.5 (Curadoria de Temas) nunca apareceu no `PROJECT.md`.**
`git log -S "curadoria" -- PROJECT.md` não retorna nada. A etapa tem 4 rotas, 4
capabilities em `openspec/specs/`, 2 skills agrupadas em "Etapa 2.5" no gerador
do catálogo, dois arquivos persistidos em `scr/` e um gate: `/api/plano-ensino`
responde 400 sem catálogo aprovado. O commit que adicionou a spec (`806ec2d`)
mexeu no `PROJECT.md` em exatamente uma linha — a contagem de capabilities.

As outras três rotas ausentes são `/api/aulas`, `/api/orientacoes` e
`/api/conteudo/preview/aprovar`.

**Por que o teste não pegou.** `tests/unit/docs-sincronizadas.test.js` exige que
o *número* de rotas declarado no `PROJECT.md` bata com o servidor, e que toda
rota apareça no **README**. Nunca exigiu que o `PROJECT.md` descrevesse a
funcionalidade. Uma etapa inteira pode entrar com o `PROJECT.md` atualizado em
um dígito e o gate continua verde — foi literalmente o que aconteceu.

**E uma spec contradiz o teste.** O requisito "README cobre todas as etapas e
endpoints" ainda diz que o `README.md` SHALL descrever as Etapas 1 a 10, com um
cenário exigindo as Etapas 9 e 10. As três etapas saíram do produto em
`6a2470d`, e `docs-sincronizadas.test.js` hoje assegura o oposto: que o README
**não** descreva 9 e 10. A change `repositorio-publico-seguro` aposentou as 5
specs das funcionalidades removidas e deixou passar esta, que não é delas mas
as exigia.

## What Changes

- **O `PROJECT.md` passa a descrever a Etapa 2.5**: linha na tabela do pipeline
  com as 4 rotas, as 2 skills na tabela de skills, os dois arquivos em `scr/`, o
  campo `catalogoTemas` no modelo de sessão e o gate do plano de ensino.
- **As três rotas restantes entram** no parágrafo de endpoints transversais e na
  descrição da Etapa 5.
- **A contagem de testes do gap G07 é atualizada** (dizia "63 suítes e 923
  testes em 2026-11-05"; hoje são 57 e 876, menos porque as suítes de slides e
  vídeo saíram com as etapas).
- **O teste passa a exigir que toda rota do servidor apareça também no
  `PROJECT.md`**, não só no README — fechando o buraco que deixou a Etapa 2.5
  invisível por tanto tempo.
- **O requisito do README é corrigido** para as etapas que existem (0 a 7, mais
  a 2.5), em vez de 1 a 10.

## Capabilities

### Modified Capabilities

- `project-documentation`: o `PROJECT.md` passa a ter de cobrir todas as rotas,
  e a exigência sobre o README deixa de citar etapas removidas do produto.

## Non-goals

- Reescrever a documentação da Etapa 2.5 em profundidade (tutorial, exemplos de
  catálogo). O que entra é o que o `PROJECT.md` dá às demais etapas: rotas,
  skills, artefatos, modelo de dados e dependências.
- Alterar qualquer comportamento da curadoria. Esta change é só documentação e
  uma asserção de teste.
- Renumerar as etapas. A Etapa 2.5 continua 2.5, como já está na UI
  (`data-step="25"`) e no gerador do catálogo.
- Nenhuma dependência npm nova.

## Impact

- `PROJECT.md` — tabela do pipeline, tabela de skills, endpoints transversais,
  modelo de dados da sessão, mapa de arquivos de `scr/` e o gap G07
- `tests/unit/docs-sincronizadas.test.js` — asserção nova
- `openspec/specs/project-documentation/spec.md` — dois requisitos modificados
