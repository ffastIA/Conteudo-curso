# Spec Delta

## ADDED Requirements

### Requirement: A suíte exercita o modo de geração de produção
A suíte SHALL executar os testes da Etapa 5 no modo de geração padrão de produção (`secoes`), e SHALL exigir que todo teste que dependa do modo legado (`unico`) o declare explicitamente no próprio arquivo, com a razão registrada em comentário.

#### Scenario: Padrão da suíte é o padrão de produção
- **WHEN** um teste de integração da Etapa 5 roda sem declarar `CONTEUDO_MODO`
- **THEN** a geração ocorre por seções, exercitando roteiro, metas de palavras, verificação de completude e estados por aula

#### Scenario: Modo legado é declarado, não herdado
- **WHEN** um teste depende de uma resposta única do mock por aula
- **THEN** ele define `CONTEUDO_MODO=unico` no próprio arquivo, com comentário explicando a dependência

#### Scenario: Nenhuma imposição global de modo
- **WHEN** `tests/setup-env.js` é lido
- **THEN** não há atribuição de `CONTEUDO_MODO`, e o modo de cada teste é o padrão ou o que ele declarar

#### Scenario: Bug revelado no caminho de produção é achado, não conserto
- **WHEN** a conversão de um teste para o modo `secoes` revela falha no código de produção
- **THEN** a falha é reportada como achado e corrigida em change própria, sem misturar correção de produção com mudança de suíte
