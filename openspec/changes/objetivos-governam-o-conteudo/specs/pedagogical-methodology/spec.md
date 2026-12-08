# Spec Delta

## ADDED Requirements

### Requirement: Separação de autoridade entre objetivos e metodologia
O contexto pedagógico injetado nos prompts SHALL declarar explicitamente a
divisão de autoridade: a **Metodologia Pedagógica**, com o nível e a modalidade,
governa **como** se ensina — sequência didática, tipo de atividade, exemplo e
recurso, forma de avaliação e formato da aula; os **objetivos do curso** e os
**temas aprovados na curadoria** governam **o que** se ensina. A declaração
SHALL ser emitida por `pedagCtxBlock`, de modo que valha em toda skill que
receba contexto pedagógico, e SHALL acompanhar o bloco da metodologia na
mensagem do usuário, não no `system`.

#### Scenario: Declaração presente junto ao bloco de metodologia
- **WHEN** qualquer skill de geração é chamada com `metodologia` preenchida
- **THEN** o prompt contém o bloco `## Metodologia Pedagógica Adotada` e, junto a
  ele, a declaração de que a metodologia governa a forma e de que o conteúdo vem
  dos objetivos e dos temas aprovados

#### Scenario: Sem metodologia definida
- **WHEN** `metodologia` e contexto BNCC estão ambos vazios
- **THEN** nenhum bloco e nenhuma declaração são emitidos, como antes desta mudança

#### Scenario: A metodologia continua governando a forma
- **WHEN** a metodologia define sala de aula invertida e o conteúdo de uma aula é gerado
- **THEN** a sequência didática, as atividades e o formato da aula seguem a metodologia
- **THEN** a seleção dos assuntos da aula continua vinda dos objetivos e dos temas aprovados

#### Scenario: Conflito entre metodologia e objetivos sobre o assunto
- **WHEN** a metodologia sugere tratar de um assunto que os objetivos do curso não declaram
- **THEN** os objetivos prevalecem na escolha do assunto
- **THEN** a metodologia segue prevalecendo sobre as diretrizes genéricas de modalidade

## MODIFIED Requirements

### Requirement: Contexto pedagógico injetado em todas as skills de geração
O sistema SHALL passar `session.metodologia` como parâmetro `metodologia` para todas as skills existentes que geram conteúdo: `ementaSkill`, `planoEnsinoSkill`, `planoAulaSkill`, `conteudoSkill`, `expansaoConteudoSkill`. O bloco de contexto pedagógico SHALL incluir também a modalidade do curso (`sess.config.modalidade`) e as diretrizes de modalidade correspondentes (mapa `MODALIDADE_DIRETRIZES`), com a regra de precedência: em caso de conflito, a Metodologia Pedagógica definida prevalece sobre as diretrizes genéricas de modalidade. O bloco SHALL carregar a declaração de autoridade definida na requirement "Separação de autoridade entre objetivos e metodologia".

#### Scenario: Skill recebe contexto de metodologia
- **WHEN** qualquer skill de geração é chamada e `session.metodologia` está preenchida
- **THEN** o prompt inclui bloco `## Metodologia Pedagógica` com a metodologia e instruções para o modelo observar e justificar as boas práticas didáticas correspondentes ao longo do conteúdo gerado
- **THEN** o prompt inclui a declaração de que esse contexto governa a forma, não a escolha do assunto

#### Scenario: Skill chamada sem metodologia definida
- **WHEN** `session.metodologia` está vazia ou nula
- **THEN** a skill se comporta exatamente como antes desta change, sem alteração de prompt

#### Scenario: Bloco de modalidade presente no contexto pedagógico
- **WHEN** qualquer skill de geração é chamada e `sess.config.modalidade` está preenchida com valor reconhecido (`presencial`, `EaD` ou `híbrido`)
- **THEN** o prompt inclui bloco `## Modalidade do Curso` com a modalidade, as diretrizes correspondentes de `MODALIDADE_DIRETRIZES` e a regra de precedência da metodologia
