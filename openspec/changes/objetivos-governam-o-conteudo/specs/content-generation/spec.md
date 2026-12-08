# Spec Delta

## MODIFIED Requirements

### Requirement: Nível do curso como fator de peso alto
As skills geradoras SHALL declarar no `system` que o nível configurado do curso
é fator de PESO ALTO na definição de profundidade, vocabulário e complexidade do
que produzem. A declaração SHALL nomear a dimensão em que a Metodologia
Pedagógica prevalece sobre o nível — a forma do ensino: sequência, atividades,
recursos, avaliação e formato da aula — e SHALL NOT declarar a metodologia como
autoridade sobre a escolha do assunto, que vem dos objetivos do curso e dos
temas aprovados na curadoria.

#### Scenario: Nível com peso alto declarado no system prompt
- **WHEN** `ementaSkill`, `planoEnsinoSkill`, `planoAulaSkill` ou `conteudoSkill` é chamada com nível reconhecido
- **THEN** o prompt `system` da skill declara explicitamente que o nível configurado é um fator de PESO ALTO na definição de profundidade, vocabulário e complexidade do conteúdo
- **THEN** a declaração limita a precedência da Metodologia Pedagógica à forma do ensino, sem estendê-la à seleção do assunto

#### Scenario: Mesmo curso, níveis diferentes, saídas diferentes
- **WHEN** o mesmo curso é gerado uma vez como `Básico` e outra como `Avançado`
- **THEN** ementa, plano de ensino, plano de aula e conteúdo apresentam diferenças observáveis de profundidade, vocabulário e complexidade de atividades

### Requirement: Plano de ensino ancorado nos objetivos e nos temas aprovados
O prompt do plano de ensino SHALL manter a exigência de coerência com a ementa e
SHALL declarar que a ementa é a expressão formal dos objetivos do curso — não uma
autoridade paralela. Um tema aprovado na curadoria SHALL entrar no plano mesmo
que a ementa não o nomeie, e a ementa SHALL continuar valendo contra ampliação de
escopo que não venha dos objetivos nem dos temas aprovados.

#### Scenario: Tema aprovado ausente da ementa
- **WHEN** um tema com `selecionado: true` não aparece na ementa gerada na Etapa 1
- **THEN** o plano de ensino inclui esse tema em ao menos um módulo
- **THEN** a instrução de coerência com a ementa não é usada para excluí-lo

#### Scenario: Escopo que não vem dos objetivos nem da curadoria
- **WHEN** o modelo tende a introduzir um assunto ausente dos objetivos, dos temas aprovados e da ementa
- **THEN** o prompt o impede, como antes desta mudança
