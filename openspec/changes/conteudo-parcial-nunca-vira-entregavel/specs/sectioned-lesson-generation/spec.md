# Spec Delta

## MODIFIED Requirements

### Requirement: Aula incompleta nunca é aceita
Se após as continuações a aula continuar incompleta, o sistema SHALL marcá-la `incompleta` em `projeto.json`, gravar o texto parcial em `aulaNN_conteudo.partial.txt` (nunca no `.txt` oficial) e SHALL bloquear o avanço da Etapa 5 até a aula ser regenerada. O bloqueio SHALL cobrir também as rotas que produzem o entregável final, não apenas as etapas intermediárias.

#### Scenario: Continuação esgotada
- **WHEN** a segunda continuação ainda termina com `length`
- **THEN** o `.partial.txt` é gravado, o `.txt` oficial não é criado ou alterado e o avanço é bloqueado

#### Scenario: Entregável final bloqueado por aula incompleta
- **WHEN** `POST /api/finalizar-conteudo` é chamado com alguma aula marcada `incompleta`
- **THEN** a rota é recusada pelo mesmo gate das etapas intermediárias, e `conteudo_final.txt`/`conteudo_final.docx` não são escritos

#### Scenario: Export da Etapa 5 bloqueado por aula incompleta
- **WHEN** o export da Etapa 5 é solicitado com alguma aula marcada `incompleta`
- **THEN** a rota é recusada pelo gate, e nenhum `.docx` com conteúdo parcial é entregue ao usuário

#### Scenario: Rotas de diagnóstico e retomada continuam abertas
- **WHEN** há aula `incompleta` e o usuário consulta o estado das aulas ou recarrega o projeto
- **THEN** essas rotas respondem normalmente, porque são o que permite diagnosticar e retomar
