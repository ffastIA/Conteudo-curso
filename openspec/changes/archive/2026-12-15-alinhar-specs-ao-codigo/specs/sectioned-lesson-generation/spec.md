# Spec Delta

## MODIFIED Requirements

### Requirement: Geração em duas passadas
O sistema SHALL gerar cada aula em duas passadas: primeiro um roteiro em JSON com as seções planejadas (um bloco por objetivo, mais síntese e referências) e meta de palavras por seção; depois a redação de cada seção em chamada própria em streaming, recebendo o dossiê de fontes, o resumo das seções já escritas e o mapa das demais aulas. A meta de palavras de cada seção SHALL ser declarada ao modelo como **faixa**, com piso e teto, e o teto de saída da chamada SHALL ser derivado do teto dessa faixa — nunca um valor fixo escolhido independentemente dela.

O piso da faixa SHALL ser derivado do mesmo fator que a verificação de completude usa para reprovar uma seção curta. Pedir só o teto e cobrar o piso é contradição: em 10/12/2026 o prompt mandava escrever "no máximo 4.500 palavras" e a verificação reprovava abaixo de 3.600, e as 20 aulas do curso terminaram marcadas curtas com o modelo tendo obedecido ao que lhe foi pedido.

O teto SHALL continuar sendo o único valor a dimensionar o orçamento de saída: derivar o orçamento do piso devolveria o problema que a derivação pela meta resolveu.

#### Scenario: Aula gerada por seções
- **WHEN** a Etapa 5 gera uma aula
- **THEN** ocorre uma chamada de roteiro e uma chamada por seção planejada, e o texto final contém todas as seções

#### Scenario: Roteiro inválido
- **WHEN** o JSON do roteiro não é válido após 1 retentativa
- **THEN** a aula é gerada em passada única e submetida à verificação de completude

#### Scenario: Teto da chamada deriva da meta da seção
- **WHEN** duas seções da mesma aula têm metas diferentes
- **THEN** cada chamada recebe um teto de saída proporcional ao teto da sua própria faixa

#### Scenario: Meta declarada como faixa, não só como limite
- **WHEN** o prompt de uma seção é montado
- **THEN** a meta aparece como faixa, com piso e teto explícitos
- **AND** o piso é apresentado como obrigatório, não como sugestão

#### Scenario: O piso pedido é o mesmo que a verificação cobra
- **WHEN** o prompt de uma seção declara o piso da faixa
- **THEN** esse piso é igual ao mínimo que a verificação de completude exige para não marcar a seção como curta
