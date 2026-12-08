# Tasks

## 1. Módulo puro (`conteudo-secoes.js`)
- [x] 1.1 Substituir `MAX_SECOES` por `MAX_OBJETIVOS_PADRAO` (12) e
  `MAX_SECOES_ABSOLUTO` (20), com o comentário explicando por que são dois
- [x] 1.2 `parseRoteiroAula` aceita `maxObjetivos` e conta só `tipo === 'conteudo'`
- [x] 1.3 Guarda absoluta aplicada sobre o array bruto, antes do laço
- [x] 1.4 `Math.min` interno: nenhum valor de parâmetro ultrapassa a guarda absoluta
- [x] 1.5 Callback `aoRejeitar(motivo)` com `{motivo, objetivos, secoes, max}`
- [x] 1.6 Exportar as duas constantes; módulo continua sem `require` e sem `process.env`

## 2. Prompt (`skills.js`)
- [x] 2.1 `roteiroAulaSkill` recebe `maxObjetivos` e declara o limite ao modelo
- [x] 2.2 Bloco de `correcao`, no padrão de `planLessonsSkill`
- [x] 2.3 Corrigir a meta: "para CADA seção de objetivo", não "no total"

## 3. Servidor (`server.js`)
- [x] 3.1 `maxObjetivosPorAula()` com o mesmo padrão dos demais helpers de ambiente
- [x] 3.2 Laço do roteiro passa `maxObjetivos` e a correção da tentativa anterior
- [x] 3.3 Aviso de desistência nomeia causa, número e parâmetro
- [x] 3.4 Remover o aviso genérico duplicado no chamador
- [x] 3.5 Corrigir o bloco JSDoc órfão de `metaMaxPorObjetivo` (estava sobre
  `fatoresNivelDoAmbiente`) e o texto "por aula" → "por objetivo"

## 4. Testes
- [x] 4.1 Unitário: 12 objetivos + sinótico + síntese passam (pune contar seções)
- [x] 4.2 Unitário: 13 objetivos recusados; `maxObjetivos=4` recusa 5
- [x] 4.3 Unitário: guarda absoluta barra 50 seções com `maxObjetivos=99`
- [x] 4.4 Unitário: `aoRejeitar` distingue `formato` de `objetivos-demais` e não
  dispara quando o roteiro é aceito
- [x] 4.5 Unitário (`skills`): teto no prompt, meta por seção, correção presente
  só na retentativa
- [x] 4.6 Integração: excesso na 1ª e acerto na 2ª não cai na passada única —
  ancorado no `modo` registrado, não na contagem de chamadas
- [x] 4.7 Integração: insistindo, o aviso nomeia causa e parâmetro
- [x] 4.8 Cada correção verificada contra o bug revertido

## 5. Documentação
- [x] 5.1 `.env.example`: `MAX_OBJETIVOS_POR_AULA`, dizendo o que limita e o que não
- [x] 5.2 `PROJECT.md §3.4`: teto do total, contagem por tipo, retentativa guiada
- [x] 5.3 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 5.4 `npx openspec validate --specs` sem erro
