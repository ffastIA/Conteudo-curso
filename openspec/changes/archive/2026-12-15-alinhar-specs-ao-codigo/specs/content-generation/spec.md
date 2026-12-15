# Spec Delta

## MODIFIED Requirements

### Requirement: Diretrizes de nível governam a geração de todas as etapas
As skills de geração que recebem o parâmetro `nivel` (`metodologiaSkill`, `ementaSkill`, `planoEnsinoSkill`, `planLessonsSkill`, `planoAulaSkill`, `conteudoSkill`, `estiloVisualSkill`) SHALL injetar no prompt o bloco `## Diretrizes de Nível` correspondente ao nível declarado (`NIVEL_DIRETRIZES`), definindo profundidade, vocabulário, pré-requisitos assumíveis, tipo de exemplos/atividades e nível-alvo da Taxonomia de Bloom. O lookup SHALL ser tolerante a caixa e acentuação e SHALL omitir o bloco (sem erro) quando o nível estiver ausente ou fora do enum.

#### Scenario: Conteúdo de nível básico
- **WHEN** o conteúdo de uma aula é gerado para um curso com `nivel: "Básico"`
- **THEN** o prompt contém as diretrizes de nível básico (definir todos os termos técnicos, não assumir pré-requisitos, exemplos cotidianos, Bloom: lembrar/entender/aplicar, evitar aprofundar internals)

#### Scenario: Conteúdo de nível avançado
- **WHEN** o conteúdo da mesma aula é gerado com `nivel: "Avançado"`
- **THEN** o prompt contém as diretrizes de nível avançado (uso livre de vocabulário técnico, pré-requisitos assumidos, exemplos de cenários reais complexos, Bloom: analisar/avaliar/criar, evitar gastar tempo em fundamentos)

#### Scenario: Nível ausente ou não reconhecido (projeto legado)
- **WHEN** qualquer skill é chamada com `nivel` vazio, nulo ou fora do enum
- **THEN** o bloco de diretrizes é omitido e o prompt permanece como antes desta change, sem erro

## REMOVED Requirements

### Requirement: Pausa entre chamadas sequenciais na geração de conteúdo por aula

### Requirement: Timeout em chamadas não-streaming de conteúdo com busca web
