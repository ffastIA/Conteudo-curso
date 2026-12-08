# Plan 027: Tirar o caminho de máquina da linha de base e impedir que ele volte

> **Instruções ao executor**: siga este plano passo a passo. Rode todo comando de
> verificação e confirme o resultado esperado antes de passar ao próximo passo.
> Se ocorrer qualquer coisa da seção "Condições de PARADA", pare e reporte — não
> improvise. Ao terminar, atualize a linha deste plano na tabela de
> `plans/README.md`.
>
> **Drift check (rode primeiro)**:
> `git diff --stat b5091ff..HEAD -- scripts/gerar-baseline.js docs/baseline/`
> Se algum arquivo em escopo mudou desde que este plano foi escrito, compare os
> trechos de "Estado atual" com o código vivo antes de prosseguir; se divergirem,
> trate como condição de PARADA.

## Status

- **Prioridade**: P1
- **Esforço**: S
- **Risco**: LOW
- **Depende de**: nenhum
- **Categoria**: security
- **Planejado em**: commit `b5091ff`, 2026-12-08

## Por que isto importa

O `CLAUDE.md` deste projeto tem uma regra permanente:

> Nada de segredo, caminho pessoal, nome de cliente ou dado de curso em arquivo
> versionado — inclusive em comentário, exemplo, spec ou plano.

Há exatamente uma violação dela no repositório, e **o repositório é público**:
`docs/baseline/capcut/projeto.json`, linha 12, campo `config.pastaProjeto`,
guarda um caminho absoluto de Windows que inclui um diretório de perfil de
usuário.

O dano direto é pequeno, e vale dizer isso com franqueza: o caminho aponta para
uma pasta temporária, o nome de usuário que aparece ali é um literal genérico, e
não há credencial nem dado de cliente junto. O resto da fixture é um curso
sintético gerado pelo próprio app.

O que justifica o plano é o mecanismo, não este caminho. `scripts/gerar-baseline.js`
copia o `projeto.json` **inteiro e verbatim** da pasta de trabalho para
`docs/baseline/<curso>/`, e essa pasta de trabalho é sempre um caminho absoluto
da máquina de quem rodou. Ou seja: apagar o valor à mão resolve hoje e a próxima
linha de base reintroduz o problema — possivelmente com um caminho menos
genérico, numa máquina diferente, num repositório que continua público. A
correção que importa é a redação na origem.

## Estado atual

### Arquivos envolvidos

- `docs/baseline/capcut/projeto.json` — fixture versionada, 1 campo a redigir.
- `scripts/gerar-baseline.js` — o gerador que a produz. Roda manualmente e
  **usa a chave real da OpenAI** (dezenas de chamadas, custo real). Você **não
  vai executá-lo** neste plano; veja as Condições de PARADA.

### `scripts/gerar-baseline.js:150` — de onde vem o caminho

```js
  const pasta = process.env.BASELINE_PASTA || path.join(os.tmpdir(), `baseline-${CURSO.id}`);
```

Caminho absoluto da máquina, sempre. Enviado ao servidor em `:156`:

```js
    await post('/api/config', { ...CURSO.config, pastaProjeto: pasta });
```

O servidor o grava em `sess.config.pastaProjeto` e o persiste no `projeto.json`.

### `scripts/gerar-baseline.js:188-194` — a cópia que versiona o caminho

```js
  // Artefatos leves para comparar depois (sem .docx).
  const scr = path.join(pasta, 'scr');
  for (const f of fs.existsSync(scr) ? fs.readdirSync(scr) : []) {
    if (/^(aula\d+_conteudo\.txt|pesquisa(_modulos)?\.json|notas_aulas\.json|revisao_log\.json|geracao_log\.json|projeto\.json)$/.test(f)) {
      fs.copyFileSync(path.join(scr, f), path.join(destino, f));
    }
  }
```

`projeto.json` entra na lista e é copiado byte a byte com `copyFileSync` — é
aqui que o caminho atravessa para a pasta versionada.

### Quem lê este campo na fixture

Ninguém. Verificado: `scripts/calibrar-fator-tokens.js` usa apenas
`geracao_log.json` e os `aula{NN}_conteudo.txt`. Nenhum teste lê
`docs/baseline/capcut/projeto.json`. Redigir o campo não quebra consumidor algum
— confirme você mesmo no Passo 1.

### Convenções do repositório a seguir

- **Comentários JSDoc em português** em toda função nova ou alterada.
- `scripts/gerar-baseline.js` não é coberto por `lint:docs`? Rode o comando e
  confira; se ele reclamar, documente o que for apontado.
- Mensagem de commit em português.

## Comandos que você vai precisar

| Propósito | Comando | Esperado |
|---|---|---|
| Testes | `npm test` | 65 suítes, exit 0 |
| JSDoc | `npm run lint:docs` | exit 0, sem avisos |
| Catálogo + site | `npm run docs` | exit 0 |
| Varredura de caminho | `git grep -lIE '[A-Z]:[\\/]{1,2}Users' -- . ':!docs/api' ':!package-lock.json'` | só `tests/unit/observabilidade.test.js` |

## Escopo

**Em escopo** (os únicos arquivos a modificar):
- `scripts/gerar-baseline.js`
- `docs/baseline/capcut/projeto.json`

**Fora de escopo** (NÃO toque, mesmo parecendo relacionado):
- `tests/unit/observabilidade.test.js` — as linhas 210, 258 e 419 contêm
  caminhos e e-mails que **parecem** dado pessoal e são **fixtures sintéticos do
  próprio mascarador**: o teste existe para provar que `mascarar()` os remove.
  Apagá-los destruiria o teste que protege contra vazamento. Deixe como está.
- Os demais arquivos de `docs/baseline/capcut/` — os `.txt` de conteúdo, as
  métricas e os logs são curso sintético, sem caminho nem PII.
- Reescrever o histórico do git. O ciphertext antigo de `.env.encrypted` já foi
  tratado: as credenciais foram rotatadas e a passphrase regerada antes da
  recriptografia (registrado em
  `openspec/changes/archive/2026-12-07-repositorio-publico-seguro/tasks.md`).
  Reescrever histórico aqui tem custo alto e ganho zero.
- O campo `pastaProjeto` em tempo de execução, no produto. Ele é funcional e
  precisa continuar sendo gravado no `projeto.json` de um projeto real; o que
  muda é só o que vai para a pasta versionada da linha de base.

## Git

- Branch: `advisor/027-caminho-fora-do-versionamento`
- Commit **em português**, imperativo. Exemplo real do `git log`: "Tira os
  segredos do versionamento e enterra Gamma e HeyGen".
- Não faça push nem abra PR a menos que o operador peça.

## Passos

### Passo 1: confirmar que ninguém lê o campo

Antes de mexer, prove que a redação é segura:

```
grep -rn "baseline" --include=*.js scripts/ tests/ | grep -v node_modules
grep -rn "pastaProjeto" --include=*.js tests/ scripts/
```

**Esperado**: nenhum consumidor de `docs/baseline/*/projeto.json` que leia
`config.pastaProjeto`. Se encontrar um, é condição de PARADA.

### Passo 2: redigir o campo na fixture versionada

Em `docs/baseline/capcut/projeto.json`, substitua o valor de
`config.pastaProjeto` pelo literal:

```
"<redigido pelo gerar-baseline.js>"
```

Preserve a formatação do arquivo (indentação de 2 espaços, mesma ordem de
chaves). Não altere nenhum outro campo.

**Verifique**:
```
node -e "const p=require('./docs/baseline/capcut/projeto.json').config.pastaProjeto;console.log(/^[A-Za-z]:/.test(p)||p.includes('/Users/'));"
```
→ imprime `false`.

### Passo 3: redigir na origem, para não voltar

Em `scripts/gerar-baseline.js`, o `projeto.json` deixa de ser copiado com
`copyFileSync` e passa a ser escrito com o campo redigido. Os demais arquivos
continuam sendo copiados como estão.

Forma alvo:

```js
  // `projeto.json` carrega `config.pastaProjeto`, que é um caminho absoluto da
  // máquina de quem rodou o script. Como `docs/baseline/` é versionado e o
  // repositório é público, o campo é redigido aqui, na origem — apagá-lo à mão
  // depois só funcionaria até a próxima linha de base.
  // Regra: CLAUDE.md, "Nada de segredo, caminho pessoal, nome de cliente ou
  // dado de curso em arquivo versionado".
  const PASTA_REDIGIDA = '<redigido pelo gerar-baseline.js>';
  ...
    if (f === 'projeto.json') {
      const p = lerJson(path.join(scr, f), {});
      if (p.config) p.config.pastaProjeto = PASTA_REDIGIDA;
      fs.writeFileSync(path.join(destino, f), JSON.stringify(p, null, 2), 'utf-8');
    } else {
      fs.copyFileSync(path.join(scr, f), path.join(destino, f));
    }
```

`lerJson` já existe neste arquivo (usado em `:83`); reuse-a em vez de criar
outra. Se ela não aceitar um caminho arbitrário, leia com
`JSON.parse(fs.readFileSync(..., 'utf-8'))` dentro de um `try`.

**Verifique**: `node -c scripts/gerar-baseline.js` (ou
`node --check scripts/gerar-baseline.js`) → exit 0, sem erro de sintaxe.

### Passo 4: varrer o repositório inteiro

```
git grep -lIE '[A-Z]:[\\/]{1,2}Users' -- . ':!docs/api' ':!package-lock.json'
```

**Esperado**: a saída lista **apenas** `tests/unit/observabilidade.test.js` (os
fixtures de mascaramento, que ficam). Se `docs/baseline/capcut/projeto.json`
ainda aparecer, o Passo 2 não pegou todas as ocorrências.

Rode também, por garantia, uma varredura de e-mail e de nome de cliente:

```
git grep -nIE '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' -- . ':!docs/api' ':!package-lock.json' ':!*.md'
```

Qualquer acerto fora de `tests/unit/observabilidade.test.js` é condição de
PARADA — **não apague por conta própria**, reporte.

### Passo 5: fechar a mudança

```
npm run lint:docs && npm run docs && npm test
```

Os três precisam terminar sem erro.

## Plano de teste

Não há teste automatizado novo aqui, e a razão é específica: o único jeito de
testar o Passo 3 de ponta a ponta é rodar `gerar-baseline.js`, que **usa a chave
real da OpenAI e custa dinheiro**. Não rode.

O que entra no lugar:

1. A verificação do Passo 2 (o `node -e` que imprime `false`).
2. A varredura do Passo 4, que é a verificação que realmente importa e cobre o
   repositório inteiro, não só este arquivo.
3. **Opcional, se quiser cobertura de verdade**: extrair a redação para uma
   função pura exportada de `scripts/gerar-baseline.js` (ex.:
   `redigirProjeto(obj)`) e testá-la em `tests/unit/` com um objeto montado à
   mão. Siga o padrão de `tests/unit/esc-html.test.js`, que testa função pura
   extraída sem subir o servidor. Faça isto **apenas** se não exigir mudar a
   estrutura do script além da extração.

## Critérios de pronto

Todos devem valer:

- [ ] `npm run lint:docs` sai 0, sem avisos
- [ ] `npm run docs` sai 0
- [ ] `npm test` sai 0
- [ ] `node -e "const p=require('./docs/baseline/capcut/projeto.json').config.pastaProjeto;console.log(/^[A-Za-z]:/.test(p));"` → `false`
- [ ] `git grep -lIE '[A-Z]:[\\/]{1,2}Users' -- . ':!docs/api' ':!package-lock.json'` lista **só** `tests/unit/observabilidade.test.js`
- [ ] `grep -c "copyFileSync" scripts/gerar-baseline.js` → ainda ≥ 1 (os outros artefatos continuam sendo copiados)
- [ ] `node --check scripts/gerar-baseline.js` sai 0
- [ ] `git status` não mostra arquivo modificado fora da lista "Em escopo"
- [ ] Linha deste plano atualizada em `plans/README.md`

## Condições de PARADA

Pare e reporte, sem improvisar, se:

- **Você for tentado a executar `scripts/gerar-baseline.js`.** Não execute. Ele
  usa a chave real da OpenAI e faz dezenas de chamadas pagas. A verificação
  deste plano é estática, de propósito.
- O Passo 1 revelar algum consumidor de `config.pastaProjeto` na fixture.
- O Passo 4 encontrar caminho de máquina, e-mail ou nome próprio em qualquer
  arquivo versionado fora de `tests/unit/observabilidade.test.js`. **Não apague
  nada por conta própria** — pode ser fixture deliberada, como as daquele
  arquivo. Reporte o `arquivo:linha` e o tipo de dado, nunca o valor.
- Você encontrar segredo de verdade (chave, token, senha) em arquivo versionado.
  Nesse caso reporte imediatamente, cite só `arquivo:linha` e o tipo, **nunca
  reproduza o valor**, e recomende rotação no provedor — não basta apagar do
  arquivo.
- O código em "Estado atual" não bater com os trechos citados.

## Notas de manutenção

- **O que vai interagir com isto**: qualquer mudança na lista de arquivos que
  `gerar-baseline.js` copia para `docs/baseline/`. Hoje a regex em `:191` é a
  porta de entrada da pasta versionada; todo arquivo novo que entrar nela
  precisa ser avaliado quanto a caminho, PII e dado de curso real antes de ser
  incluído.
- **O que o revisor deve olhar**: se a redação está no gerador e não só na
  fixture. Corrigir só o `.json` é o conserto que parece pronto e volta sozinho
  na próxima execução.
- **Observação adicional, fora deste plano**: a mesma fixture ainda carrega as
  chaves `heygenConfig`, `roteirosAvatarGerados`, `videosAvatarGerados`,
  `slidesGerados` e `duracaoAvatarDefault`, de funcionalidades removidas do
  produto. Não é questão de segurança e não entra aqui — está registrado para a
  auditoria de arquitetura decidir se é fixture velha ou código vivo.
