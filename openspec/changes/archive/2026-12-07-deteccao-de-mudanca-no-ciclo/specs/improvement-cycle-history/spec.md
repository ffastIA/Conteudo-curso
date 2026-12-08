# Spec Delta

## MODIFIED Requirements

### Requirement: Métricas de mudança por ciclo
O sistema SHALL calcular a similaridade Jaccard entre o conteúdo antigo e novo de cada aula após a aplicação de melhorias, **sobre o texto completo da aula e não sobre uma amostra inicial dele**, e registrar essas métricas em `scr/ciclo_{NNN}/meta.json`. Quando a similaridade de uma aula superar 90%, o sistema SHALL emitir um evento SSE de aviso informativo.

#### Scenario: Registro de métricas ao final de cada aula
- **WHEN** o novo conteúdo de uma aula é gerado
- **THEN** o sistema calcula a similaridade entre o texto antigo e o novo considerando os textos inteiros
- **THEN** registra `{ aulaIndex, titulo, similaridade }` na lista de métricas do ciclo

#### Scenario: Aviso de conteúdo pouco alterado
- **WHEN** a similaridade Jaccard entre o conteúdo antigo e novo de uma aula é > 0.90 (90%)
- **THEN** o sistema emite evento SSE `{ type: 'progress', message: 'Aula N: conteúdo pouco alterado (XX% similar ao original) — verifique se as observações foram aplicadas' }`
- **THEN** o processamento continua normalmente (o aviso é informativo, não blocante)

#### Scenario: Gravação de meta.json ao final do ciclo
- **WHEN** todas as aulas do ciclo são processadas
- **THEN** o sistema grava `scr/ciclo_{NNN}/meta.json` com:
  `{ ciclo, dataHora: ISO8601, totalAulas, totalComObservacoes, similaridadeMedia, similaridadePorAula: [{ aulaIndex, titulo, similaridade }] }`

#### Scenario: Aula reescrita com abertura intacta não é tida como inalterada
- **WHEN** uma aula longa tem a introdução preservada e o corpo inteiro reescrito
- **THEN** a similaridade registrada reflete a mudança do documento como um todo, e a aula não é reportada como pouco alterada

#### Scenario: Truncagem permanece onde é adequada
- **WHEN** a comparação tem por objetivo detectar aulas duplicadas entre si
- **THEN** a amostra inicial continua sendo usada, por ser suficiente e mais barata para esse fim

---

### Requirement: Auditoria Jaccard embutida no relatório de ciclo
Quando uma ou mais aulas apresentam similaridade Jaccard > 90% em relação ao ciclo anterior — medida sobre o texto completo —, o relatório timestampado SHALL incluir uma seção `## Auditoria do Ciclo` ao final do documento. Quando **todas** as aulas do ciclo estão acima do limiar, a seção SHALL iniciar com a declaração "Nenhuma nova implementação detectada neste ciclo". A auditoria SHALL ser exclusiva do arquivo timestampado — `conteudo.docx` e `sess.conteudo` não são alterados.

#### Scenario: Todas as aulas sem alteração significativa
- **WHEN** todas as aulas do ciclo têm similaridade Jaccard > 90%
- **THEN** o relatório timestampado inclui `## Auditoria do Ciclo` com "Nenhuma nova implementação detectada neste ciclo"
- **THEN** cada aula afetada é listada com sua porcentagem de similaridade
- **THEN** `conteudo.docx` não contém a seção de auditoria

#### Scenario: Parte das aulas sem alteração significativa
- **WHEN** apenas algumas aulas têm similaridade > 90% (não todas)
- **THEN** o relatório timestampado inclui `## Auditoria do Ciclo` listando somente as aulas afetadas
- **THEN** a mensagem não diz "nenhuma implementação" — apenas lista as aulas com pouca alteração

#### Scenario: Todas as aulas com alterações significativas
- **WHEN** nenhuma aula tem similaridade > 90%
- **THEN** o relatório timestampado não inclui a seção `## Auditoria do Ciclo`
- **THEN** o documento contém apenas o conteúdo das aulas com suas seções "Melhorias Aplicadas"

#### Scenario: Declaração de "nenhuma implementação" não se apoia em amostra
- **WHEN** o relatório vai declarar que nenhuma nova implementação foi detectada
- **THEN** essa afirmação se apoia na comparação dos textos completos das aulas, não da abertura delas
