## 1. Implementação

- [x] 1.1 Inserir bloco de pesquisa web dos objetivos em `GET /api/curadoria/extrair` (server.js), após o loop principal e antes de gravar `topicos_por_pesquisa.json`

## 2. Verificação

- [ ] 2.1 Rodar `npm test` e confirmar que os 923 testes continuam verdes
- [ ] 2.2 Teste funcional: configurar curso com objetivos preenchidos, rodar extrair, inspecionar `topicos_por_pesquisa.json` e confirmar entrada `pesquisa_id: "c_obj"`
- [ ] 2.3 Rodar consolidar e confirmar que temas dos objetivos aparecem com `fontes: ["c_obj"]` no `catalogo_temas.json`
