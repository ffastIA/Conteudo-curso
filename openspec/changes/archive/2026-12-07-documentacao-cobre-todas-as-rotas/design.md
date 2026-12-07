## Decisão: a asserção checa rotas, não prosa

O teste novo exige que a string de cada rota (`/api/curadoria/extrair`) apareça
em algum lugar do `PROJECT.md`. Não tenta avaliar se a descrição é boa — isso
nenhum teste faz bem.

É deliberadamente o mesmo critério já aplicado ao README, e pela mesma razão:
é falseável, roda em milissegundos e pega exatamente a classe de erro que
aconteceu aqui — funcionalidade entra, documento canônico não acompanha. Um
critério mais ambicioso ("a etapa tem um parágrafo explicativo") seria
impossível de verificar e viraria ruído.

O limite é honesto e vale registrar: alguém pode satisfazer o teste colando uma
linha com a rota. Mas isso é uma escolha deliberada de quem escreve, não um
descuido — e descuido era o problema.

## Decisão: por que a contagem de rotas sozinha não bastava

O teste já exigia que o `PROJECT.md` declarasse o número certo de handlers
(37 hoje) com o comando que o reproduz. Parece suficiente e não é: a contagem
vem de um `grep` sobre o `server.js`, então ela acompanha o código
automaticamente assim que alguém atualiza o número — sem que ninguém precise
descrever a rota nova.

Foi o que ocorreu em `806ec2d`: o autor atualizou a contagem, o teste ficou
verde, e quatro rotas entraram sem uma palavra sobre o que fazem. A asserção
nova é o complemento: a contagem garante que o número está certo, a lista
garante que cada item existe.

## Decisão: corrigir o requisito do README junto

O requisito "README cobre todas as etapas e endpoints" exige as Etapas 1 a 10.
As Etapas 8, 9 e 10 saíram do produto em `6a2470d`, e o
`docs-sincronizadas.test.js` hoje assegura que o README **não** as descreva.
Spec e teste estão em contradição direta desde então.

Poderia virar change separada. Entra aqui porque é o mesmo requisito, o mesmo
arquivo e o mesmo tipo de erro — documento normativo que descreve um sistema
que não existe mais. Separar criaria duas changes que se tocam para nada.

A oportunidade de pegar isso era a change `repositorio-publico-seguro`, que
aposentou as 5 specs das funcionalidades removidas. Ela olhou para as specs
*das* funcionalidades e não para as specs que *falavam delas* — vale como nota
para a próxima remoção de capability: buscar o nome da funcionalidade em
`openspec/specs/` inteiro, não só o diretório dela.

## O que a Etapa 2.5 é, para quem for escrever a documentação

Fica entre a pesquisa web (Etapa 2) e o plano de ensino (Etapa 3):

1. `GET /api/curadoria/extrair` (SSE) — extrai tópicos de cada consulta da
   pesquisa, mais uma pesquisa dedicada aos objetivos do curso
   (`curadoria-pesquisa-objetivos`); grava `scr/topicos_por_pesquisa.json`.
2. `GET /api/curadoria/consolidar` (SSE) — consolida em catálogo único
   classificado por nível (`consolidarCatalogoSkill`); grava
   `scr/catalogo_temas.json`.
3. A tela pausa o fluxo: o usuário marca por checkbox quais temas entram e
   ajusta o nível de cada um.
4. `POST /api/curadoria/confirmar` — grava as decisões no catálogo.
5. `GET /api/curadoria/pesquisa-complementar?tema=X` (SSE) — pesquisa um tema
   que faltou e acrescenta ao catálogo (409 se já existir).

O gate: `GET /api/plano-ensino` responde **400** sem `catalogo_temas.json`, e
**400** se nenhum tema estiver selecionado. Por isso a etapa é obrigatória, não
opcional como eram as antigas 8–10 — e é exatamente o tipo de dependência que
precisa estar no guia canônico.
