# Tarefas

## 1. Medir antes de estimar
- [ ] 1.1 Extrair de `uso.json` de um curso real o consumo por chamada da Etapa 2:
  a chamada de economia dos temas dos objetivos e uma consulta de pesquisa
  (entrada, saída e modelo)
- [ ] 1.2 Conferir os perfis `curadoria-extracao` e `curadoria-consolidacao`
  contra o uso real da mesma fonte, corrigindo os números se divergirem
- [ ] 1.3 Registrar no `design.md` os números medidos e a data da amostra

## 2. Perfis de consumo (`custo.js`)
- [ ] 2.1 Perfil `pesquisa-curso` (unidade `consulta`, modelo `pesquisa`) com os
  tokens medidos em 1.1
- [ ] 2.2 Perfil `temas-objetivos` (unidade `chamada`, modelo `economia`) para a
  leitura dos temas que abre a Etapa 2
- [ ] 2.3 JSDoc em português dos dois, dizendo de onde vieram os números

## 3. Estimativa composta (`custo.js`)
- [ ] 3.1 Função que soma partes `[{ etapa, unidades }]`, devolvendo tokens,
  custo e faixa do total, com o fator de calibração aplicado por parte
- [ ] 3.2 `estimarEtapa` fica intacta: a composta a usa, não a substitui
- [ ] 3.3 Teste: soma de duas partes com modelos diferentes bate com a soma das
  duas estimativas isoladas
- [ ] 3.4 Teste: parte com zero unidades não altera o total nem quebra a faixa

## 4. Rota (`server.js`)
- [ ] 4.1 `etapa=pesquisa-curso`: unidades = consultas planejadas limitadas pelo
  teto do perfil ativo, mais a consulta da BNCC quando ativa, somadas à chamada
  de economia
- [ ] 4.2 `etapa=curadoria`: unidades = um por achado da pesquisa gravada, mais
  uma consolidação; sem pesquisa gravada, zero
- [ ] 4.3 Mapa `etapaRota` traduz as duas para as chaves de calibração
  (`search`, `curadoria_extrair`, `curadoria_consolidar`)
- [ ] 4.4 A recusa 400 passa a listar as etapas aceitas
- [ ] 4.5 Testes de integração das duas etapas, incluindo o caso sem pesquisa e
  o do perfil Econômico limitando a conta

## 5. Tela (`public/app.js`, `public/orcamento.js`)
- [ ] 5.1 Estimativa exibida antes de iniciar a Etapa 2, como nas Etapas 4-6
- [ ] 5.2 Estimativa exibida antes de iniciar a Etapa 2.5
- [ ] 5.3 Aviso de saldo insuficiente vale para as duas
- [ ] 5.4 Teste de UI do texto exibido e do aviso

## 6. Documentação
- [ ] 6.1 `PROJECT.md`: as duas etapas passam a ter estimativa, com a unidade de
  cada uma
- [ ] 6.2 `npm run lint:docs`, `npm run docs` e `npm test` verdes; catálogo de
  prompts no commit
- [ ] 6.3 `openspec validate --all` sem erro

## 7. Verificação com curso real
- [ ] 7.1 Abrir a Etapa 2 de um curso e comparar a estimativa com o gasto real
  registrado em `uso.json` ao final
- [ ] 7.2 Repetir para a Etapa 2.5
- [ ] 7.3 Registrar os dois pares (estimado × real) no `design.md` antes de
  arquivar
