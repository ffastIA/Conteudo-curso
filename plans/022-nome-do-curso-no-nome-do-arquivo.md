# Plan 022: Nome do curso vira nome de arquivo sem passar pelo `slugify`

> **Executor instructions**: Siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de ir ao próximo passo. Se
> ocorrer qualquer item de "STOP conditions", pare e reporte — não improvise.
> Ao terminar, atualize a linha deste plano em `plans/README.md`.
>
> **Drift check (rode primeiro)**: `git diff --stat 302f001..HEAD -- server.js`

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: bug
- **Planned at**: commit `302f001`, 2026-12-07

## Por que isso importa

O projeto tem um `slugify` que existe exatamente para transformar o nome do
curso em nome de arquivo seguro — ele remove `\ / : * ? " < > |` e corta em 80
caracteres. Dois pontos que montam nome de arquivo **não o usam**: fazem só
`.replace(/\s+/g, '_')`, que troca espaços e deixa tudo o mais passar.

Consequências com um nome de curso como `Backend 2025/2026` ou
`Node.js: fundamentos`:

- no Windows, `fs.writeFileSync` falha com `ENOENT`/`EINVAL` e a exportação
  devolve 500 com uma mensagem técnica — o usuário não faz ideia de que o
  problema é o nome que ele digitou;
- em Linux/macOS, a barra é separador de diretório: o arquivo tenta ser escrito
  em `<pasta>/Backend 2025/2026_conteudo.docx`, numa subpasta que não existe;
- um nome iniciado por `..` escreveria **fora** da pasta do projeto.

O nome vem do próprio usuário, então isso não é uma vulnerabilidade — é um
tropeço de robustez numa das últimas telas do fluxo, depois de o curso inteiro
ter sido gerado. O conserto é usar a função que já existe.

## Estado atual

A função correta (`server.js:1478-1484`):

```js
function slugify(s) {
  return (s || 'curso')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'curso';
}
```

Ela já é usada onde importa mais (`server.js:1492`, nome da pasta do projeto):

```js
  const dir = sess.config?.pastaProjeto?.trim() || path.join(SAIDAS_ROOT, slugify(sess.config?.nome));
```

Os dois pontos que não a usam:

```js
// server.js:5173 — POST /api/export/:step
    const filename = `${(sess.config.nome || 'curso').replace(/\s+/g, '_')}_${step}.docx`;

    const fullPath = path.join(courseRootDir(sess), filename);
    fs.writeFileSync(fullPath, buffer);
```

```js
// server.js:6142-6143 — POST /api/finalizar-conteudo
    const nomeSlug = (sess.config.nome || 'curso').replace(/\s+/g, '_');
    const filename = `${nomeSlug}_conteudo_final.docx`;
```

Atenção ao segundo: `filename` é calculado e **nunca usado** — a escrita logo
abaixo (`server.js:6150`) usa o literal `'conteudo_final.docx'`:

```js
    fs.writeFileSync(path.join(rootDir, 'conteudo_final.docx'), buffer);
```

Ou seja, em `/api/finalizar-conteudo` há duas variáveis mortas. Confirme isso
você mesmo com `grep -n "filename\|nomeSlug" server.js` antes de mexer: se
`filename` for usado em algum cabeçalho mais abaixo, o tratamento muda.

Convenções do repo:

- `server.js` sem `console.*`; JSDoc em português.
- Nenhuma dependência npm nova.
- `slugify` é exportada em `server.js:6439` (`module.exports.slugify = slugify;`),
  então é testável direto do módulo.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 56 suítes / 869 testes, exit 0 |
| Testes de export | `npx jest $(grep -rln "api/export" tests/ \| tr '\n' ' ')` | todos passam |
| Lint JSDoc | `npm run lint:docs` | exit 0 |

## Escopo

**Em escopo:**

- `server.js` — as linhas 5173 e 6142-6143
- o teste de integração do export (localize com `grep -rln "api/export" tests/`)

**Fora de escopo — NÃO toque:**

- `slugify` em si — está correta e é usada para nomear pastas; mudá-la renomearia
  pastas de projetos existentes.
- `courseRootDir` / `courseScrDir`.
- Os nomes de arquivo fixos (`conteudo_final.docx`, `aulaNN_conteudo.txt`,
  `plano_de_aula.txt`) — não dependem do nome do curso.
- **A validação de pasta em `POST /api/carregar-projeto`.** Numa leitura
  anterior isso parecia faltar uma guarda de caminho; não falta. A rota chama
  `validarPastaProjeto` (`server.js:2355`), e o aplicativo é local-first por
  desenho (o `PROJECT.md` lista multi-tenancy e autenticação como non-goals) —
  escolher uma pasta qualquer da máquina é a funcionalidade, não um furo.
  **Não "conserte" isso.**
- Validar o nome do curso na entrada (Etapa 1) — seria mudança de UX e de spec.

## Git workflow

- Branch: `advisor/022-slugify-nome-arquivo`
- Um commit, mensagem em português.
- Não faça push nem abra PR.

## Passos

### Passo 1: Usar `slugify` no export

Em `server.js:5173`:

```js
    // slugify: o nome do curso é digitado pelo usuário e pode conter / : * ? " < > |,
    // que quebram a escrita no Windows e viram separador de diretório no Linux.
    const filename = `${slugify(sess.config.nome)}_${step}.docx`;
```

`slugify` já trata `undefined` (devolve `'curso'`), então o `|| 'curso'` sai.

**Verify**:

```bash
grep -n "slugify(sess.config.nome)" server.js   # Esperado: ao menos esta linha
npm test
```

### Passo 2: Limpar `/api/finalizar-conteudo`

Confirme primeiro:

```bash
sed -n '6138,6160p' server.js
grep -n "filename" server.js | sed -n '1,20p'
```

Se `nomeSlug` e `filename` forem mesmo inutilizados nessa rota (a escrita usa o
literal `'conteudo_final.docx'`), **remova as duas linhas**. Código morto que
parece decidir o nome do arquivo é pior que ausência de código: a próxima pessoa
vai acreditar nele.

Se `filename` for usado mais abaixo (por exemplo num `Content-Disposition`),
**não remova**: troque por `slugify(sess.config.nome)`, como no Passo 1.

Diga no relatório qual dos dois caminhos você seguiu e com que evidência.

**Verify**: `npm test` → exit 0.

### Passo 3: Teste

No arquivo de integração do export, acrescente:

```js
test('nome de curso com caracteres de caminho não quebra a exportação', async () => {
  // Nome que contém / e : — barra é separador de diretório no Linux e os dois
  // são proibidos em nome de arquivo no Windows.
  // (monte a sessão como os testes vizinhos deste arquivo fazem, com
  //  config.nome = 'Backend 2025/2026: Node.js')
  const r = await ag.post('/api/export/plano-ensino').send({});
  expect(r.status).toBe(200);
  expect(path.basename(r.body.path)).toBe(r.body.path.split(path.sep).pop());
  expect(path.basename(r.body.path)).not.toContain('/');
  expect(path.basename(r.body.path)).not.toContain(':');
  expect(fs.existsSync(r.body.path)).toBe(true);
});
```

Adapte à forma exata como o arquivo monta a sessão e chama a rota — leia os
testes vizinhos antes. O essencial é: o arquivo **existe** em disco e o nome
não carrega separador de caminho.

**Verify**: o teste passa; e falha se você reverter o Passo 1 (verifique, em
Linux o `writeFileSync` falha com ENOENT; em Windows, com EINVAL — nos dois
casos o teste deve ficar vermelho).

### Passo 4: Fechar com o checklist do projeto

```bash
npm run lint:docs && npm run docs && npm test
```

## Plano de testes

- **Teste novo** (1): exportação com nome de curso contendo `/` e `:`.
- **Padrão a seguir**: os testes de `/api/export` já existentes.
- **Verificação**: `npm test` → 56 suítes, 870 testes, exit 0.

## Critérios de conclusão

- [ ] `grep -n "replace(/\\\\s+/g, '_')" server.js` → nenhuma ocorrência
      restante em montagem de nome de arquivo
- [ ] `grep -c "slugify(" server.js` aumentou em relação ao baseline
- [ ] `npm test` exit 0 com o teste novo
- [ ] O teste novo falha quando o Passo 1 é revertido (verificado)
- [ ] `npm run lint:docs` exit 0
- [ ] `git diff --stat` mostra apenas `server.js` e o arquivo de teste
- [ ] Linha do plano 022 atualizada em `plans/README.md`

## STOP conditions

- `filename` em `/api/finalizar-conteudo` estar realmente em uso: não remova,
  troque pelo `slugify` e reporte.
- `slugify` não estar no escopo do ponto que você vai editar (é função de
  módulo em `server.js`, então deve estar) — se não estiver, reporte.
- Algum teste existente depender do nome de arquivo antigo: leia e reporte; se
  for só o separador de espaços, `slugify` produz o mesmo resultado para nomes
  comuns e o teste deve continuar passando.
- Vontade de mexer na validação de pasta de `/api/carregar-projeto` — está fora
  de escopo por decisão, com motivo registrado acima.

## Notas de manutenção

- Regra que fica: **todo nome de arquivo derivado de texto do usuário passa por
  `slugify`.** Hoje são dois pontos; se aparecer um terceiro, é o mesmo bug.
- `slugify` corta em 80 caracteres. Com sufixos longos (`_revisao-qualidade.docx`)
  o nome final passa disso — é aceitável nos sistemas de arquivo atuais, mas se
  algum dia aparecer erro de caminho longo no Windows, é por aqui.
- Quem revisar deve conferir que o `|| 'curso'` saiu junto: mantê-lo não quebra
  nada, mas duplica a responsabilidade que `slugify` já tem.
