# Plan 006: Alinhar a documentação ao sistema que existe hoje (Etapas 8–10 foram removidas)

> **SUPERADO em 2026-12-07** pela change OpenSpec `repositorio-publico-seguro`,
> que executou este escopo e foi além: as variáveis `GAMMA_*`/`HEYGEN_*` saíram
> do `.env.example` (ver abaixo), as 5 specs foram **aposentadas** em vez de
> movidas, e o `PromptRoteiro.docx` saiu do versionamento. **Não execute este
> plano** — ele fica como registro do diagnóstico.


> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat 302f001..HEAD -- PROJECT.md README.md .env.example .gitignore openspec/specs tests/unit/docs-sincronizadas.test.js`
> Se algum arquivo em escopo mudou desde este plano, compare os trechos de
> "Estado atual" com o código vivo antes de prosseguir; divergência = STOP.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: docs
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O commit `6a2470d` ("Remove funcionalidades Slides/Roteiros/Vídeo") apagou três
etapas inteiras do pipeline e ~20 endpoints. A documentação não acompanhou:
`PROJECT.md` ainda lista as Etapas 8, 9 e 10 como "✅ Implementado", o `README.md`
tem 20 linhas de rotas que não existem, e `openspec/specs/` guarda 5 capabilities
de funcionalidades deletadas — dentro de uma árvore que o próprio `PROJECT.md`
chama de "fonte de verdade".

O custo é concreto e recorrente: `CLAUDE.md:3` manda **todo contribuidor e todo
agente** ler o `PROJECT.md` antes de qualquer mudança. Hoje ele descreve um terço
de produto inexistente. Um agente mandado "corrigir a etapa de slides" vai
procurar código que não existe — ou reconstruí-lo. Quando isso estiver corrigido,
a documentação volta a ser um mapa confiável e um teste impede a recaída.

## Estado atual

Arquivos envolvidos e seu papel:

- `PROJECT.md` — guia canônico do projeto (487 linhas). Contém a drift.
- `README.md` — guia de uso e tabela de endpoints (185 linhas). Contém 20 linhas fantasma.
- `.env.example` — documentação das variáveis de ambiente.
- `tests/unit/docs-sincronizadas.test.js` — guarda automática contra drift; hoje incompleta.
- `openspec/specs/` — 65 diretórios de capability; 5 descrevem features removidas.

**Verifique você mesmo que as rotas não existem** (este é o fato central):

```bash
grep -oE "^\s*app\.(get|post)\('/api/[^']+'" server.js | grep -iE "slides|heygen|roteiro|video|estilos-visuais"
# Esperado: NENHUMA saída. As 37 rotas vão de /api/bncc a /api/finalizar-conteudo.
```

Trechos obsoletos, com localização exata:

- `PROJECT.md:31` — linha da tabela: `| 8 | Slides (via API do Gamma) | GET /api/estilos-visuais, ... | ✅ Implementado |`
- `PROJECT.md:32-33` — idem para Etapa 9 (Roteiros) e Etapa 10 (Vídeo/HeyGen)
- `PROJECT.md:39` — prosa: "Diferente das etapas 8 e 9, a Etapa 10..."
- `PROJECT.md:9` — descrição do produto cita "slides de apresentação (`.pptx`, via API do Gamma)" e "roteiros de vídeo"
- `PROJECT.md:85-86` — bloco da stack: linhas `Slides:` (Gamma) e `Vídeo:` (HeyGen)
- `PROJECT.md:101-102` — tabela de modelos: linhas da API do Gamma e da API do HeyGen
- `PROJECT.md:124` — mapa de arquivos: `PromptRoteiro.docx — ... lido em runtime` (nada lê este arquivo)
- `PROJECT.md:129` — `openspec/specs/ — 63 capabilities canônicas` (há 65 diretórios hoje)
- `PROJECT.md:210-228` — campos de sessão `estiloVisual`, `slidesPendente`, `roteiroBlocos`, `slidesTemplate`, `geracoesExternas`, `custoHeygenUsd` — nenhum é escrito por código vivo
- `PROJECT.md:291-296` — skills `estiloVisualSkill`, `roteiroSkill`, `roteiroAvatarSkill` (não existem em `skills.js`)
- `PROJECT.md:367-370` — árvore de saídas com `aula01_slides.pptx`, `roteiro01.docx`, `videos/aula01_video.mp4`
- `PROJECT.md:393` — parágrafo inteiro sobre consumo do HeyGen
- `PROJECT.md:447` (gap G07) — "63 suítes e 923 testes em 2026-11-05". Real hoje: **56 suítes e 869 testes**
- `PROJECT.md:62-69` (§2.2) — lista 12 changes como "ativas"; todas estão em `openspec/changes/archive/2026-10-25-*`. As duas realmente ativas em `openspec/changes/` são `reconexao-sse-geracao` e `secao-como-parte-da-aula`
- `README.md:116-137` — 20 linhas da tabela de endpoints apontando para rotas inexistentes
- `README.md:8` e `:149` — prometem exportação `.pptx`
- `README.md:45-47` — documentam `GAMMA_TEMPLATE_PROMPTS`
- `.gitignore:31-33` — exceção `!PromptRoteiro.docx` justificada como "lido em runtime pela Etapa 9 (Roteiros)"

Por que a guarda automática não pegou (leia antes do Passo 5):

```js
// tests/unit/docs-sincronizadas.test.js:19-26 — confere só o TOTAL
const m = project.match(/registra (\d+) handlers \((\d+) sempre ativos/);
expect(Number(m[1])).toBe(rotas.length);   // 37 === 37, passa por coincidência

// tests/unit/docs-sincronizadas.test.js:70-73 — confere só UMA direção
test('toda rota do servidor aparece na tabela de endpoints', () => { ... });
// Nada verifica o inverso: rota documentada que não existe no servidor.
```

Convenções do repo que se aplicam aqui:

- Documentação e comentários em **português**; commits em **português** (`PROJECT.md:428`).
- `npm run docs` regenera `docs/tutoriais/catalogo-de-prompts.md`, que **vai para o commit**.
- O hook `.githooks/pre-commit` roda `docs:prompts` + `lint:docs` e bloqueia o commit se falharem.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Teste alvo | `npx jest tests/unit/docs-sincronizadas.test.js` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Docs | `npm run docs` | exit 0 |
| Validar specs | `npx openspec validate --specs` | todas válidas, 0 falhas |
| Contar rotas | `grep -cE "^\s*app\.(get\|post\|put\|delete\|patch)\(" server.js` | `37` |

## Escopo

**Em escopo** (os únicos arquivos que você deve modificar):

- `PROJECT.md`
- `README.md`
- `.env.example` — **somente reclassificar comentários; ver proibição abaixo**
- `.gitignore`
- `tests/unit/docs-sincronizadas.test.js`
- `tests/setup-env.js`
- `tests/integration/geracao-retomavel.test.js`
- `tests/integration/observabilidade.test.js`
- `openspec/specs/{slides-generation,video-avatar-generation,video-script-generation,heygen-avatar-listing,heygen-observability}/` — **mover** para `openspec/changes/archive/2026-12-07-features-removidas/specs/`, não apagar

**Fora de escopo — NÃO toque:**

- ~~**PROIBIDO remover qualquer variável de `.env.example`.**~~ **REVOGADO em
  2026-12-07.** A regra *"não apague as chaves existentes no env"* foi suspensa
  pelo dono do projeto para Gamma e HeyGen especificamente: as chaves foram
  revogadas nos provedores e as variáveis saíram do `.env.example` e do `.env`.
  `OPENAI_API_KEY` e `LANGFUSE_*` permanecem. Ver `repositorio-publico-seguro`.
- `server.js`, `skills.js`, `public/**` — nenhuma mudança de código nesta tarefa.
- `openspec/changes/reconexao-sse-geracao/` e `openspec/changes/secao-como-parte-da-aula/` — changes ativas, com tarefas manuais abertas.
- ~~`PromptRoteiro.docx` — **não delete o arquivo.**~~ **Decidido em 2026-12-07**: o binário saiu do versionamento (`git rm --cached`), continua em disco.
- `docs/tutoriais/catalogo-de-prompts.md` — é gerado; só entre no commit via `npm run docs`.

## Git workflow

- Branch: `advisor/006-docs-etapas-removidas`
- Um commit por passo lógico, mensagem em português. Exemplo do histórico:
  `Remove funcionalidades Slides/Roteiros/Vídeo e adiciona campo Orientações ao Instrutor`
- Não faça push nem abra PR.

## Passos

### Passo 1: Remover as Etapas 8–10 do `PROJECT.md`

Apague as linhas 31, 32 e 33 da tabela §2.1 e ajuste a prosa de `:35-39` para
descrever o pipeline que termina na Etapa 7. Em `:9`, tire as menções a slides,
`.pptx` e roteiros de vídeo da descrição do produto. Em `:85-86`, remova as linhas
`Slides:` e `Vídeo:` do bloco da stack. Em `:101-102`, remova as duas linhas da
tabela de modelos. Em `:124`, troque a descrição de `PromptRoteiro.docx` por
`PromptRoteiro.docx — Template legado da Etapa 9 (removida em 6a2470d); mantido no repo, não lido em runtime`.
Em `:210-228`, remova os campos de sessão que nenhum código escreve
(`estiloVisual`, `slidesPendente`, `roteiroBlocos`, `roteiroAvatar*`,
`slidesTemplate`, `geracoesExternas`, `custoHeygenUsd`, `videosAvatarGerados`).
Em `:291-296`, remova as três skills inexistentes. Em `:367-370`, remova as
linhas de `.pptx`, `roteiro*.docx` e `videos/`. Remova o parágrafo `:393` inteiro.

Antes de remover um campo de sessão, confirme que ele é morto:

```bash
grep -n "slidesPendente\|custoHeygenUsd\|geracoesExternas\|estiloVisual\|roteiroBlocos" server.js skills.js public/app.js
# Esperado: nenhuma saída. Se houver, NÃO remova esse campo da doc — é STOP condition.
```

**Verify**: `grep -niE "gamma|heygen|pptx|etapa (8|9|10)" PROJECT.md` → nenhuma
saída, exceto se você tiver deixado deliberadamente a linha histórica do
`PromptRoteiro.docx` (que deve citar "removida em 6a2470d").

### Passo 2: Corrigir os números do `PROJECT.md`

- `:129` — troque `63 capabilities` pelo número real **após** o Passo 4. Obtenha com
  `ls openspec/specs | wc -l`.
- `:447` (G07) — remova a contagem absoluta "63 suítes e 923 testes em 2026-11-05"
  e deixe só a instrução `confira o número atual com npm test`. Um número que
  nenhum teste guarda volta a envelhecer em um mês.
- `:62-69` (§2.2) — substitua a lista de 12 changes pelas duas reais. Obtenha com
  `ls openspec/changes | grep -v archive`.

**Verify**: `grep -n "923 testes\|63 suítes" PROJECT.md` → nenhuma saída.

### Passo 3: Limpar as 20 linhas fantasma do `README.md`

Remova de `README.md:116-137` as linhas cujo caminho não existe em `server.js`.
Use a lista real como referência:

```bash
grep -oE "^\s*app\.(get|post|put|delete|patch)\('/api/[^']+'" server.js | sed "s/.*('//;s/'$//" | sort -u
```

Toda linha da tabela do README cujo caminho não esteja nessa lista sai. Corrija
também `:8` e `:149` (promessa de `.pptx`) e remova `:45-47` (`GAMMA_TEMPLATE_PROMPTS`).

**Verify**: `npx jest tests/unit/docs-sincronizadas.test.js` → passa (ainda com a
guarda antiga; a nova entra no Passo 5).

### Passo 4: Arquivar as 5 capabilities órfãs

```bash
mkdir -p openspec/changes/archive/2026-12-07-features-removidas/specs
git mv openspec/specs/slides-generation openspec/changes/archive/2026-12-07-features-removidas/specs/
git mv openspec/specs/video-avatar-generation openspec/changes/archive/2026-12-07-features-removidas/specs/
git mv openspec/specs/video-script-generation openspec/changes/archive/2026-12-07-features-removidas/specs/
git mv openspec/specs/heygen-avatar-listing openspec/changes/archive/2026-12-07-features-removidas/specs/
git mv openspec/specs/heygen-observability openspec/changes/archive/2026-12-07-features-removidas/specs/
```

Crie `openspec/changes/archive/2026-12-07-features-removidas/README.md` com uma
frase: estas capabilities descrevem as Etapas 8–10, removidas do código no commit
`6a2470d`; ficam arquivadas como registro histórico.

Volte ao Passo 2 e acerte a contagem em `PROJECT.md:129` com o novo total.

**Verify**: `npx openspec validate --specs` → todas válidas, 0 falhas.
E `ls openspec/specs | wc -l` deve bater com o número escrito em `PROJECT.md:129`.

### Passo 5: Fechar o furo na guarda automática

Em `tests/unit/docs-sincronizadas.test.js`, dentro do `describe('README.md')`,
acrescente o teste da direção que falta:

```js
test('toda rota citada na tabela do README existe no servidor', () => {
  const documentadas = [...ler('README.md').matchAll(/^\|\s*(?:GET|POST|PUT|DELETE|PATCH)\s*\|\s*`([^`]+)`/gm)]
    .map(m => m[1].trim());
  expect(documentadas.length).toBeGreaterThan(20);
  const reais = new Set(rotas.map(r => r.caminho));
  const fantasmas = documentadas.filter(c => !reais.has(c));
  expect(fantasmas).toEqual([]);
});
```

Se a variável `rotas` tiver outra forma no arquivo, adapte — leia o topo do
arquivo e use o mesmo acessor que o teste existente de `:70-73` usa.

**Verify**: `npx jest tests/unit/docs-sincronizadas.test.js` → passa com 1 teste a
mais. Depois, confirme que ele realmente pega a drift: acrescente temporariamente
uma linha `| GET | \`/api/inexistente\` | teste |` na tabela do README, rode o
teste (deve **falhar**), e remova a linha.

### Passo 6: Reclassificar (não remover) as variáveis mortas do `.env.example`

Em `.env.example:74-99` e `:147-160`, **mantenha todas as linhas de variáveis** e
acrescente um cabeçalho acima de cada bloco Gamma/HeyGen:

```
# ⚠️ NÃO UTILIZADA — as Etapas 8 (Slides/Gamma), 9 (Roteiros) e 10 (Vídeo/HeyGen)
# foram removidas do código no commit 6a2470d. As chaves abaixo ficam registradas
# por decisão do dono do projeto (nenhuma chave é apagada do .env/.env.example),
# mas nenhum arquivo .js as lê hoje. Confira com:
#   grep -rn "GAMMA_\|HEYGEN_" --include="*.js" . --exclude-dir=node_modules
```

Troque as palavras "obrigatória para a Etapa 8/Slides" e "obrigatória para a
Etapa 10/Vídeo com Avatar" por "não utilizada atualmente". Uma pessoa seguindo o
README não pode concluir que precisa assinar o Gamma Pro.

Acrescente, no bloco apropriado, a única variável de runtime que falta documentar:
`PERFIS_CUSTO_PATH` (lida em `orcamento.js:112`).

**Verify**: `grep -c "^#\? *GAMMA_\|^#\? *HEYGEN_" .env.example` → o número tem de
ser **igual ou maior** que antes da sua mudança. Se diminuiu, você apagou uma
chave: desfaça.

### Passo 7: Limpar as referências mortas em arquivos de teste e no `.gitignore`

- `tests/setup-env.js:39-42` — remova `HEYGEN_API_KEY`, `HEYGEN_SALDO_INTERVALO_MS`,
  `HEYGEN_SALDO_ESPERA_MS` e o comentário sobre "o fetch do HeyGen".
- `tests/integration/geracao-retomavel.test.js:5-8` — remova `GAMMA_POLL_*` e `GAMMA_TEMPLATE_IDS`.
- `tests/integration/observabilidade.test.js:13` — remova `HEYGEN_API_KEY`.
- `.gitignore:31-33` — mantenha a exceção `!PromptRoteiro.docx` (o arquivo
  continua versionado), mas corrija o comentário: não é mais "lido em runtime
  pela Etapa 9"; é um template legado mantido no repo.

**Verify**: `npm test` → 56 suítes / 869 testes, exit 0.

### Passo 8: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

Inclua `docs/tutoriais/catalogo-de-prompts.md` no commit se ele tiver mudado.

## Plano de testes

- **Novo teste**: `tests/unit/docs-sincronizadas.test.js` — "toda rota citada na
  tabela do README existe no servidor" (Passo 5). Casos cobertos: tabela limpa
  passa; rota inventada falha (verificado manualmente no Passo 5).
- **Padrão a seguir**: o teste irmão em `tests/unit/docs-sincronizadas.test.js:70-73`,
  que faz a verificação na direção oposta — mesmo helper `ler()`, mesma fonte `rotas`.
- **Verificação**: `npm test` → 56 suítes, 870 testes (869 + 1 novo), exit 0.

## Critérios de conclusão

Todos precisam valer:

- [ ] `grep -niE "gamma|heygen|pptx|/api/slides|/api/roteiro|/api/video-avatar" PROJECT.md README.md` não retorna nenhuma linha que descreva funcionalidade como existente
- [ ] `grep -n "923 testes" PROJECT.md` → sem saída
- [ ] `ls openspec/specs | wc -l` bate com o número escrito em `PROJECT.md:129`
- [ ] `npx openspec validate --specs` → 0 falhas
- [ ] `grep -c "GAMMA_\|HEYGEN_" .env.example` ≥ o valor de antes da mudança (nenhuma chave removida)
- [ ] `npm run lint:docs` exit 0
- [ ] `npm test` exit 0, com o teste novo de rotas fantasma passando
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha do plano 006 atualizada em `plans/README.md`

## STOP conditions

Pare e reporte, sem improvisar, se:

- O `grep` do "Estado atual" **encontrar** alguma rota `slides|heygen|roteiro|video`
  em `server.js` — significa que o código voltou e este plano inteiro está errado.
- Algum campo de sessão que você ia remover do `PROJECT.md` aparecer no grep do
  Passo 1 — ele está vivo, e a doc está certa naquele ponto.
- `npx openspec validate --specs` falhar depois de mover as 5 capabilities (pode
  haver referência cruzada entre specs que eu não mapeei).
- O teste novo do Passo 5 **passar** na verificação negativa (ou seja, não falhar
  com a rota inventada) — a asserção está mal escrita e não guarda nada.
- Você sentir necessidade de apagar uma linha de variável do `.env.example`.

## Notas de manutenção

- A guarda do Passo 5 cobre o README. O `PROJECT.md` continua sem guarda para a
  **lista** de rotas (só para o total). Se a drift voltar por ali, o passo seguinte
  natural é gerar a tabela §2.1 a partir do `server.js` em `npm run docs`.
- Quem revisar deve olhar especificamente se alguma chave sumiu do `.env.example`
  — é a única forma de este plano violar uma regra permanente do projeto.
- Deliberadamente fora deste plano: decidir se `PromptRoteiro.docx` (1,6 MB) sai
  do versionamento, e se as Etapas 8–10 voltam algum dia (as specs ficam
  arquivadas justamente para isso).
