# model-configuration Specification

## Purpose
TBD - created by archiving change docx-markdown-completo. Update Purpose after archive.
## Requirements
### Requirement: Modelos configuráveis por ambiente
O sistema SHALL ler `OPENAI_RESEARCH_MODEL`, `OPENAI_CONTENT_MODEL` e `OPENAI_ECONOMY_MODEL` do ambiente, mantendo os modelos atuais como padrão, e SHALL usar essas constantes em todas as skills. O sistema SHALL também permitir configurar por ambiente o teto de saída do modelo, o fator de conversão palavra→token, a margem de segurança, o teto e o piso de palavras por aula, as palavras por minuto de aula, os multiplicadores de meta por nível do curso e o fator de expansão usado para decidir sobre a reescrita integral — mantendo os valores atuais como padrão. O teto de palavras efetivamente aplicado SHALL ser o menor entre o valor configurado e o que cabe no orçamento de saída.

O sistema SHALL tratar a divisão do curso em aulas como um papel de modelo
próprio, `divisao`, configurável por `OPENAI_DIVISAO_MODEL` e com padrão no
modelo de pesquisa. A chamada `plano-aula.dividir` SHALL resolver para esse
papel, e não para o papel de resumos. O papel SHALL exigir a capacidade de saída
estruturada e SHALL aparecer entre os papéis cujo modelo o usuário escolhe na
tela de orçamento, para que o custo continue sob controle de quem paga.

#### Scenario: Sem variáveis
- **WHEN** nenhuma variável de modelo está definida
- **THEN** as skills usam os modelos padrão atuais

#### Scenario: Modelo de conteúdo alterado
- **WHEN** `OPENAI_CONTENT_MODEL=outro-modelo` está definido
- **THEN** `conteudoSkill` usa `outro-modelo`

#### Scenario: Valores padrão preservados
- **WHEN** nenhuma das variáveis de tamanho, calibração ou orçamento está definida
- **THEN** o comportamento é idêntico ao anterior a esta mudança

#### Scenario: Configuração acima do que cabe é limitada com aviso
- **WHEN** o teto de palavras por aula é configurado acima do que o orçamento de saída comporta
- **THEN** o valor aplicado é o que cabe, e o sistema registra aviso nomeando o valor pedido e o aplicado

#### Scenario: Nenhuma configuração produz pedido que não cabe
- **WHEN** qualquer combinação de valores é definida no ambiente
- **THEN** o teto efetivo continua dentro do orçamento de saída, por construção e não por verificação posterior

#### Scenario: Calibração por nível é parcial sem zerar os demais
- **WHEN** apenas o multiplicador de um nível é definido no ambiente
- **THEN** esse nível usa o valor configurado e os demais mantêm os padrões, porque o objeto recebido é mesclado sobre eles

#### Scenario: Nenhum número de calibração de tamanho permanece inacessível
- **WHEN** alguém precisa ajustar densidade por nível, piso de palavras por aula ou a expectativa de crescimento numa reescrita
- **THEN** consegue fazê-lo por ambiente, sem editar código

#### Scenario: Divisão em aulas sem variável própria
- **WHEN** `OPENAI_DIVISAO_MODEL` não está definida
- **THEN** a divisão do curso em aulas usa o modelo de pesquisa

#### Scenario: Modelo da divisão alterado por ambiente
- **WHEN** `OPENAI_DIVISAO_MODEL=outro-modelo` está definido
- **THEN** a chamada `plano-aula.dividir` usa `outro-modelo`

#### Scenario: O modelo de resumos não governa mais a divisão
- **WHEN** `OPENAI_SUMMARY_MODEL` está definida e `OPENAI_DIVISAO_MODEL` não está
- **THEN** a divisão continua no modelo do seu próprio papel, sem herdar o de resumos

### Requirement: Contexto pedagógico em formato único
Todas as skills SHALL incluir o contexto BNCC e a metodologia exclusivamente via `pedagCtxBlock`, sem formatos paralelos.

#### Scenario: Ementa com BNCC
- **WHEN** a skill de ementa recebe contexto BNCC
- **THEN** o bloco no prompt é o gerado por `pedagCtxBlock`

