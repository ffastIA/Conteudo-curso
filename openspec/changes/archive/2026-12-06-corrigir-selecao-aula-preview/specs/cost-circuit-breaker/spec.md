# Spec Delta

## MODIFIED Requirements

### Requirement: Efeito do disparo e decisão do usuário
Ao disparar, o disjuntor SHALL interromper a etapa, registrar o motivo em `scr/uso.json`
e no log, marcar a unidade como incompleta com o texto parcial gravado somente em
`.partial` (nunca no arquivo oficial), emitir o evento SSE `disjuntor` com o motivo,
a unidade e as opções `aumentar-limite`, `trocar-perfil` e `pular`, e aguardar a
decisão do usuário por `POST /api/orcamento`. O reset pode ocorrer de duas formas:
(1) manualmente, pela decisão do usuário via `POST /api/orcamento`; (2) automaticamente,
quando uma geração de conteúdo conclui com sucesso (evento `done` enviado) — tanto a
geração de todas as aulas quanto um preview (`preview=1`) —, pois o objetivo da rodada
foi atingido e o estado do disjuntor anterior não deve bloquear rodadas futuras. O reset
automático SHALL ocorrer apenas no caminho de sucesso: quando a etapa termina em erro, o
estado SHALL permanecer pendente, porque `POST /api/orcamento` recusa decisões sem um
disparo aguardando. Pular uma unidade SHALL mantê-la marcada como incompleta e SHALL NOT
incluí-la como concluída em nenhum arquivo consolidado.

#### Scenario: Aula incompleta preservada como parcial
- **WHEN** o disjuntor dispara durante a geração da aula 5
- **THEN** o texto gerado até ali fica em `aula05_conteudo.partial.txt`, o arquivo oficial da aula 5 não é criado e o evento `disjuntor` é emitido

#### Scenario: Decisão de aumentar o limite
- **WHEN** o usuário escolhe `aumentar-limite` para o gatilho de custo
- **THEN** o novo limite vale, o estado do disjuntor é limpo e a etapa pode ser executada de novo para retomar

#### Scenario: Decisão de pular
- **WHEN** o usuário escolhe `pular` a aula 5
- **THEN** a aula 5 continua marcada como incompleta, a etapa segue para a aula 6 ao ser executada de novo, e a aula 5 não aparece como concluída

#### Scenario: Reset só manual durante geração em curso
- **WHEN** o disjuntor disparou e o usuário não decidiu e a geração ainda não concluiu
- **THEN** executar a etapa de novo interrompe de imediato com a mesma mensagem, sem nenhuma chamada à OpenAI

#### Scenario: Troca de perfil como decisão
- **WHEN** o usuário escolhe `trocar-perfil` para o Econômico
- **THEN** o perfil passa a valer, o estado do disjuntor é limpo e a retomada usa o novo perfil

#### Scenario: Geração concluída limpa o disjuntor automaticamente
- **WHEN** a geração de todas as aulas conclui (evento `done` enviado ao cliente)
- **THEN** o servidor zera `sess.uso.disjuntor` e persiste `uso.json` via `governanca.gravarUso`
- **AND** uma nova execução de `GET /api/conteudo` não é bloqueada pelo disjuntor anterior

#### Scenario: Preview concluído limpa o disjuntor automaticamente
- **WHEN** um preview conclui com sucesso e o servidor envia `done` com `preview: true`
- **THEN** o servidor zera `sess.uso.disjuntor` e persiste `uso.json` via `governanca.gravarUso`
- **AND** a geração completa seguinte não é bloqueada por um disparo anterior ao preview

#### Scenario: Preview que falha mantém o disparo pendente para decisão
- **WHEN** o disjuntor dispara durante um preview e a etapa termina com evento `error`
- **THEN** `sess.uso.disjuntor` permanece com `resolvido: false`
- **AND** `POST /api/orcamento` aceita a decisão do usuário (`aumentar-limite`, `trocar-perfil` ou `pular`)
