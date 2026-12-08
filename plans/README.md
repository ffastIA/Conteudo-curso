# Implementation Plans

Duas rodadas da skill `improve` nesta pasta:

- **2026-07-07**, sobre o commit `e61017a` — planos **001–005** (todos DONE).
- **2026-12-07**, sobre o commit `302f001` — planos **006–023**.

Cada executor: leia o plano inteiro antes de começar, respeite as STOP
conditions e atualize a linha do seu plano na tabela ao terminar.

> **Antes de despachar qualquer executor**: todos os planos de 2026-12-07 têm
> drift check carimbado em `302f001`, e havia **10 arquivos modificados e não
> commitados** quando eles foram escritos (correções de revisão em `server.js`,
> `public/app.js`, dois arquivos de teste e as specs de `reconexao-sse-geracao`).
> Commite-os primeiro — vários planos tocam esses mesmos arquivos, e sem isso os
> drift checks acusam divergência que não é regressão.

---

## Rodada 2026-12-07 (planos 006–023)

### Ordem de execução e status

Ordenados por alavancagem (impacto ÷ esforço, ponderado pela confiança), com as
dependências respeitadas. Não é obrigatório seguir a ordem — é a recomendada.

| Plan | Título | Prio | Esforço | Risco | Depende de | Status |
|------|--------|------|---------|-------|------------|--------|
| 015 | Suíte roda no modo de geração que produção usa | P1 | ~~L~~ S | MED | — | DONE (2026-12-07, em `suite-no-modo-de-producao`; esforço real S, não L — ver a medição nas tasks da change) |
| 007 | Desconexão na Etapa 6 trunca o curso em memória | P1 | S | LOW | — | DONE (2026-12-07, em `consolidado-reflete-o-disco`) |
| 008 | Reconhecer a síntese pelo `tipo`, não pelo título | P1 | S | LOW | (015 ajuda) | TODO |
| 010 | Plano de aula truncado não vira oficial | P1 | S | LOW | — | DONE (2026-12-07, em `conteudo-parcial-nunca-vira-entregavel`) |
| 009 | `escHtml` não escapa aspas; dois sinks sem escape | P1 | S | LOW | — | DONE (2026-12-07, em `repositorio-publico-seguro`) |
| 020 | Higiene de credenciais (checklist manual + `keygen`) | P1/P3 | S+M | LOW | — | DONE (2026-12-07, em `repositorio-publico-seguro`) |
| 006 | Documentação descreve três etapas que não existem mais | P2 | M | LOW | — | SUPERADO por `repositorio-publico-seguro` (2026-12-07) |
| 011 | Gate de aula incompleta não cobre o entregável final | P2 | S | LOW | — | DONE (2026-12-07, em `conteudo-parcial-nunca-vira-entregavel`) |
| 012 | Import de aula não reconstrói o curso nem o estado | P2 | M | MED | (015 ajuda) | DONE (2026-12-07, em `consolidado-reflete-o-disco`) |
| 016 | CI no GitHub Actions (lint + docs + testes) | P2 | S | LOW | — | TODO |
| 014 | Heartbeat nas três rotas SSE longas restantes | P2 | S | LOW | — | TODO |
| 013 | Atualizar dependências dentro do range declarado | P2 | S | MED | (016 ajuda) | TODO |
| 023 | Cobrir a curadoria (Etapa 2.5) e a migração legada | P2 | L | LOW | — | TODO |
| 017 | Similaridade truncada usada como detector de mudança | P2 | M | MED | 015 | DONE (2026-12-07, em `deteccao-de-mudanca-no-ciclo`) |
| 022 | Nome do curso vira nome de arquivo sem `slugify` | P3 | S | LOW | — | TODO |
| 019 | Rótulos de aula/seção trocados sob paralelismo | P3 | M | LOW | (015 ajuda) | TODO |
| 018 | ESLint só valida JSDoc — ligar regras de correção | P3 | M | MED | (016) | TODO |
| 021 | Duas estimativas de tokens divergentes + função morta | P3 | S | LOW | — | TODO |

Valores de status: TODO | IN PROGRESS | DONE | BLOCKED (motivo em 1 linha) |
REJECTED (justificativa em 1 linha)

### Grafo de dependências

```
015 (suíte no modo de produção)
 ├── 017  — obrigatório: sem o caminho `secoes`, o teste de mudança é frágil
 ├── 008  — opcional: destrava o teste comportamental
 ├── 010  — opcional: idem
 ├── 012  — opcional: idem
 ├── 019  — opcional: idem
 └── 021  — opcional: idem

016 (CI)
 ├── 013  — recomendado: bump de dependência sem CI depende de alguém lembrar
 └── 018  — recomendado: o lint só protege de verdade quando roda em PR

Independentes entre si: 006, 007, 009, 011, 014, 020, 022, 023
```

**Conflito de arquivo a evitar** (não é dependência lógica, é merge): 007, 010,
011, 012, 014, 019 e 022 tocam todos `server.js`. Execute-os em série, ou
aceite resolver conflitos. 009 toca só `public/app.js` e pode rodar em paralelo
com qualquer um deles.

**Ordem mínima sugerida, se for executar poucos**: 015 → 007 → 010 → 008 → 009.
Os quatro últimos são correções de bug de impacto direto no usuário; o 015 é o
que faz os testes deles valerem alguma coisa.

### Observações por plano

- **015** é o de maior alavancagem indireta: a suíte inteira roda hoje no modo
  legado de geração (`CONTEUDO_MODO=unico`), então quase tudo que parece cobrir
  a Etapa 5 cobre o caminho que quase ninguém usa.
- **020** é metade checklist manual do dono do projeto (rotação de credenciais,
  canal de compartilhamento da chave, pasta sincronizada), metade mudança de
  código de uma função. **Nenhum agente toca em credencial.** O achado que
  justifica a urgência: o repositório é **público** e `.env.encrypted` está
  commitado nele.
- **006** carrega uma fronteira dura: **é proibido remover qualquer variável de
  `.env`/`.env.example`**, mesmo de integração desativada — decisão permanente
  do dono do projeto. O plano reclassifica, nunca apaga.
- **013** exclui explicitamente `openai` 4→7, `express` 4→5, `uuid` 9→14 e
  `dotenv` 16→18: todas breaking, nenhuma com advisory alcançável por este
  código (motivos no próprio plano).

### Achados considerados e rejeitados (2026-12-07)

Registrado para não ser re-auditado:

- **Advisory HIGH de `zod` sob `openai`**: inalcançável. `zod` é peerDependency
  usada apenas por `openai/helpers/zod`, que este projeto nunca importa.
- **Advisory moderado do `uuid` (<11.1.1)**: inalcançável — exige `buf` em
  v3/v5/v6; o único uso é `uuidv4()` sem argumentos (`server.js:45`). Já estava
  rejeitado na rodada de julho; confirmado de novo.
- **`proxy-addr` crítico / `cross-spawn`**: o app não usa `trust proxy` nem
  `req.ip`; `cross-spawn` é transitiva de devDependency.
- **"Markdown implementado duas vezes"**: falso. `docx-markdown.js:19` importa o
  parser de `public/markdown.js` — é reúso, não duplicação.
- **"`public/orcamento.js` duplica `orcamento.js`"**: falso. São camadas
  diferentes (render no navegador × regra no servidor).
- **Spec `mcp-integration` sem implementação**: é deliberada — documenta a
  *ausência* de um servidor MCP (o `mcp-server.js` foi removido pelo plano 005).
- **`verificarOrigem` cai no `next()` quando faltam `Origin` e
  `Sec-Fetch-Site`**: real, severidade prática baixa — todo navegador atual
  envia `Sec-Fetch-Site`, e o app é local-first por desenho. Não virou plano.
- **`POST /api/carregar-projeto` aceitaria pasta fora do projeto**: por desenho.
  A rota chama `validarPastaProjeto` (`server.js:2355`) e escolher uma pasta
  qualquer da máquina é a funcionalidade — `PROJECT.md` lista multi-tenancy e
  autenticação como non-goals. Explicitamente fora de escopo no plano 022.
- **Unificar as duas constantes de `estimarTokens` (÷4 e ÷3,5)**: rejeitado como
  correção. As duas estão certas para o que cada uma faz, e a de custo é
  calibrada contra o consumo real (`orcamento.js`). O plano 021 documenta e
  protege a divergência em vez de eliminá-la.
- **Aumentar `PBKDF2_ITERATIONS` de 100.000 para 600.000**: a passphrase tem 256
  bits aleatórios, então não há dicionário a percorrer; aumentar invalidaria todo
  `.env.encrypted` existente. Registrado como nota no plano 020.
- **`fs.*Sync` nos handlers**: mantida a rejeição de julho — irrelevante com
  concorrência ~1 numa ferramenta local mono-usuário.

### Direções não planejadas (opções, não problemas)

Ficaram de fora dos planos por serem decisões de produto:

- **A — Retomada da Etapa 6 (ciclo de melhorias).** Hoje uma interrupção
  descarta o ciclo inteiro; não existe estado de ciclo parcial no `projeto.json`.
  O plano 007 deixa o ponto exato onde essa decisão caberia.
- **B — Retomada em granularidade de seção.** O `.partial.txt` já guarda as
  seções escritas, mas ninguém as reaproveita: a aula interrompida é refeita
  inteira. Declarado non-goal na change `reconexao-sse-geracao`; reabrir é
  decisão do dono.
- **C — Quebrar `server.js` (~6.500 linhas).** Mencionado na rodada de julho e
  ainda válido; só depois de 015, 016 e 023, que são a rede de segurança.

### Escopo da auditoria de 2026-12-07

Auditados com 4 subagentes paralelos (nível `standard`) e verificação pessoal de
cada citação antes de entrar na tabela: `server.js`, `conteudo-secoes.js`,
`avaliacao.js`, `custo.js`, `orcamento.js`, `observabilidade.js`,
`fundamentacao.js`, `skills.js`, `docx-markdown.js`, `public/app.js`,
`public/markdown.js`, `public/orcamento.js`, `scripts/`, `tests/`,
`jest.config.js`, `eslint.config.mjs`, `.githooks/`, documentação (`README.md`,
`PROJECT.md`, `CLAUDE.md`, `openspec/specs/`, `openspec/changes/`), dependências
(`npm audit`, `npm outdated`) e metadados do repositório (`gh repo view`).

**Não auditados**: `public/index.html` e `public/style.css` em profundidade;
`bncc-data.js` (conteúdo pedagógico); `openspec/changes/archive/` além de
consultas pontuais; o frontend em execução real (não há ferramenta de DOM no
projeto); a qualidade pedagógica dos prompts em `skills.js`.

---

## Rodada 2026-07-07 (planos 001–005)

### Execution order & status


| Plan | Title | Priority | Effort | Depends on | Status |
|------|-------|----------|--------|------------|--------|
| 001 | Tornar visíveis os erros de pré-condição dos endpoints SSE | P1 | S | — | DONE |
| 002 | Baseline de verificação: gate de cobertura verde + mock JSON + testes críticos | P1 | M | — | DONE |
| 003 | Abortar chamadas OpenAI quando o cliente desconecta | P1 | M | 002 | DONE |
| 004 | CLAUDE.md + .env.example + README atualizado | P2 | S | — | DONE |
| 005 | Remover mcp-server.js (morto e com execSync sem guarda) | P2 | S | — | DONE |

Status values: TODO | IN PROGRESS | DONE | PARCIAL | SUPERADO (por qual trabalho) | BLOCKED (com motivo em 1 linha) | REJECTED (com justificativa em 1 linha)

Status dos planos 001–005 conferido contra o código em 2026-10-24: erros de pré-condição SSE
visíveis (`sseError`), baseline de testes e mock da OpenAI, abort por desconexão do cliente,
`CLAUDE.md`/`.env.example`/README atualizados e `mcp-server.js` removido.

### Dependency notes

- **003 requer 002**: o teste de abort usa `OpenAI.__lastOptions` e
  `OpenAI.APIUserAbortError`, adicionados ao mock no Step 1 do plano 002.
- 001, 004 e 005 são independentes entre si e dos demais; podem rodar em
  qualquer ordem/paralelo (001 e 003 tocam `server.js` — evitar simultâneos
  para não gerar conflito de merge).
- 004 e 005 tocam ambos em documentação: 004 reescreve `README.md` (sem
  mencionar mcp-server); 005 remove a linha do mcp-server do `PROJECT.md`.
  Sem conflito de arquivo, mas o resultado só fica consistente com os dois aplicados.

### Findings considered and rejected

Registrado para não ser re-auditado nas próximas rodadas:

- **Imagens de slides sem prefixo `data:` (server.js:2250)**: falso positivo —
  a própria mensagem de erro do PptxGenJS documenta `'image/png;base64,...'`
  (sem `data:`) como formato esperado; o código está correto.
- **Advisory moderado do `uuid` v9**: caminho vulnerável (`buf` em v3/v5/v6)
  não é usado — o repo só chama `uuidv4()` sem argumentos. Ruído de audit.
- **Jaccard O(n²) re-tokenizando aulas**: real, mas custo limitado pelo cap de
  120 palavras e N de aulas em dígito único; não vale plano isolado.
- **`fs.*Sync` em handlers**: real, mas irrelevante com concorrência ~1
  (ferramenta local mono-usuário); só reavaliar se o app for hospedado.
- **`extractLessonBlock`/`replaceLessonBlock` indexam por posição, não pelo
  número capturado da aula (server.js:149-168)**: latente — só dispara com
  plano de aula importado com headings fora de ordem. Nota de investigação,
  não de correção.
- **Migração Express 4→5**: custo maior que o benefício enquanto o v4 tiver
  suporte.

### Findings confirmed but not selected this run

Vetados e válidos; o operador optou por não os planejar em 2026-07-07:

- **#1 Endurecer fronteira de rede local** (bind `127.0.0.1`, `SameSite` no
  cookie, checagem de `Origin`, limites do multer) — o achado de segurança de
  maior alavancagem da auditoria; `server.js:3280, :103, :26, :1823`.
- **#7 Paralelizar as 4 chamadas do PPC** com `Promise.all`
  (`server.js:1057-1077`) — validar rate limit antes.
- **#8 Casos de borda do merge de melhorias** (aula sem seções detectáveis
  vira apêndice duplicado, `server.js:377-410`; linha "Aula N ..." engolida
  pelo parser, `:221-231`) — fazer após 002 (exige caracterização).
- **#9 Lint/`checkJs`** (`jsconfig.json` + ESLint).
- **#10 Split do `server.js`** (3.312 linhas) em `docx.js`/`persistence.js`/
  `merge.js`/`sse.js` — fazer somente após 002.
- **#11 Migração SDK `openai` v4→v6** (resolve advisory HIGH transitivo do
  `form-data`; alternativa mínima: `npm audit fix`) — fazer somente após 002.
- **Direção A**: estimativa de custo pré-execução (gap G08).
- **Direção B**: generalizar timeout/retry da pesquisa web para todas as
  etapas (gap G05) — combina com a infraestrutura de signals do plano 003.
- **Direção C**: reconciliar registro OpenSpec (`bncc-alignment-step` consta
  "sem implementação" mas está entregue e testado; specs citam `MODEL_SEARCH`
  inexistente — código usa `MODEL_RESEARCH`).

### Atualização de 2026-10-24

Itens acima já tratados pelo plano de correção de 2026-10 (changes do OpenSpec):

- **#1 Endurecer fronteira de rede local** → `endurecer-fronteira-local`.
- **Direção A** (estimativa de custo, G08) → `custo-e-logs`.
- **Direção B** (timeout/retry em todas as etapas, G05) → `geracao-retomavel`.
- **Direção C** (reconciliar `MODEL_SEARCH` × `MODEL_RESEARCH`) → modelos centralizados em
  `config/modelos.js` (`docx-markdown-completo`).

### Escopo da auditoria de 2026-07-07

Auditados: `server.js`, `skills.js`, `mcp-server.js`, `bncc-data.js`,
`public/app.js`, `tests/`, `jest.config.js`, docs (`README.md`, `PROJECT.md`,
`openspec/specs/`), deps (`npm audit`/`npm outdated`), nível `standard`.
**Não auditados**: `public/index.html`/`style.css` em profundidade,
`bncc-data.js` conteúdo pedagógico, `openspec/changes/archive/` (histórico),
`scripts/` (só superficialmente), frontend em execução real (sem testes de UI).
