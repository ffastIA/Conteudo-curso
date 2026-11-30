## Fase 1 — Backend: skills e endpoints de extração/consolidação

### 1. Skills no `skills.js`

- [ ] 1.1 Definir `SCHEMA_TOPICOS` e `SCHEMA_CATALOGO` como constantes de JSON Schema para structured outputs
- [ ] 1.2 Implementar `extrairTopicosSkill({ pesquisa_id, conteudo_pesquisa, nome, nivel })` usando `gpt-4o-mini` com `response_format: { type: 'json_schema', schema: SCHEMA_TOPICOS }`
- [ ] 1.3 Implementar `consolidarCatalogoSkill({ topicos_por_pesquisa, nome, nivel })` usando `gpt-4o` com `response_format: { type: 'json_schema', schema: SCHEMA_CATALOGO }`

### 2. Endpoint `/api/curadoria/extrair` em `server.js`

- [ ] 2.1 Verificar existência de `scr/pesquisa.txt`; retornar 400 se ausente
- [ ] 2.2 Parsear resultados individuais por consulta a partir de `scr/pesquisa.json`
- [ ] 2.3 Processar consultas em paralelo com limite `CONTEUDO_PARALELISMO` usando `extrairTopicosSkill`
- [ ] 2.4 Enviar SSE `progress` por consulta ("Extraindo tópicos da consulta N de M…")
- [ ] 2.5 Gravar `scr/topicos_por_pesquisa.json` com resultado agregado
- [ ] 2.6 Enviar SSE `done` com contagem total de tópicos

### 3. Endpoint `/api/curadoria/consolidar` em `server.js`

- [ ] 3.1 Verificar existência de `scr/topicos_por_pesquisa.json`; retornar 400 se ausente
- [ ] 3.2 Chamar `consolidarCatalogoSkill` com todos os tópicos
- [ ] 3.3 Inicializar `selecionado: true` para temas com `sugerido: true`
- [ ] 3.4 Gravar `scr/catalogo_temas.json`
- [ ] 3.5 Atualizar `sess.catalogoTemas` em memória
- [ ] 3.6 Enviar SSE `done` com total de temas

### 4. Endpoint `POST /api/curadoria/confirmar` em `server.js`

- [ ] 4.1 Validar payload `{ temas: [{ id, selecionado, nivel, motivo_exclusao? }] }`
- [ ] 4.2 Verificar que ao menos um tema tem `selecionado: true`; retornar 400 se todos desmarcados
- [ ] 4.3 Mesclar decisões no `catalogo_temas.json` existente
- [ ] 4.4 Acrescentar entrada em `scr/revisao_log.json` com timestamp e resumo
- [ ] 4.5 Atualizar `sess.catalogoTemas` em memória
- [ ] 4.6 Responder `{ ok: true, temas_selecionados: N }`

### 5. Endpoint SSE `/api/curadoria/pesquisa-complementar` em `server.js`

- [ ] 5.1 Receber `?tema=X`; normalizar e verificar duplicata no `catalogo_temas.json`; retornar 409 se encontrado
- [ ] 5.2 Realizar busca web para o tema no contexto do curso
- [ ] 5.3 Extrair tópicos com `extrairTopicosSkill`
- [ ] 5.4 Mesclar novo tema no `catalogo_temas.json` com `origem: 'complementar'`
- [ ] 5.5 Enviar SSE `done` com o novo tema

---

## Fase 2 — Backend: plano de ensino estruturado

### 6. Modificação de `/api/plano-ensino` em `server.js`

- [ ] 6.1 Verificar existência de `scr/catalogo_temas.json`; retornar 400 orientativo se ausente
- [ ] 6.2 Verificar que ao menos um tema tem `selecionado: true`; retornar 400 se todos desmarcados
- [ ] 6.3 Ler temas selecionados e passar `temas_selecionados` para `planoEnsinoSkill`

### 7. Modificação de `planoEnsinoSkill` em `skills.js`

- [ ] 7.1 Aceitar parâmetro `temas_selecionados: [{ tema, nivel, sinonimos }]`
- [ ] 7.2 Adicionar bloco "## Temas aprovados para o plano" ao prompt com a lista estruturada
- [ ] 7.3 Adicionar instrução: "Cada tema aprovado deve aparecer em ao menos um módulo do plano"

### 8. Carregamento de projeto em `server.js`

- [ ] 8.1 Em `carregarProjeto`, após restaurar campos existentes, tentar ler `scr/catalogo_temas.json`
- [ ] 8.2 Se arquivo existe e é JSON válido: `sess.catalogoTemas = JSON.parse(conteudo)`
- [ ] 8.3 Se arquivo ausente ou JSON inválido: `sess.catalogoTemas = null` (sem erro)

---

## Fase 3 — Frontend: tela de curadoria

### 9. HTML em `public/index.html`

- [ ] 9.1 Adicionar `<section id="step-curadoria">` entre Etapas 2 e 3 com:
  - Título "Curadoria de Temas"
  - Botão "Extrair Tópicos" (aciona `/api/curadoria/extrair`)
  - Botão "Consolidar Catálogo" (aciona `/api/curadoria/consolidar`)
  - Tabela de temas com colunas: checkbox, tema, nível, frequência, fontes, badge origem
  - Filtros: Todos / Sugeridos / Descartados
  - Botão "Adicionar tema" com input de texto
  - Botão "Confirmar Temas"

### 10. Handlers em `public/app.js`

- [ ] 10.1 `executarExtracao()` → SSE `/api/curadoria/extrair`; exibir progresso por consulta
- [ ] 10.2 `executarConsolidacao()` → SSE `/api/curadoria/consolidar`; renderizar tabela ao `done`
- [ ] 10.3 `renderizarCatalogo(catalogo)` → monta tabela com checkboxes e dropdowns de nível
- [ ] 10.4 Listener de checkbox → alerta inline para temas com `frequencia >= 0.5`
- [ ] 10.5 Listener de dropdown de nível → atualiza estado local
- [ ] 10.6 Listener de filtros → filtra linhas da tabela por estado de seleção
- [ ] 10.7 `confirmarTemas()` → validar ao menos 1 selecionado; POST `/api/curadoria/confirmar`; habilitar Etapa 3
- [ ] 10.8 `adicionarTema(nome)` → verificar input não vazio; SSE `/api/curadoria/pesquisa-complementar`; tratar 409

---

## Fase 4 — Orçamento e testes

### 11. Orçamento em `orcamento.js`

- [ ] 11.1 Registrar custo estimado de `extrairTopicosSkill` × N consultas no orçamento diário
- [ ] 11.2 Registrar custo estimado de `consolidarCatalogoSkill` no orçamento diário

### 12. Testes

- [ ] 12.1 Executar `npm test` e confirmar que todos os testes continuam verdes antes e depois
- [ ] 12.2 Teste manual: gerar JavaScript Básico → verificar que `catalogo_temas.json` contém fetch/HTTP com `sugerido: true`
- [ ] 12.3 Teste manual: desmarcar tema com frequência ≥ 50% → confirmar alerta exibido
- [ ] 12.4 Teste manual: gerar plano de ensino após curadoria → verificar que temas aprovados aparecem nos módulos
- [ ] 12.5 Teste manual: acionar `/api/plano-ensino` sem `catalogo_temas.json` → confirmar erro 400 orientativo
- [ ] 12.6 Teste manual: carregar projeto com curadoria concluída → confirmar tabela de temas renderizada
- [ ] 12.7 Teste manual: pesquisa complementar de tema duplicado → confirmar 409 e mensagem na UI
