# curadoria-temas Specification

## Purpose
Etapa intermediária entre a pesquisa web (Etapa 2) e o plano de ensino (Etapa 3): o sistema extrai tópicos de cada resultado de busca, consolida-os num catálogo único classificado por nível, e pausa o fluxo para que o usuário escolha por checkbox quais temas entram no curso — antes que qualquer plano seja gerado. Nenhum tema da pesquisa some sem visibilidade; o humano decide o escopo, o LLM propõe e classifica.

## Requirements

### Requirement: Extração de tópicos por pesquisa
O sistema SHALL executar `GET /api/curadoria/extrair-topicos` (SSE) que processa cada resultado de busca (c1…cN) com uma chamada ao LLM (gpt-4o-mini) e devolve uma lista estruturada de tópicos com evidência textual e URL da fonte, gravando o resultado em `scr/topicos_por_pesquisa.json`.

#### Scenario: Extração bem-sucedida
- **WHEN** a pesquisa web está completa e o endpoint é chamado
- **THEN** cada resultado de busca gera uma entrada em `topicos_por_pesquisa.json` com `pesquisa_id`, lista de `topicos` (nome, descrição, evidência, url_fonte)
- **THEN** o evento `done` é enviado ao final

#### Scenario: Granularidade correta
- **WHEN** o LLM extrai tópicos
- **THEN** cada tópico cobre um assunto que cabe em 1 a 3 aulas (ex.: "métodos de array"; não "JavaScript" genérico)
- **THEN** todos os tópicos técnicos citados são listados, mesmo que pareçam fora do nível do curso

#### Scenario: Execução paralela por pesquisa
- **WHEN** há múltiplos resultados de busca (c1…cN)
- **THEN** as chamadas LLM por pesquisa podem ser executadas em paralelo

### Requirement: Consolidação e classificação do catálogo
O sistema SHALL executar `GET /api/curadoria/consolidar` (SSE) que recebe todas as listas da extração, funde sinônimos num catálogo único e classifica cada tema como básico, intermediário ou avançado, gravando `scr/catalogo_temas.json`. Todo tópico extraído deve aparecer em exatamente um tema consolidado; tópico sem tema = erro, nova tentativa.

#### Scenario: Fusão de sinônimos
- **WHEN** múltiplas pesquisas citam o mesmo conceito com nomes diferentes (ex.: "fetch()", "requisições HTTP", "GET/POST")
- **THEN** eles são consolidados num único tema com campo `sinonimos` preservando as variações

#### Scenario: Frequência como sinal de relevância
- **WHEN** um tema aparece em múltiplas pesquisas
- **THEN** o campo `frequencia` conta em quantas pesquisas distintas o tema foi citado

#### Scenario: Classificação de nível com critérios fixos
- **WHEN** o LLM classifica o nível de um tema
- **THEN** aplica critérios fixos: básico = sintaxe sem dependências; intermediário = exige 2+ tópicos básicos; avançado = arquitetura, performance, ferramentas de build
- **THEN** o campo `sugerido` indica inclusão recomendada (true/false) com `justificativa` curta

#### Scenario: Validação de cobertura total
- **WHEN** a consolidação é concluída
- **THEN** todo tópico de `topicos_por_pesquisa.json` está em exatamente um tema de `catalogo_temas.json` (campo `origens`)
- **THEN** tópico órfão dispara nova tentativa com o erro no prompt

#### Scenario: Schema do catálogo
- **WHEN** o catálogo é gravado
- **THEN** cada entrada tem: `id`, `tema`, `sinonimos`, `fontes`, `frequencia`, `nivel`, `sugerido`, `justificativa`, `origem` ("pesquisa" | "usuario"), `selecionado` (null inicial)

### Requirement: Tela de curadoria de temas
O sistema SHALL apresentar a UI de curadoria (step25) após a consolidação, pausando o fluxo antes do plano de ensino. A tela exibe o catálogo com checkboxes por tema, e o plano de ensino só é gerado após o usuário clicar em "Confirmar temas".

#### Scenario: Estado inicial dos checkboxes
- **WHEN** a tela de curadoria é aberta
- **THEN** cada checkbox é pré-marcado conforme o campo `sugerido` do catálogo
- **THEN** o usuário pode inverter qualquer checkbox individualmente

#### Scenario: Alerta de descarte de tema relevante
- **WHEN** o usuário desmarca um tema com `frequencia` ≥ 50% do total de pesquisas
- **THEN** o sistema exibe um alerta pedindo motivo opcional

#### Scenario: Indicador de carga estimada
- **WHEN** o usuário altera seleções
- **THEN** a tela mostra a soma estimada de horas dos temas marcados vs. a carga total do curso

#### Scenario: Confirmação grava decisão
- **WHEN** o usuário clica em "Confirmar temas"
- **THEN** `catalogo_temas.json` é atualizado com `selecionado`, `nivel` final e `motivo_exclusao`
- **THEN** a decisão é registrada em `curadoria_log.json` (timestamp e mudanças em relação à sugestão original)

### Requirement: Plano de ensino condicionado ao catálogo aprovado
`/api/plano-ensino` SHALL exigir que `catalogo_temas.json` exista e tenha ao menos um tema com `selecionado: true` antes de gerar o plano. O prompt do plano recebe a lista de temas aprovados (ids, nível, evidências) em vez do texto corrido da pesquisa.

#### Scenario: Catálogo ausente bloqueia o plano
- **WHEN** `/api/plano-ensino` é chamado sem `catalogo_temas.json` existente ou sem temas selecionados
- **THEN** a resposta é um erro SSE orientando a concluir a curadoria de temas primeiro

#### Scenario: Plano cobre todos os temas aprovados
- **WHEN** o plano de ensino é gerado a partir do catálogo
- **THEN** cada módulo lista os `ids` dos temas que cobre
- **THEN** todo tema com `selecionado: true` aparece em ao menos um módulo
- **THEN** tema aprovado sem módulo dispara nova tentativa com o erro no prompt

#### Scenario: Rastreabilidade tema → módulo → aula
- **WHEN** o plano e o conteúdo são gerados
- **THEN** o `id` do tema é repassado ao plano de aula e ao conteúdo
- **THEN** o relatório de qualidade inclui a tabela tema → módulo → aulas

### Requirement: Pesquisa complementar por tema faltante
O sistema SHALL suportar pesquisa complementar sob demanda: o usuário digita um ou mais temas ausentes, o sistema verifica duplicatas no catálogo, executa uma busca focada (nova pesquisa c5, c6…) e insere os novos temas na tela de curadoria com `origem: "usuario"`, mantendo as seleções existentes.

#### Scenario: Deduplicação antes da pesquisa
- **WHEN** o usuário digita um tema para adicionar
- **THEN** o sistema compara o termo com nomes e sinônimos do catálogo (normalização + chamada curta ao mini)
- **THEN** se o tema já existe, destaca a linha existente em vez de criar duplicata

#### Scenario: Nova pesquisa focada
- **WHEN** o tema não existe no catálogo
- **THEN** uma busca web é executada com consulta focada ("como ensinar \<tema> em curso \<nível> de \<carga>h para \<público>")
- **THEN** o resultado é salvo como nova entrada em `pesquisa.json` (c5, c6…)
- **THEN** a Etapa 1 roda só na nova pesquisa e funde os tópicos ao catálogo existente

#### Scenario: Tema sem fonte
- **WHEN** a pesquisa complementar não encontra resultados para o tema pedido
- **THEN** o tema é adicionado mesmo assim com selo "sem fonte" e nível informado manualmente

#### Scenario: Seleções preservadas
- **WHEN** novos temas são inseridos via pesquisa complementar
- **THEN** as seleções já feitas pelo usuário nos temas existentes são mantidas intactas
