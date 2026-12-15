## 1. Migrar para `curadoria-temas` o que só existe em `curadoria-extracao`

- [x] 1.1 Delta `curadoria-temas` MODIFIED "Consolidação e classificação do catálogo": declarar o modelo de pesquisa (`gpt-4o`) e o porquê
- [x] 1.2 Delta `curadoria-temas` MODIFIED "Extração de tópicos por pesquisa": tolerância a falha parcial, com cenário
- [x] 1.3 Conferir que nenhum outro fato de `curadoria-extracao` ficou sem destino (varrer os três requisitos linha a linha)

## 2. Escrever a regra real de seleção

- [x] 2.1 Delta `curadoria-temas`: `selecionado` decidido pelo servidor — sugerido **e** nível pedido, com objetivo sempre marcado; tirar "null inicial" do schema
- [x] 2.2 Delta `curadoria-temas` ADDED "Filtro de níveis da consolidação": `?niveis`, padrão `basico`, `niveis_selecionados` gravado, exceção dos objetivos
- [x] 2.3 Delta `curadoria-temas`: o cenário de cobertura total passa a dizer que a cobertura é instruída no prompt (a nova tentativa por tópico órfão não existe)

## 3. Alinhar a tela

- [x] 3.1 Delta `curadoria-ui` MODIFIED: checkbox inicial por `selecionado`, não por `sugerido`
- [x] 3.2 Delta `curadoria-ui`: filtro "Sugeridos" separa por `selecionado`
- [x] 3.3 Delta `curadoria-ui`: texto do alerta de alta frequência igual ao da tela; alertas são informativos; precedência do alerta de objetivo

## 4. Aposentar `curadoria-extracao`

- [x] 4.1 Delta `curadoria-extracao` REMOVED com os três requisitos
- [x] 4.2 `.openspec.yaml` com `retire_capabilities: true`

## 5. Verificação

- [x] 5.1 `openspec validate --all` sem erros
- [x] 5.2 `npm test` verde (nenhum teste fixa texto destas specs — conferir)
- [x] 5.3 Depois do sync: `openspec/specs/curadoria-extracao/` não existe mais
- [x] 5.4 Depois do sync: `curadoria-temas` traz o modelo da consolidação e a falha parcial
- [x] 5.5 Depois do sync: `PROJECT.md` atualiza a contagem de capabilities (o teste `docs-sincronizadas` a confere)
