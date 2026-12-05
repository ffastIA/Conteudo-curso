# curadoria-extracao Specification

## Purpose

Extrair tópicos educacionais de cada resultado de pesquisa web individualmente (Etapa 2.5),
consolidá-los em catálogo unificado e permitir busca complementar de temas adicionais.

## Requirements

### Requirement: Extração de tópicos por consulta de busca
O sistema SHALL extrair tópicos educacionais de cada resultado de pesquisa web individualmente,
usando `gpt-4o-mini` com structured output, e persistir o resultado em `scr/topicos_por_pesquisa.json`.

#### Scenario: Extração bem-sucedida
- **WHEN** o usuário aciona `/api/curadoria/extrair` após concluir a Etapa 2
- **THEN** o sistema envia SSE `progress` para cada consulta sendo processada ("Extraindo tópicos da consulta 2 de 5…")
- **THEN** cada consulta é processada em paralelo com limite de `CONTEUDO_PARALELISMO`
- **THEN** `scr/topicos_por_pesquisa.json` é gravado com array `[{ pesquisa_id, topicos: [{ nome, descricao, evidencia, url_fonte }] }]`
- **THEN** o SSE envia `done` com contagem de tópicos extraídos

#### Scenario: Pesquisa ausente bloqueia extração
- **WHEN** o usuário aciona `/api/curadoria/extrair` sem pesquisa web concluída (sem `scr/pesquisa.txt`)
- **THEN** o sistema responde `400 { error: 'Pesquisa web não encontrada. Execute a Etapa 2 primeiro.' }`

#### Scenario: Falha parcial não cancela a extração
- **WHEN** uma das N consultas falha ao ser extraída (timeout ou erro do modelo)
- **THEN** as demais consultas continuam sendo processadas
- **THEN** a consulta com falha é omitida do resultado com log de aviso
- **THEN** o SSE envia `done` com indicação do número de consultas com falha

### Requirement: Consolidação em catálogo de temas
O sistema SHALL consolidar os tópicos de múltiplas consultas em um catálogo unificado usando
`gpt-4o`, removendo duplicatas e sinônimos, e persistir em `scr/catalogo_temas.json`.

#### Scenario: Consolidação bem-sucedida
- **WHEN** o usuário aciona `/api/curadoria/consolidar` após extração concluída
- **THEN** o sistema lê `scr/topicos_por_pesquisa.json`
- **THEN** chama `consolidarCatalogoSkill` com todos os tópicos e metadados do curso
- **THEN** `scr/catalogo_temas.json` é gravado com array de temas no formato `SCHEMA_CATALOGO`
- **THEN** cada tema contém: `id`, `tema`, `sinonimos`, `fontes`, `frequencia`, `nivel`, `sugerido`, `justificativa`, `origem`, `selecionado`
- **THEN** `selecionado` é inicializado como `true` para temas com `sugerido: true`
- **THEN** o SSE envia `done` com total de temas consolidados

#### Scenario: Topicos ausentes bloqueiam consolidação
- **WHEN** o usuário aciona `/api/curadoria/consolidar` sem `scr/topicos_por_pesquisa.json`
- **THEN** o sistema responde `400 { error: 'Execute a extração de tópicos primeiro.' }`

#### Scenario: Tema de alta frequência identificado
- **WHEN** um tema aparece em 50% ou mais das consultas de pesquisa
- **THEN** `frequencia` reflete a proporção real (ex: 0.75 para 3 de 4 consultas)
- **THEN** `sugerido: true` para temas com `frequencia >= 0.5`

### Requirement: Atualização incremental do catálogo (pesquisa complementar)
O sistema SHALL buscar informações sobre um tema específico não coberto pela pesquisa inicial,
extrair tópicos e mesclar no catálogo existente sem duplicatas.

#### Scenario: Pesquisa complementar adiciona tema novo
- **WHEN** o usuário aciona `/api/curadoria/pesquisa-complementar?tema=Promises+e+async%2Fawait`
- **THEN** o sistema verifica que nenhum tema com nome similar existe no catálogo (normalização de texto)
- **THEN** realiza nova busca web para o tema no contexto do curso
- **THEN** extrai tópicos e mescla no `catalogo_temas.json` com `origem: 'complementar'`
- **THEN** o SSE envia `done` com o novo tema adicionado

#### Scenario: Pesquisa complementar detecta duplicata
- **WHEN** o usuário solicita pesquisa complementar para tema já presente no catálogo (nome normalizado coincide)
- **THEN** o sistema responde `409 { error: 'Tema já existe no catálogo', tema_existente: { id, tema } }`
- **THEN** nenhuma pesquisa web é realizada
