# generation-completion-report Specification

## Purpose

Exibir ao usuário um resumo consolidado ao final da geração de conteúdo, mostrando
quantas aulas foram completas, curtas e incompletas, para facilitar a identificação
de problemas sem precisar inspecionar cada badge individualmente.

## Requirements

### Requirement: Relatório resumido ao concluir geração
Ao receber o evento `done` da geração de conteúdo (`GET /api/conteudo`), a UI SHALL
exibir no painel de log da Etapa 5 um resumo consolidado contendo: total de aulas
geradas, contagem de aulas completas, curtas e incompletas. O resumo SHALL ser
emitido via `addLog` apenas quando o `done` não for de um preview (`msg.preview` falso).

#### Scenario: Geração com todas as aulas completas
- **WHEN** o evento `done` chega com `estadoAulas` em que todas as aulas têm `estado: 'completa'`
- **THEN** o log exibe "Geração concluída: N aula(s). • N completa(s)"

#### Scenario: Geração com aulas curtas e incompletas
- **WHEN** o evento `done` chega com mix de completas, curtas e incompletas
- **THEN** o log exibe os três contadores separados (omite linha de zero)

#### Scenario: Preview não exibe relatório
- **WHEN** o evento `done` chega com `preview: true`
- **THEN** nenhum relatório resumido é exibido no log
