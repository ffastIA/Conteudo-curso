# Plan 030: Reconciliar o registro OpenSpec e o PROJECT.md com o sistema que existe

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- openspec/specs/ PROJECT.md server.js tests/unit/docs-sincronizadas.test.js`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P2
- **Esforço**: M
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: docs
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

`PROJECT.md:81-85` declara `openspec/specs/` a **fonte de verdade** do projeto e
manda preferi-la ao próprio PROJECT.md quando as duas divergirem. Isso torna
cada afirmação falsa nos specs mais cara do que parece: não é documentação
desatualizada, é um requisito vigente apontando para o lugar errado.

Hoje há quatro problemas, todos no mesmo tema — o registro não acompanhou o que
o código fez:

**A. Seis specs canônicos ainda exigem Gamma, HeyGen e slides**, removidos de
propósito em `6a2470d`. Os specs autônomos (`slides-generation`,
`video-avatar-generation`, `video-script-generation`, `heygen-*`) foram
deletados; as requirements espalhadas **dentro** dos specs sobreviventes não.
Um caso é uma contradição direta: `openspec/specs/project-documentation/spec.md:7`
manda o README nomear `gpt-4o-search-preview` e documentar `/api/slides`, e
`tests/unit/docs-sincronizadas.test.js:92` faz
`expect(readme).not.toContain('gpt-4o-search-preview')`. **O spec canônico exige
o que a suíte proíbe**, e as duas coisas estão verdes porque `openspec validate
--specs` só confere estrutura (58 passed, 0 failed) e não sabe o que o código faz.

**B. `PROJECT.md` §4 descreve o teto de tokens que §3.4 diz ter sido
substituído.** §4 afirma "teto uniforme de saída por aula `MAX_TOKENS_AULA =
16.000`"; §3.4, escrita nos commits deste intervalo, afirma que o `max_tokens`
"é derivado do tamanho declarado no pedido, não um número fixo por etapa". O
código concorda com §3.4. §4 é a seção que um agente lê para saber o contrato de
tokens — quem a ler vai dimensionar uma mudança da Etapa 5 em cima de um teto
uniforme que não existe mais.

**C. `PROJECT.md` §2.2 "Changes OpenSpec ativas" aponta 100% para o passado.**
Lista doze changes como "já implementadas, ainda não arquivadas" — todas estão em
`openspec/changes/archive/2026-10-25-*` — e **não menciona nenhuma** das quatro
realmente ativas, que são justamente as que mudaram a Etapa 5 e aguardam
verificação manual do dono.

**D. O contador de testes do gap G07 ficou para trás** (57 suítes / 876 testes
contra 65 / 995 reais), e a linha já empilha três instantâneos históricos.

## Estado atual

### Arquivos envolvidos

- `openspec/specs/` — sete arquivos com resíduo (item A).
- `PROJECT.md` — §2.2 (item C), §4 (item B), gap G07 (item D).
- `server.js:393-394` — um comentário que ficou junto com o item B. **Só
  comentário**; este plano não altera uma linha de lógica.
- `tests/unit/docs-sincronizadas.test.js` — onde entram os testes-guarda.

### Item A — o mapa exato do resíduo

Rode isto para ver as 18 linhas:

```
grep -rniE "gamma|heygen|/api/slides|video-avatar|roteiro/gerar|GAMMA_TEMPLATE" openspec/specs/
```

Resultado esperado hoje, por arquivo:

| Arquivo | Linhas | O que é |
|---|---|---|
| `project-documentation/spec.md` | 11 | requirement "README fiel ao sistema real" (começa em `:6`) exige slides e `gpt-4o-search-preview` |
| `resumable-generation/spec.md` | 50, 51, 58 | requirement "Retomada de polling Gamma e HeyGen" (`generationId`/`videoId`, inexistentes) |
| `sse-error-contract/spec.md` | 21, 25, 33 | cenários sobre `/api/slides/gerar`, `/api/slides/parametros`, `/api/roteiro/gerar`, `/api/video-avatar/*` |
| `docx-rich-formatting/spec.md` | 35, 36, 39 | requirement inteira sobre `GAMMA_TEMPLATE_PROMPTS`, constante inexistente |
| `research-grounded-content/spec.md` | 86 | prompt de slides ao Gamma |
| `llm-observability/spec.md` | 38, 39 | spans do HeyGen |
| `langfuse-trace-attributes/spec.md` | 14, 41, 48, 49, 89 | `custo_heygen_usd` e exemplos do HeyGen |

**Atenção em `langfuse-trace-attributes/spec.md:41`**: ali
`definirMetadadoTrace` **continua existindo** e só o *exemplo* é do HeyGen.
Troque o exemplo; não apague a requirement.

**Atenção em `project-documentation/spec.md`**: a requirement que começa em `:6`
("README fiel ao sistema real") foi **substituída** pela requirement de `:54`,
que diz o contrário (0–7, sem slides, referência a `6a2470d`). As duas convivem
no mesmo arquivo. A correção é **apagar a de `:6` inteira**, não editá-la — a
`:54` já faz o trabalho.

### Item B — `PROJECT.md:282`

```
> Tokens: teto uniforme de saída por aula `MAX_TOKENS_AULA = 16.000` (ambos os
```

Contra `PROJECT.md:146-151` (§3.4):

> O `max_tokens` de cada chamada de geração é **derivado do tamanho declarado no
> pedido**, não um número fixo por etapa.

E contra o código: `server.js:4514` calcula
`orcamentoDeSaida(s.meta + exemplos × palavrasPorExemplo())` por seção;
`MAX_TOKENS_AULA` (`server.js:403`) virou o **teto** do orçamento, não o valor
pedido. No modo padrão (`secoes`) nenhuma chamada de conteúdo usa mais um valor
uniforme.

O comentário do código ficou junto, em `server.js:393-394`:

```js
// Teto de tokens de saída por aula, uniforme em todas as gerações de conteúdo
// (streaming e web-search).
```

Ainda na §4, o `CourseConfig` (`PROJECT.md:262-273`) **não lista**
`exemplosEscopo` nem `exemplosQtd`, que `server.js:2608-2609` grava em
`sess.config` e `server.js:481-488` lê. Isso importa além da documentação: o
plano 026 usa esse modelo de dados como contrato.

### Item C — `PROJECT.md:73-80`

Lista `verificacao-pesquisa-e-prazos`, `pesquisa-web-real`,
`observabilidade-langfuse`, `conteudo-completo-por-secoes`,
`conteudo-fundamentado-em-pesquisa`, `avaliacao-conteudo-integral`,
`geracao-retomavel`, `endurecer-fronteira-local`, `custo-e-logs`,
`docx-markdown-completo`, `docs-sincronizadas` e `base-de-testes-realista`.

Confirmado por `ls openspec/changes/archive/`: estão todas em
`archive/2026-10-25-*`.

As realmente ativas, por `ls openspec/changes/ | grep -v archive`:

```
exemplos-como-artefato
reconexao-sse-geracao          (31/35 tarefas)
secao-como-parte-da-aula       (25/26 tarefas)
teto-de-objetivos-por-aula
```

### Item D — `PROJECT.md:548`

A linha do gap G07 diz "57 suítes e 876 testes em 2026-12-07; eram 63 e 923 em
2026-11-05 — a queda é a remoção das suítes de slides e vídeo…". O real hoje é
**65 suítes / 995 testes**.

### Convenções do repositório a seguir

- **Formato dos specs**: requirement começa com `### Requirement: <nome>`, o
  corpo tem `SHALL`/`MUST` **na primeira linha**, e os cenários são
  `#### Scenario: <nome>` com `- **WHEN**` / `- **THEN**`. Ao remover, remova o
  bloco inteiro (cabeçalho + corpo + cenários), nunca deixe um cabeçalho órfão.
- `tests/unit/docs-sincronizadas.test.js` é o lugar canônico dos testes-guarda de
  documentação. Ele já protege a contagem de rotas, de skills e de capabilities.
- Mudanças em `PROJECT.md §2.1/§3.3` e na tabela de rotas do `README.md` são
  auditadas por esse teste — **este plano não mexe em rotas**, então aquelas
  contagens não devem mudar.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Validar specs | `npx openspec validate --specs` | 58 passed, 0 failed |
| Testes | `npm test` | 65 suítes, exit 0 |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |
| Mapa do resíduo | `grep -rniE "gamma\|heygen\|/api/slides\|video-avatar\|roteiro/gerar\|GAMMA_TEMPLATE" openspec/specs/` | vazio no fim |

## Escopo

**Em escopo**:
- `openspec/specs/project-documentation/spec.md`
- `openspec/specs/resumable-generation/spec.md`
- `openspec/specs/sse-error-contract/spec.md`
- `openspec/specs/docx-rich-formatting/spec.md`
- `openspec/specs/research-grounded-content/spec.md`
- `openspec/specs/llm-observability/spec.md`
- `openspec/specs/langfuse-trace-attributes/spec.md`
- `PROJECT.md`
- `server.js` — **apenas o comentário de `:393-394`**. Nenhuma linha de lógica.
- `tests/unit/docs-sincronizadas.test.js`

**Fora de escopo** (NÃO toque):
- `openspec/changes/` e `openspec/changes/archive/` — as quatro changes ativas
  aguardam **verificação manual do dono** e não devem ser arquivadas, editadas
  nem sincronizadas por este plano.
- Qualquer lógica de `server.js`. Se você se vir alterando algo que não seja
  texto de comentário, pare.
- `README.md` — já está correto (é o spec que está errado, não ele).
- O suporte a importação de `.docx` legado em `server.js:5284-5366`
  (`roteiroAvatar{NN}`). É **deliberado**: um projeto antigo pode ter esse
  arquivo em disco, e há teste próprio em `tests/unit/detect-stage.test.js:40`.
- As chaves mortas (`heygenConfig`, `slidesGerados`, `videosAvatarGerados`…) em
  `docs/baseline/capcut/projeto.json`. Verificado: nenhum código as lê; apagá-las
  é cosmético e arrisca `scripts/calibrar-fator-tokens.js`, que lê essa pasta.
- Mudar a contagem de rotas em `PROJECT.md §2.1/§3.3` ou a tabela do `README.md`.

## Git

- Branch: `advisor/030-registro-reconciliado`
- **Quatro commits**, um por item (A, B, C, D), em português e no imperativo.
  Exemplo real: "Documenta a Etapa 2.5 no PROJECT.md e fecha o buraco que a
  escondia".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1 (A): limpar os specs canônicos

Para cada arquivo da tabela do item A, remova as requirements e cenários mortos.
Regras:

- Remova o **bloco inteiro** (`### Requirement:` + corpo + todos os
  `#### Scenario:` dele). Nunca deixe cabeçalho sem corpo nem cenário órfão.
- Em `project-documentation/spec.md`: apague a requirement que começa em `:6`
  **inteira**. A de `:54` já a substitui.
- Em `langfuse-trace-attributes/spec.md:41`: **não apague** — `definirMetadadoTrace`
  existe. Troque só o exemplo do HeyGen por um atributo vivo (pegue um de
  `observabilidade.js` ou dos outros cenários do mesmo arquivo).
- Se um arquivo ficar sem nenhuma requirement depois da remoção, **pare e
  reporte** — apagar um spec inteiro é decisão do dono, não deste plano.

**Verifique**:
- `npx openspec validate --specs` → **58 passed, 0 failed** (o mesmo de antes; se
  o número de specs mudar, você apagou um arquivo — PARADA)
- `grep -rniE "gamma|heygen|/api/slides|video-avatar|roteiro/gerar|GAMMA_TEMPLATE" openspec/specs/` → **vazio**

**Commit A**.

### Passo 2 (A): travar com um teste-guarda

Em `tests/unit/docs-sincronizadas.test.js`, acrescente um teste que falhe se
`openspec/specs/` voltar a mencionar funcionalidade removida:

```js
  test('os specs canônicos não descrevem funcionalidade removida em 6a2470d', () => {
    // Gamma, HeyGen, slides e vídeo-avatar saíram do produto. Os specs autônomos
    // foram apagados; as requirements espalhadas dentro dos specs sobreviventes
    // tinham ficado, e `openspec validate --specs` não as detecta (a validação é
    // estrutural, não semântica).
    const proibidos = /gamma|heygen|\/api\/slides|video-avatar|GAMMA_TEMPLATE/i;
    // … percorrer openspec/specs/**/spec.md e asserir que nenhum casa
  });
```

Leia um exemplar do arquivo antes de escrever — ele já tem helpers de leitura de
diretório; reuse em vez de criar outro.

**Verifique**: `npm test -- docs-sincronizadas` → verde. Depois acrescente
temporariamente a palavra `heygen` a um spec e confirme que o teste **falha**;
remova.

**Commit A** (emende no anterior ou faça um segundo; sua escolha).

### Passo 3 (B): corrigir §4 e o comentário do código

Em `PROJECT.md`:

1. Reescreva o parágrafo de `:282` para descrever `MAX_TOKENS_AULA` como **teto**
   do orçamento, não como valor pedido, e apontar §3.4 como a regra. Não duplique
   §3.4 — referencie.
2. No `CourseConfig` (`:262-273`), acrescente `exemplosEscopo`
   (`'objetivo' | 'aula'`) e `exemplosQtd` (`0..3`), com uma linha dizendo que são
   gravados por `POST /api/orientacoes`.

Em `server.js:393-394`, corrija o comentário: `MAX_TOKENS_AULA` não é mais
"uniforme em todas as gerações de conteúdo" — é o teto contra o qual o orçamento
derivado da meta é limitado.

**Verifique**:
- `grep -n "teto uniforme de saída por aula" PROJECT.md` → vazio
- `grep -c "exemplosEscopo\|exemplosQtd" PROJECT.md` → ≥ 2
- `npm test` → verde
- `git diff server.js` → **só linhas de comentário**

**Commit B**.

### Passo 4 (C): §2.2 passa a dizer o presente

Substitua a lista de `PROJECT.md:73-80` pelas quatro changes ativas, com o
estado de cada uma:

```
exemplos-como-artefato
reconexao-sse-geracao          (31/35 tarefas)
secao-como-parte-da-aula       (25/26 tarefas)
teto-de-objetivos-por-aula
```

Confira os números com `openspec status --change "<nome>"` antes de escrever;
não copie deste plano sem verificar.

Diga também que as changes de 2026-10 foram arquivadas em
`openspec/changes/archive/2026-10-25-*`, para quem procurar pelos nomes antigos
achar.

**Verifique**: `grep -c "custo-e-logs\|docx-markdown-completo" PROJECT.md` → `0`
na seção §2.2 (podem continuar aparecendo em notas históricas de outras seções;
confira o contexto antes de apagar).

**Commit C**.

### Passo 5 (C): travar §2.2 com um teste-guarda

Acrescente a `tests/unit/docs-sincronizadas.test.js` um teste que compare
`ls openspec/changes/` (menos `archive`) com os nomes citados em §2.2 — a mesma
técnica que já protege a contagem de rotas.

É este teste que impede o item C de voltar: a lista é escrita à mão e vai
envelhecer de novo sem ele.

**Verifique**: `npm test -- docs-sincronizadas` → verde. Crie um diretório
temporário em `openspec/changes/` e confirme que o teste falha; remova.

**Commit C**.

### Passo 6 (D): tirar o contador defasado

Em `PROJECT.md:548`, troque os números por "confira com `npm test`". Mova a
explicação histórica da queda (remoção das suítes de slides e vídeo em
`6a2470d`) para a nota dessa decisão, ou simplesmente apague — ela já está
registrada no histórico do git.

**Não** acrescente um teste-guarda para este número: ele muda a cada mudança de
suíte, e carimbá-lo criaria atrito em toda alteração de teste. A correção certa
é não ter número ali.

**Verifique**: `grep -n "57 suítes\|876 testes" PROJECT.md` → vazio.

**Commit D**.

### Passo 7: fechar a mudança

```
npx openspec validate --specs && npm run lint:docs && npm run docs && npm test
```

Os quatro precisam terminar sem erro.

## Plano de teste

Testes novos em `tests/unit/docs-sincronizadas.test.js`, seguindo o padrão dos
testes de sincronia que já existem nesse arquivo:

1. Nenhum arquivo de `openspec/specs/` menciona Gamma, HeyGen, `/api/slides`,
   `video-avatar` ou `GAMMA_TEMPLATE` (Passo 2).
2. A lista de changes ativas de `PROJECT.md §2.2` bate com o conteúdo de
   `openspec/changes/` menos `archive` (Passo 5).

Ambos precisam ser verificados **contra a falha**: introduza temporariamente a
condição que eles proíbem e confirme que ficam vermelhos.

Verificação: `npm test` → 65 suítes verdes, com 2 testes a mais.

## Critérios de pronto

Todos devem valer:

- [ ] `npx openspec validate --specs` → 58 passed, 0 failed (mesmo número de antes)
- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0; total de testes ≥ 997
- [ ] `grep -rniE "gamma|heygen|/api/slides|video-avatar|GAMMA_TEMPLATE" openspec/specs/` → vazio
- [ ] `grep -n "gpt-4o-search-preview" openspec/specs/project-documentation/spec.md` → vazio
- [ ] `grep -n "teto uniforme de saída por aula" PROJECT.md` → vazio
- [ ] `grep -n "57 suítes" PROJECT.md` → vazio
- [ ] `git diff server.js` mostra **apenas linhas de comentário**
- [ ] `ls openspec/changes/ | grep -v archive | wc -l` → ainda `4` (nenhuma change foi arquivada)
- [ ] `git log --oneline` mostra 4 commits (A, B, C, D)
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- Remover as requirements mortas deixar algum spec **sem nenhuma requirement**.
  Apagar um spec inteiro é decisão do dono.
- `npx openspec validate --specs` passar a reportar um número de specs diferente
  de 58.
- Você se vir editando `openspec/changes/` — inclusive arquivando uma change.
  As quatro ativas aguardam verificação manual do dono.
- Você se vir alterando lógica em `server.js`. Este plano toca um comentário e
  nada mais.
- Um teste-guarda novo passar antes de você introduzir a violação que ele
  proíbe. Significa que ele não está lendo os arquivos que acha que lê.
- A contagem de rotas de `PROJECT.md §2.1/§3.3` ou a tabela do `README.md`
  precisar mudar. Não deveria: este plano não mexe em rotas.

## Notas de manutenção

- **O que vai interagir com isto**: o arquivamento das quatro changes ativas. Ao
  arquivá-las, as deltas de `openspec/changes/*/specs/` são sincronizadas para
  `openspec/specs/` — e é nesse momento que "exemplos como artefato", "teto de
  objetivos" e o dimensionamento por objetivo passam a existir nos specs
  canônicos. Hoje eles **não** estão lá, e isso é o workflow funcionando, não um
  buraco.
- **O que o revisor deve olhar**: os dois testes-guarda. Sem eles este plano é
  uma limpeza que envelhece de novo em três meses — foi exatamente o que
  aconteceu entre `6a2470d` e hoje.
- **Por que o item D não ganhou teste-guarda**: carimbar a contagem de testes
  criaria atrito em toda alteração de suíte. A correção certa é não ter o número
  no documento.
