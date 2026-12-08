# Implementation Plans

Três rodadas da skill `improve` nesta pasta:

- **2026-07-07**, sobre o commit `e61017a` — planos **001–005** (todos DONE).
- **2026-12-07**, sobre o commit `302f001` — planos **006–023**.
- **2026-12-08**, sobre o commit `b5091ff` — planos **024–026**.

Cada executor: leia o plano inteiro antes de começar, respeite as STOP
conditions e atualize a linha do seu plano na tabela ao terminar.

> **Aviso resolvido (2026-12-08)**: o alerta que estava aqui pedia para commitar
> 10 arquivos pendentes antes de despachar executores dos planos de 2026-12-07.
> Eles foram commitados (`7297c3d`..`b5091ff`) e a árvore está limpa. Os planos
> 006–023 continuam carimbados em `302f001`, que agora está **18 commits atrás**
> do HEAD: espere que os drift checks deles acusem divergência real, sobretudo
> em `server.js`, `conteudo-secoes.js`, `skills.js` e `public/app.js`.

---

## Rodada 2026-12-08 (planos 024–034)

### Ordem de execução e status

| Plan | Título | Prio | Esforço | Risco | Depende de | Status |
|------|--------|------|---------|-------|------------|--------|
| 029 | A primeira tela mostra uma etapa só | P1 | S | LOW | — | TODO |
| 024 | A invariante do orçamento volta a ser verdadeira e provada | P1 | S–M | LOW–MED | — | TODO |
| 027 | Tirar o caminho de máquina da linha de base | P1 | S | LOW | — | TODO |
| 025 | A contagem de exemplos enxerga cercas de código | P2 | S | LOW | — | TODO |
| 026 | Re-submeter a Etapa 1 não apaga as escolhas da Etapa 5 | P2 | S | LOW | — | TODO |
| 028 | Três correções no frontend (apóstrofo, esquema de URL, favicon) | P2 | S | LOW | — | TODO |
| 031 | Trocar por comportamento as asserções estruturais que não mordem | P2 | S | LOW | — | TODO |
| 030 | Reconciliar o registro OpenSpec e o PROJECT.md com o sistema real | P2 | M | LOW | — | TODO |
| 032 | Ligar a CSP e tirar os 30 handlers inline que a impediriam | P2 | M | MED | — | **DONE** |
| 033 | O dossiê da pesquisa entra no prompt como dado, não como instrução | P2 | S | LOW | — | **DONE** |
| 034 | Cobrir de verdade a metade descoberta do controle de exemplos | P2 | M | LOW | — | **DONE** |

Valores de status: TODO | IN PROGRESS | DONE | BLOCKED (motivo em 1 linha) |
REJECTED (justificativa em 1 linha)

**Também desta rodada, sem plano novo** — dois planos existentes foram emendados:

- O plano **013** (rodada anterior, TODO) ganhou um **Passo 3b** para
  `@xmldom/xmldom`, o advisory HIGH transitivo do `mammoth` que estava no caminho
  do upload de `.docx` e que o plano não nomeava. Sem ele o 013 terminaria com
  `npm audit --omit=dev` ainda vermelho — e, pior, o Passo 5 mandaria o executor
  parar ao encontrar um advisory fora da lista de sobras esperadas. Os critérios
  de conclusão e a lista de sobras foram atualizados junto.
- O plano **024** teve o **Passo 3 reescrito**: em vez de exportar três funções
  do `server.js`, extrai o bloco coeso de `server.js:397-506` (~110 linhas:
  `MAX_TOKENS_AULA`, `ORCAMENTO`, `fatoresNivelDoAmbiente`, `maxObjetivosPorAula`,
  `metaMaxPorObjetivo`, `palavrasPorExemplo`, `exemplosDaConfig`) para um módulo
  novo, `orcamento-etapa5.js`. O plano precisava de um lugar onde o teste
  chamasse a função real; essa extração é exatamente esse lugar, e tira 110
  linhas de um arquivo de 6.775. O passo traz uma alternativa de recuo explícita
  caso a extração se mostre invasiva.

### O que já foi executado desta rodada

**032, 033 e 034 estão implementados** (a pedido do dono, que pediu plano *e*
implementação dos três achados que tinham ficado confirmados-mas-não-planejados).
Suíte: **66 arquivos / 1.005 testes verdes**, `lint:docs` e `docs` limpos.

Uma descoberta durante o 032 mudou o escopo dele. Os 7 handlers que o plano
mandava converter mecanicamente não eram 7 funções existentes: **`exportDocx` e
`copyResult` não existiam em lugar nenhum de `public/`**. Sumiram como perda
colateral do commit `6a2470d` (remoção de Slides/Roteiros/Vídeo, 2026-12-02),
enquanto os 16 botões que as chamam, a rota `POST /api/export/:step`
(`server.js:5406`) e a chamada de `gerarNovaRevisao` continuaram no lugar. Desde
então, "⬇ Exportar .docx" e "📋 Copiar" em todas as etapas eram botões mortos.

Isso era condição de parada de fato: montar o mapa `ACOES` com identificadores
inexistentes lançaria `ReferenceError` ao carregar `app.js` e derrubaria o
frontend inteiro — pior que o estado de hoje, em que só o clique falha. As duas
funções foram restauradas na forma exata que tinham antes de `6a2470d`, e o
teste-guarda ganhou um caso que falha se qualquer ação do mapa deixar de ter
definição, para que o mesmo acidente não se repita em silêncio.

### Dependências e conflitos

Os oito planos pendentes (024–031) são independentes entre si — nenhum depende de
outro, e nenhum depende dos planos 006–023 pendentes.

**Atenção ao 028 e ao 029 depois do 032**: o 032 já tocou `public/index.html`
(30 atributos) e `public/app.js`. O 029 continua sendo uma linha, mas o conselho
original de "029 primeiro" perdeu a validade — ele agora vem depois. O 028 segue
válido: o favicon do Google que ele remove ainda está lá, e quando sair a exceção
`https://www.google.com` em `img-src` pode cair da CSP.

**Conflitos de arquivo a evitar** (merge, não lógica):
- 024, 026 e 030 tocam `server.js` (o 030 só em comentário). Execute-os em série
  ou aceite resolver conflito. **024 primeiro**, porque move 110 linhas.
- 028 e 029 tocam ambos `public/` (arquivos diferentes: `app.js` × `index.html`).
  O conselho de "029 primeiro" valia enquanto o 032 estava pendente; agora que o
  032 já passou por esses dois arquivos, a ordem entre 028 e 029 é indiferente.
- 025 (`conteudo-secoes.js`), 027 (`scripts/` + `docs/baseline/`) e 031 (`tests/`)
  não colidem com nada.

Se for executar só um: **029**. É o defeito que todo usuário novo vê na primeira
tela, e o conserto é uma linha.

Se for executar três: **029, 024 e 027** — a tela quebrada, a garantia central da
Etapa 5 que não está provada, e a única violação de regra escrita no `CLAUDE.md`
num repositório público.

### Observações por plano

- **024** tem duas metades. A metade de correção é pequena (um `Math.min` no
  chamador e um piso de zero no clamp); a metade que importa é de teste. O teste
  que hoje diz provar a invariante reimplementa a função dentro do próprio
  arquivo de teste e passaria se `metaMaxPorObjetivo` fosse apagada do
  `server.js`. O plano exige verificar a correção **contra o bug revertido**,
  porque sem isso o teste novo corre o mesmo risco do antigo.
- **025** traz uma fronteira dura: `conteudo-secoes.js` é módulo puro (zero
  `require`, zero `process.env`), e há teste que falha se isso for violado. A
  correção é uma varredura de linhas, não um parser de Markdown.
- **026** proíbe explicitamente a correção pelo frontend. Mandar os três campos
  no payload da Etapa 1 resolveria o sintoma e manteria a armadilha para o
  próximo campo que outra rota passe a gravar.
- **027** tem uma condição de PARADA incomum e importante: **não execute
  `scripts/gerar-baseline.js`**. Ele usa a chave real da OpenAI e faz dezenas de
  chamadas pagas. A verificação do plano é estática de propósito. O plano também
  protege explicitamente os fixtures de `tests/unit/observabilidade.test.js`, que
  *parecem* dado pessoal e são o insumo do teste do mascarador — apagá-los
  destruiria justamente o teste que protege contra vazamento.
- **028** junta três correções pequenas num plano só porque tocam os mesmos dois
  arquivos, e pede **três commits separados**. A parte que importa é a primeira:
  `tests/unit/esc-html.test.js:62` tem um `describe` chamado "os três escapadores
  do projeto continuam equivalentes", com o comentário "Se um divergir de novo, é
  por aqui que se descobre" — e está **verde com os três já divergentes**, porque
  a asserção só confere se a string `&quot;` aparece no arquivo-fonte. É o
  terceiro caso desta base em que um teste afirma a invariante no nome e não a
  verifica no corpo (ver também 024). O plano exige consertar o teste **antes** da
  correção e vê-lo falhar.

### O padrão dominante desta rodada: testes que não mordem

**Teste cujo nome afirma uma invariante que o corpo não verifica** — quase sempre
porque a asserção é sobre o *texto-fonte* de outro arquivo (`fs.readFileSync` +
`includes`, `indexOf`, `toMatch`, `toContain`) em vez de sobre o comportamento.

Começou como três ocorrências e terminou em **sete**, encontradas por três
auditores independentes. Deixou de ser observação e é a característica dominante
da suíte:

1. `tests/integration/orcamento-no-servidor.test.js:37` — reimplementa a função
   sob teste como lambda no próprio arquivo. → plano **024**
2. `tests/unit/orcamento-de-saida.test.js:71` — teste de propriedade que não
   varre a dimensão acrescentada ao sistema. → plano **024**
3. `tests/unit/esc-html.test.js:67` — confere se a string `&quot;` existe no
   arquivo; o `describe` promete "os três escapadores continuam equivalentes" e
   eles **já divergem**. → plano **028**
4. `tests/integration/geracao-retomavel.test.js:367` — `toMatch(/maxRetries: 0/)`,
   e a string aparece **três vezes** em `server.js`: duas em comentário, uma real.
   → plano **031**
5. `tests/unit/custo-governanca.test.js:78` — a tarifa por busca web "provada"
   por duas regex, com o mock já capaz de prová-la de verdade. → plano **031**
6. `tests/integration/geracao-retomavel.test.js:309` e
   `tests/unit/orcamento-de-saida.test.js:190` — asserções negativas contra
   literais que já não existem. → plano **031**
7. `tests/unit/exemplos-controle-ui.test.js:118-136` — o terço final casa
   literais com espaçamento exato. → confirmado, **não planejado** (ver abaixo)

Todas passavam. Nenhuma detectaria a regressão que diz proteger.

**Regra prática que saiu disto**, para a próxima revisão: se a asserção for sobre
texto-fonte, **remova os comentários antes de buscar** (há um exemplar certo em
`tests/unit/orcamento-de-saida.test.js:196-210`). Metade dos casos acima era
cegueira causada por a string existir num comentário.

**Asserções estruturais que são legítimas e devem ficar** — auditadas uma a uma,
não re-auditar: `tests/unit/observabilidade-wrapper.test.js:27-39` e
`tests/integration/governanca-custo.test.js:482-490` (nenhuma chamada ao SDK fora
de `chamarOpenAI` — invariante arquitetural sem equivalente dinâmico);
`tests/integration/consolidado-reflete-disco.test.js:152-171` (âncora escolhida
justamente para não passar com o bug);
`tests/unit/orcamento-de-saida.test.js:196-210` (pureza do módulo, removendo
comentários antes);  `tests/unit/docs-sincronizadas.test.js:35-39` (foi o que
pegou a Etapa 2.5 invisível).

### Achados considerados e rejeitados (2026-12-08)

Registrado para não ser re-auditado:

- **Faixa sem cobertura de `server.js` 2825–3163**: são exatamente os quatro
  endpoints da Curadoria (Etapa 2.5). Não é achado novo — confirma o valor do
  plano 023, que já está TODO.
- **Faixa sem cobertura de `server.js` 6457–6710**: bloco de *dev seed*,
  corretamente fechado atrás de `ENABLE_DEV_SEED === 'true'` e exposto por uma
  única rota. Não é vulnerabilidade. São ~250 linhas de fixture inflando o
  `server.js` e o denominador da cobertura — custo real, valor baixo demais para
  um plano.
- **`tests/setup-env.js` impor valores fora do padrão de produção**: auditado
  campo a campo. Cada override tem motivo escrito ao lado, e o caso grave
  (`CONTEUDO_MODO`, que escolhia caminho de código) já foi fechado pelo plano
  015. Os restantes são tempo, I/O e telemetria — legítimos num setup de teste.
  Dois ficaram como achado menor e **não viraram plano nesta rodada**:
  `PESQUISA_MODULOS_OBRIGATORIA='false'` global (só
  `tests/integration/pesquisa-modulos.test.js:47` prova o padrão de produção) e
  `STALL_MAX_RETRIES='0'` (o laço de retentativa de `server.js:3489` nunca roda
  na suíte).
- **Documentação das variáveis novas**: em ordem. `PALAVRAS_POR_EXEMPLO`,
  `MAX_OBJETIVOS_POR_AULA`, `PALAVRAS_MAX_POR_OBJETIVO`, `META_PALAVRAS_MIN`,
  `MAX_TOKENS_AULA` e os fatores de nível estão no `.env.example` **e** no
  `PROJECT.md`. Só `EXEMPLOS_QTD_PADRAO` e `EXEMPLOS_ESCOPO_PADRAO` faltam no
  `PROJECT.md` (estão no `.env.example`) — nit, não plano.
- **Piso vencendo teto em `metaPorObjetivo` (`conteudo-secoes.js:395`)**: o
  `Math.max(metaMin, …)` é decisão de produto deliberada, com teste dedicado
  (`tests/unit/orcamento-de-saida.test.js:147`). Não é o bug. O bug é o chamador
  passar um teto **físico** sem limitar o piso junto — e é lá que o plano 024
  corrige.

### Achados confirmados e NÃO planejados (2026-12-08)

Vetados por mim contra o código, válidos, e o dono do projeto optou por não
planejá-los agora. Não precisam ser re-auditados — precisam de uma decisão.

- **Sem CSP, e 30 `onclick` inline que impediriam uma.** `public/index.html:3-7`
  não tem `<meta http-equiv="Content-Security-Policy">`; `server.js:881` serve
  `public/` com `express.static` sem header de resposta nenhum (sem `helmet`, sem
  CSP, sem `X-Content-Type-Options`, sem `Referrer-Policy`). E
  `public/index.html` tem **30** atributos `onclick=` (todos com argumento
  literal, nenhum interpolado), que exigiriam `script-src 'unsafe-inline'` e
  anulariam a CSP se ela fosse adicionada sem convertê-los antes.
  *A favor*: a página renderiza texto do modelo e da web por ~32 sinks
  `innerHTML`; o plano 009 fechou os dois buracos conhecidos, e não há segunda
  linha de defesa para o próximo. *Contra*: em `127.0.0.1` mono-usuário, CSP é
  defesa em profundidade; são 30 handlers para converter e a verificação é
  manual (não há ferramenta de DOM no projeto). Esforço M, risco MED.
  **Nota**: o plano 028, se executado, remove a única requisição a terceiro da
  interface (o favicon do Google), e com isso a CSP pode nascer como
  `default-src 'self'` sem exceção — fica mais barata depois do 028.
- **Conteúdo da web entra nos prompts sem fronteira "dado, não instrução".**
  `skills.js:722-743` (`pesquisaBlock`) interpola `a.resumo`, `f.titulo` e
  `f.dominio` — todos derivados de páginas arbitrárias — no mesmo registro
  tipográfico das regras imperativas que vêm logo abaixo (`:735-741`). Consumido
  por `skills.js:553`, `:657` e `:702`.
  *O que limita a severidade, verificado*: a etapa de geração roda
  `chat.completions` **sem ferramentas** — `web_search` só existe na etapa de
  pesquisa, `server.js:638` —, então não há primitiva de fetch nem canal de
  exfiltração; e nenhuma saída de modelo alimenta caminho de arquivo, shell ou
  `href`. O risco realista é qualidade: uma página que ranqueie para um tema de
  nicho inclina o material entregue aos alunos. Esforço S (cercar os achados num
  delimitador e dizer que são referência, não instrução).
- **O controle de exemplos na UI está meio coberto, e a metade descoberta é a que
  quebra em silêncio.** `tests/unit/exemplos-controle-ui.test.js:44-115` é bom e
  deve ficar: extrai `lerExemplos` e `sincronizarEscopoExemplos` e as executa
  contra um DOM mínimo. Já `:118-136` só casa literais com espaçamento exato, e a
  fiação de `public/app.js:569-573` não é tocada por teste nenhum.
  *Cenário concreto*: alguém remove `public/app.js:1896`
  (`sincronizarEscopoExemplos()`) ao refatorar a restauração do projeto. Ao abrir
  um projeto com `exemplosEscopo: 'aula'`, as duas caixas podem aparecer marcadas
  (a de `objetivo` vem `checked` do HTML, `public/index.html:427`) e a dica
  descreve a escolha anterior; o usuário confirma a Etapa 5 vendo "por objetivo" e
  recebe material dimensionado "por aula". Suíte: 995 verdes. Esforço M.
- **O detector de drift do fator palavra→token não roda em lugar nenhum.**
  `scripts/calibrar-fator-tokens.js` existe para avisar quando
  `TOKENS_POR_PALAVRA` real passar do configurado — e aí a margem encolhe e o
  truncamento volta, a falha que os planos 010 e 011 fecharam com gates. Não há
  `npm run` para ele (`package.json:6-19`), o `.githooks/pre-commit` não o chama,
  e nenhum teste o importa. Os dados de que precisa são **versionados e
  determinísticos** (`docs/baseline/capcut/geracao_log.json`, que
  `tests/unit/custo-governanca.test.js:93` já lê dentro do Jest) e ele não chama a
  OpenAI — ou seja, virar teste unitário é barato. Os cinco commits de
  dimensionamento desta rodada mudaram o volume de saída por chamada e ninguém
  mediu o efeito. Esforço S.

### Achados de segurança considerados e rejeitados (2026-12-08)

- **`fileFilter` do upload só confere a extensão** (`server.js:366`) e o
  `mammoth` parseia os bytes que vierem: irrelevante no modelo de ameaça. Só o
  dono da máquina alcança a rota (`127.0.0.1` + `verificarOrigem`) e é ele quem
  escolhe o arquivo. Os limites existem e estão certos (`files: 1`, `fields: 20`,
  20 MB configurável, `memoryStorage` — `server.js:363-372`), e erro de multer
  vira 4xx sem processar o arquivo (`:374-383`). Zip-bomb em `.docx` é
  auto-infligido.
- **`stage` de `POST /api/importar/confirmar` virar nome de arquivo**
  (`server.js:5361`): **não** é path traversal — passa por allowlist
  (`allStages`, `server.js:5357`).
- **Seletor nativo de pasta via PowerShell** (`server.js:1712`): correto.
  `execFile` com argv, script sem interpolação, caminho inicial por variável de
  ambiente. Nenhuma injeção de comando no repositório (`execSync` só em
  `scripts/env-crypto.js:51`, com constantes).
- **Os ~32 sinks `innerHTML` de `public/app.js` e `public/orcamento.js`**:
  reauditados um a um depois do plano 009. Todos escapados ou com dado
  numérico/constante. O único parâmetro não escapado (`rotulo` em
  `public/orcamento.js:201`) é chamado só com literais.
- **`form-data` HIGH (via `openai`) e `nanoid` HIGH (via `docx`)**:
  inalcançáveis. O projeto nunca faz upload multipart para a OpenAI, e o `docx`
  chama `nanoid` com tamanho fixo. Registrado também no plano 013.
- **Reescrever o histórico do git** para apagar os 6 blobs de `.env.encrypted`:
  desnecessário. A change arquivada `2026-12-07-repositorio-publico-seguro`
  registra as credenciais rotacionadas/revogadas **e** a passphrase regerada
  antes da recriptografia, então as versões históricas guardam apenas segredos
  mortos. Custo alto, ganho zero.
- **Caminhos e e-mails em `tests/unit/observabilidade.test.js:210,258,419`**: são
  fixtures sintéticos do próprio mascarador — o teste existe para provar que
  `mascarar()` os remove. Apagá-los destruiria a proteção. Confirmado por
  inspeção.

### Mais achados considerados e rejeitados (2026-12-08, arquitetura e testes)

- **As chaves mortas em `docs/baseline/capcut/projeto.json`** (`slidesGerados`,
  `heygenConfig`, `roteirosAvatarGerados`, `duracaoAvatarDefault`,
  `videosAvatarGerados`): fixture morta, não é achado. Grep em todo `*.js` fora de
  `node_modules`: nenhuma das cinco é lida ou escrita por código algum. Apagá-las
  é cosmético e arrisca `scripts/calibrar-fator-tokens.js`, que lê essa pasta.
- **`roteiroAvatar{NN}` em `server.js:5284-5366`**: não é resíduo — é suporte
  **deliberado** a importação de `.docx` legado (um projeto antigo pode ter esse
  arquivo em disco), com teste próprio em `tests/unit/detect-stage.test.js:40`.
- **"Funcionalidade entregue sem spec"**: os specs canônicos não descrevem
  "exemplos como artefato", "teto de objetivos" nem o dimensionamento por
  objetivo — e isso é **o workflow OpenSpec funcionando**. As deltas estão em
  `openspec/changes/*/specs/` e são sincronizadas no arquivamento, que aguarda a
  verificação manual do dono.
- **Acoplamento `public/index.html` × `public/app.js`**: medido — 245 chamadas a
  `getElementById`, 125 ids distintos contra 167 no HTML, **zero referências
  penduradas**. Os 8 ids que não aparecem literalmente no HTML são criados
  dinamicamente pelo próprio `app.js`. Largo, mas consistente e não quebrado. Não
  vale refatorar numa app sem build e sem framework.
- **`public/style.css`**: 388 linhas, sem `!important`, sem duplicação relevante.
  Nada a reportar.
- **Quebrar o `server.js` em geral**: mantido o adiamento. O maior inchaço não é
  um módulo extraível — é **um handler só**:
  `app.get('/api/aplicar-melhorias/confirmar')` ocupa `server.js:5852-6423`
  (~570 linhas) e `app.get('/api/conteudo')` ocupa `:4683-5012` (~330). Isso é
  god-function, não fronteira de módulo; quebrar exige caracterização da Etapa 6,
  que é justamente o que 015/016/023 ainda não cobrem. A **única** exceção é a
  cadeia de orçamento, que virou o Passo 3 do plano 024.
- **`tests/unit/observabilidade-wrapper.test.js:50`** (âncora de "≥ 15 chamadas
  instrumentadas", que conta ocorrências em comentários): é do tipo alarme-falso,
  não cegueira — atrito em refatoração de comentário, sem risco de deixar bug
  passar. Não vale o churn.
- **Higiene de `process.env` nos testes**: auditada em seis arquivos
  (`conteudo-secoes`, `avaliacao-integral`, `custo-logs`, `geracao-retomavel`,
  `fronteira-local`, `exemplos-artefato`). Todos restauram o que mutam. Sem
  dependência de ordem.
- **A exceção de `EXEMPLOS_QTD_PADRAO` em `tests/setup-env.js`**: honestamente
  compensada — `tests/integration/exemplos-artefato.test.js:62` dá `delete` na
  variável e o `describe` de `:127-178` exercita o default de produção (1). A
  afirmação do comentário em `setup-env.js:54-55` confere.
- **`jest.config.js` não medir `public/app.js` nem `public/orcamento.js`**
  (`collectCoverageFrom:17-30`): real — os 88% do gate descrevem só o servidor, e
  ~3.100 linhas de JS de navegador ficam fora do denominador — mas já está
  registrado como limite conhecido em
  `plans/023-cobertura-curadoria-e-migracao.md:138,295`. O conserto honesto barato
  seria documentar no próprio `jest.config.js` que o gate é só do servidor.
- **`.githooks/pre-commit` não rodar os testes**: deliberado e defensável (a suíte
  leva minutos). O buraco real é CI, que é o plano 016.

### Direções não planejadas (2026-12-08)

Opções de produto, não problemas. Nenhuma virou plano.

- **D — Fechar o laço de calibração.** O produto já persiste, por projeto, os dois
  lados da conta: `usage` real em `scr/token_usage.json` (`server.js:2213-2234`),
  `geracao_log.json` (`:2099-2141`) e `registrarGeracaoAula` (`:2161`). Mas
  `scripts/calibrar-fator-tokens.js:20` declara explicitamente que **não lê dados
  de projetos reais** — mede só a linha de base. Três números esperam por isso:
  `PALAVRAS_POR_EXEMPLO = 400` ("NÚMERO NÃO MEDIDO"), `TOKENS_POR_PALAVRA = 1.8`
  contra 1,547 medido (`PROJECT.md:192`) e o perfil fixo de 4.100 tokens de saída
  por aula do `custo.js`. *Tradeoff*: é o único caminho para o
  `PALAVRAS_POR_EXEMPLO` sair do chute, mas cria realimentação que pode mudar o
  tamanho da saída sem o usuário ter mexido em nada — a versão defensável
  **sugere** e grava diagnóstico, nunca reescreve o `.env`. O custo real é de
  privacidade: o script passaria a ler pastas de cursos do usuário, e hoje promete
  não fazer isso. Esforço M.
- **E — Mostrar o orçamento da aula antes de gerar.** `PROJECT.md:209-218` já
  admite, com o dado à vista, que a meta de 6.000 palavras por objetivo contra
  264–681 entregues por seção na linha de base significa que **toda seção será
  marcada `curta` e disparará uma passada de expansão** (+1 chamada cada). O
  usuário descobre depois de pagar. A infraestrutura existe inteira:
  `GET /api/estimativa` (`server.js:3737`), `estimativaDaAula` (`:4322`) e o fluxo
  de aprovação humana da Etapa 5. *Tradeoff*: é a menor distância entre o que o
  sistema já sabe e o que o usuário precisa decidir — mas a tela passa a exibir,
  em números, a distância entre a ambição declarada e a capacidade do modelo por
  chamada. Esforço S–M.
- **F — Separar "não alcançou a meta" de "saiu defeituosa".** `PROJECT.md:212-214`
  já diz o problema em prosa: com o dimensionamento por objetivo, `curta` virou o
  estado padrão de uma aula perfeitamente boa, e o botão "Regenerar aula(s)
  incompleta(s)" (`public/app.js:1250`) vai acender em quase toda aula.
  *Tradeoff*: um campo `metaAlcancada` ao lado de `estado` custa pouco e devolve
  utilidade ao botão, mas mexe em `estadoAulas`, que o plano 011 acabou de
  endurecer como gate do entregável, e exige migração de projetos já gravados.
  Fazer **depois** de 011 e 015. Esforço M.

### Higiene de segredos — conferida e fechada (2026-12-08)

Varredura sobre arquivos versionados e histórico, sem abrir `.env`, `.env.key`
nem `.env.encrypted` e sem rodar `env:decrypt`:

- `git log --all -- .env .env.key` → **vazio**. Nenhum dos dois esteve no índice.
- `.env.encrypted`: removido do índice em `04a6f9d`; o ciphertext permanece no
  histórico público, mas guarda apenas segredos mortos (ver rejeição acima).
- Nenhum ciphertext, chave, token ou nome de cliente em arquivo versionado.
- **Única exceção**: o caminho de máquina em `docs/baseline/capcut/projeto.json`,
  que virou o plano **027**.

### Escopo da auditoria de 2026-12-08

Os quatro subagentes paralelos despachados (correção, segurança/dependências,
testes/tooling, arquitetura/docs/direção) morreram todos no limite de uso da
conta antes de produzir qualquer achado. A categoria de **correção/bugs** foi
então auditada diretamente; as outras três foram retomadas depois que o limite
resetou, com briefing reduzido para não refazer o que já tinha sido coberto.

**Cada citação dos três relatórios foi verificada individualmente antes de entrar
aqui. Nenhuma caiu na verificação** — os três agentes foram disciplinados e
rejeitaram bastante coisa por conta própria, com motivo.

Vale registrar uma **convergência independente**: o agente de segurança e o de
testes encontraram o mesmo achado (a divergência entre `escHtml`, `esc` e
`orcEsc`, e o teste cego que deveria pegá-la) por caminhos diferentes, sem se
falarem. É o plano 028.

**Auditados**:
- A cadeia de dimensionamento e orçamento da Etapa 5 em `server.js` e
  `conteudo-secoes.js` (os 12 commits de `302f001`..`b5091ff`).
- `tests/setup-env.js` campo a campo, os testes de orçamento
  (`tests/unit/orcamento-de-saida.test.js`,
  `tests/integration/orcamento-no-servidor.test.js`) e o relatório de cobertura.
- A persistência de `sess.config` e a documentação das variáveis novas
  (`.env.example` × `PROJECT.md`).
- **Segurança**: `public/index.html` e `public/style.css` em profundidade (pela
  primeira vez em três rodadas), `public/markdown.js`, `public/orcamento.js`, os
  ~32 sinks `innerHTML`, os caminhos de upload/caminho/`exec`, o fluxo de texto
  não confiável até os prompts de `skills.js`, e varredura de segredos em todos
  os arquivos versionados **mais o histórico**.
- **Dependências**: `npm audit --omit=dev` e `npm outdated` reconciliados contra
  alcançabilidade real de cada advisory.
- **Testes/tooling**: a suíte inteira varrida atrás do padrão de asserção
  estrutural (ver a seção sobre ele), `jest.config.js`, `.githooks/`,
  `package.json`, `scripts/calibrar-fator-tokens.js`, e a higiene de
  `process.env` em seis arquivos de teste.
- **Arquitetura/docs/direção**: `openspec/specs/` inteiro contra o código
  (`npx openspec validate --specs` → 58 passed, 0 failed, que não detecta nada do
  achado SPEC-01 por ser validação estrutural), `PROJECT.md` §2.2/§3/§4/G07
  contra o comportamento real, `public/index.html` e `public/style.css` do ponto
  de vista de estrutura e acoplamento, e o mapa de dependências do `server.js`
  função a função no bloco de orçamento.

**Não auditados**: `bncc-data.js` (conteúdo pedagógico),
`openspec/changes/archive/` além de consultas pontuais, a qualidade pedagógica
dos prompts em `skills.js`, e o frontend em execução real — o projeto segue sem
ferramenta de DOM, então o achado do plano 029 (duas etapas visíveis na carga
fria) foi verificado **estruturalmente**, não observado rodando.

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
