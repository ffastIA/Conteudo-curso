# Spec Delta

## MODIFIED Requirements

### Requirement: Geração em duas passadas
O sistema SHALL gerar cada aula em duas passadas: primeiro um roteiro em JSON com as seções planejadas (um bloco por objetivo, mais síntese e referências) e meta de palavras por seção; depois a redação de cada seção em chamada própria em streaming, recebendo o dossiê de fontes, o resumo das seções já escritas e o mapa das demais aulas. A meta de palavras de cada seção SHALL ser declarada ao modelo como **limite superior**, e o teto de saída da chamada SHALL ser derivado dessa meta — nunca um valor fixo escolhido independentemente dela.

#### Scenario: Aula gerada por seções
- **WHEN** a Etapa 5 gera uma aula
- **THEN** ocorre uma chamada de roteiro e uma chamada por seção planejada, e o texto final contém todas as seções

#### Scenario: Roteiro inválido
- **WHEN** o JSON do roteiro não é válido após 1 retentativa
- **THEN** a aula é gerada em passada única e submetida à verificação de completude

#### Scenario: Meta declarada como limite, não como alvo aproximado
- **WHEN** o prompt de uma seção é montado
- **THEN** a meta aparece como limite superior ("no máximo N palavras"), não como aproximação

#### Scenario: Teto da chamada deriva da meta da seção
- **WHEN** duas seções da mesma aula têm metas diferentes
- **THEN** cada chamada recebe um teto de saída proporcional à sua própria meta
