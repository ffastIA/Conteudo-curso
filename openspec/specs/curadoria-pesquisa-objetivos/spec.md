# curadoria-pesquisa-objetivos Specification

## Purpose

Enriquece a Etapa 2.5 com uma pesquisa web dedicada aos objetivos do curso durante o extrair,
garantindo que temas derivados dos objetivos pedagogicos cheguem ao catálogo com fontes rastreadas.

## Requirements

### Requirement: Pesquisa web dos objetivos no extrair

Quando `sess.config.objetivos` estiver preenchido, o endpoint `GET /api/curadoria/extrair` SHALL executar uma pesquisa web dedicada para os tópicos dos objetivos antes de gravar `topicos_por_pesquisa.json`.

#### Scenario: Objetivos preenchidos — pesquisa extra é executada

- **WHEN** `GET /api/curadoria/extrair` é chamado e `sess.config.objetivos` não está vazio
- **THEN** uma consulta web com `id: 'c_obj'` é feita via `pesquisaWebSkill`, os tópicos são extraídos via `extrairTopicosSkill` e adicionados a `topicosPorPesquisa` antes da gravação do arquivo

#### Scenario: Resultado chega ao catálogo com fontes

- **WHEN** `/api/curadoria/consolidar` é executado após extrair com objetivos
- **THEN** temas provenientes dos objetivos têm `fontes` contendo `"c_obj"` (não `fontes: []`)

#### Scenario: Objetivos vazios — sem pesquisa extra

- **WHEN** `GET /api/curadoria/extrair` é chamado e `sess.config.objetivos` está vazio ou ausente
- **THEN** nenhuma pesquisa extra é feita; comportamento idêntico ao anterior

#### Scenario: Falha na pesquisa extra — fluxo continua

- **WHEN** a pesquisa web extra falha (timeout, erro de API)
- **THEN** o erro é registrado em log (`logger.warn`) e o extrair conclui normalmente com os tópicos da pesquisa principal

#### Scenario: Eventos SSE de progresso para a etapa extra

- **WHEN** a pesquisa extra está em andamento
- **THEN** eventos `progress` são emitidos: "Pesquisando temas dos objetivos na web..." e "Extraindo tópicos dos objetivos..."
