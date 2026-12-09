# Tasks

> Ordem deliberada: a declaração de autoridade primeiro, porque vale em todo
> prompt e é o que o restante assume; depois a âncora do assunto, porque sem ela
> o corpus continua sendo de outro curso e todo ajuste de curadoria opera sobre
> dado errado; só então o eixo, a frequência e a tela.

## 0. Separação de autoridade (`skills.js`)
- [x] 0.1 `pedagCtxBlock` emite a declaração: metodologia, nível e modalidade
  governam a forma; objetivos e temas aprovados governam o assunto
- [x] 0.2 Sem metodologia e sem BNCC, nada é emitido (comportamento de hoje)
- [x] 0.3 `NIVEL_PESO_ALTO` nomeia a dimensão em que a metodologia prevalece,
  em vez de prevalecer sobre tudo
- [x] 0.4 `planoEnsinoSkill`: a ementa é a expressão formal dos objetivos e não
  exclui tema aprovado
- [x] 0.5 Testes: a declaração aparece nas 18 chamadas de `pedagCtxBlock`; o
  `system` das skills geradoras limita a precedência à forma; bloco vazio
  continua vazio
- [x] 0.6 `npm run docs` — o catálogo de prompts muda em 18 skills; conferir que
  a diferença é só a declaração

## 1. Temas e coerência dos objetivos (`skills.js`, `server.js`)
- [x] 1.1 Skill nova (modelo de economia, resposta em JSON com schema) que
  devolve os temas de conteúdo dos objetivos **e** o veredito de coerência de
  `nome` e `publico`
- [x] 1.2 Incluir a skill nova em um grupo de `GRUPOS` em
  `scripts/gerar-catalogo-prompts.js` (CLAUDE.md)
- [x] 1.3 Teto `CURADORIA_MAX_CONSULTAS_OBJETIVOS` (padrão 4); temas excedentes
  agrupados na última consulta, sem descarte
- [x] 1.4 Falha da chamada (timeout, JSON inválido) → log e segue com o texto
  integral dos objetivos; a checagem nunca bloqueia por falha própria
- [x] 1.5 Testes: prosa com dois temas numa frase, lista numerada, acima do teto,
  objetivos vazios, falha da chamada
- [x] 1.6 A chamada auxiliar entra no gasto mas NÃO calibra a estimativa da etapa
  (`semCalibracao`): sem isso, uma Etapa 2 toda servida pelo cache deixaria só ela
  na amostra e ensinaria ao estimador que a etapa é barata
- [x] 1.7 Teste: acerto de cache na Etapa 2 não move o fator de calibração

## 2. Âncora do assunto nas consultas (`skills.js`)
- [x] 2.1 `planejarConsultasPesquisa` passa a receber os temas extraídos e a
  derivar deles o assunto das consultas de conteúdo
- [x] 2.2 O nome do curso sai do papel de assunto e fica como identificação;
  ementa, público e nível seguem como contexto
- [x] 2.3 Objetivos vazios mantêm o planejamento de hoje
- [x] 2.4 Teste: nome sem valor semântico não aparece como assunto de nenhuma
  consulta de conteúdo

## 3. Parada por divergência (`server.js`, `public/app.js`, `public/index.html`)
- [x] 3.1 A checagem roda antes da primeira busca da Etapa 2
- [x] 3.2 Divergência → evento SSE próprio com o campo divergente e o assunto
  declarado nos objetivos; nenhuma busca é disparada
- [x] 3.3 Tela mostra o conflito campo a campo, com confirmar ou corrigir
- [x] 3.4 Confirmação prossegue sem alterar os campos e não se repete na mesma
  sessão para os mesmos valores
- [x] 3.5 Testes: divergência no nome, divergência no público, confirmação,
  campos coerentes (sem parada), falha da checagem (sem parada)

## 4. Eixo da consulta (`skills.js`, `server.js`)
- [x] 4.1 `planejarConsultasPesquisa` declara `eixo` em cada consulta (`c3` e
  `c5` como `didatica`, as demais como `conteudo`)
- [x] 4.2 `/api/search` persiste `eixo` por achado em `pesquisa.json`
- [x] 4.3 Leitura tolerante: achado sem `eixo` é tratado como `conteudo`
- [x] 4.4 Teste: planejamento declara o eixo de cada consulta; achado antigo sem
  eixo não muda o comportamento

## 5. Metodologia como contexto, não assunto (`skills.js`)
- [x] 5.1 `pesquisaWebSkill` ganha a frase de enquadramento junto ao
  `pedagCtxBlock`, mantendo o bloco (regra do CLAUDE.md)
- [x] 5.2 Teste estático: o prompt contém o bloco E a frase de enquadramento

## 6. Extração ciente dos objetivos (`skills.js`, `server.js`)
- [x] 6.1 `extrairTopicosSkill` recebe `objetivos` e `eixo` da consulta
- [x] 6.2 `SCHEMA_TOPICOS` ganha `eixo` por tópico
- [x] 6.3 Instrução de separar conteúdo de didática, marcando em vez de descartar
- [x] 6.4 Exceção explícita: objetivos sobre ensino tornam didática o conteúdo
- [x] 6.5 Chamadas em `/api/curadoria/extrair` e na pesquisa complementar passam
  os objetivos
- [x] 6.6 Teste: o prompt nomeia os objetivos e o eixo recebido
- [x] 6.7 **Defeito encontrado na implementação**: a extração lia `achado.texto`,
  campo que o `/api/search` nunca gravou (o texto da pesquisa está em `resumo`).
  O prompt ia vazio e o modelo inventava os tópicos a partir do nome do curso e
  da própria persona — com URLs de exemplo. Ler o campo certo e nunca chamar o
  modelo com texto vazio
- [x] 6.8 Teste: achado sem texto não vira chamada ao modelo; achado com `resumo`
  chega ao prompt

## 7. Consolidação (`skills.js`)
- [x] 7.1 `frequencia` sobre consultas de eixo `conteudo`, com o total declarado
  no prompt
- [x] 7.2 As três regras de `sugerido`, em ordem
- [x] 7.3 `SCHEMA_CATALOGO` ganha `eixo`; `origem` passa a aceitar `objetivo`
- [x] 7.4 Tema de didática entra desmarcado, com justificativa — e nunca é
  removido do catálogo
- [x] 7.5 Teste: o prompt declara o total de consultas de conteúdo e as regras

## 8. Tela da curadoria (`public/app.js`, `public/index.html`)
- [x] 8.1 Selo de origem com três valores (`pesquisa`, `objetivo`, `complementar`)
- [x] 8.2 Alerta ao desmarcar tema de `origem: "objetivo"`
- [x] 8.3 Teste do rótulo por origem e do alerta

## 9. Estimativa e documentação
- [x] 9.1 A estimativa das Etapas 2 e 2.5 reflete a chamada de economia e as
  consultas extra dos objetivos — **resolvido por delegação**: virou a change
  `estimativa-das-etapas-2-e-2-5`, criada em 09/12/2026 por decisão do usuário.
  O diagnóstico que levou a isso fica registrado aqui:
  `GET /api/estimativa` só calcula `unidades` para `pesquisa-modulos`, `conteudo`
  e `revisao`. A Etapa 2 não tem perfil em `custo.PERFIS`, e os perfis
  `curadoria-extracao`/`curadoria-consolidacao` existem mas nenhuma rota os
  alimenta (cairiam no ramo `else`, que usa o número de aulas — unidade errada
  para "consulta"). Fazer a estimativa refletir as duas etapas é criar
  estimativa onde não há, o que nenhum spec desta change pede. Nada foi mexido;
  decisão do usuário
- [x] 9.2 `.env.example` documenta `CURADORIA_MAX_CONSULTAS_OBJETIVOS`
- [x] 9.3 `PROJECT.md` descreve a âncora dos objetivos, a parada por divergência,
  o eixo e o novo critério de `sugerido`
- [x] 9.4 `npm run docs` e `npm test` verdes; catálogo de prompts no commit

## 10. Verificação com curso real
- [ ] 10.1 Regerar o catálogo do curso medido em 08/12/2026 e comparar:
  quantos temas são do assunto do curso e quantos chegam pré-marcados (linha de
  base: 18 temas, 14 pré-marcados, 13 de outros assuntos)
- [ ] 10.2 Repetir com nome de curso deliberadamente vago, confirmando que o
  corpus continua no assunto dos objetivos
- [ ] 10.3 Verificar a hierarquia fora da curadoria: gerar ementa e plano de
  ensino e conferir que os módulos cobrem os objetivos, não a metodologia
- [ ] 10.4 Registrar os resultados no `design.md` da change antes de arquivar
