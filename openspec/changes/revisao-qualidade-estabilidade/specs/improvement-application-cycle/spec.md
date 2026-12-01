## MODIFIED Requirements

### Requirement: Gate de aceite por score no ciclo de melhorias
Após `mergeSecoesConteudo` produzir o candidato revisado de uma aula (patch já mesclado) e antes de persisti-lo, o sistema SHALL julgar original e candidato de forma pareada (ver `quality-scoring`) e SHALL persistir o candidato somente se `scoreCandidato >= scoreOriginal + 0.02`. Quando o candidato for rejeitado, o sistema SHALL preservar o conteúdo anterior da aula, registrar os dois scores no relatório de melhorias. Uma aula rejeitada pelo gate de score NÃO SHALL ser considerada elegível ao realinhamento automático de plano só por ter melhorias pendentes — mesma regra aplicada a aulas truncadas e a merges rejeitados pela rede de segurança de duplicação. **Quando o upload foi processado pela seção estruturada (`!modoLegado`)**, o sistema SHALL ignorar o gate de score inteiramente para todas as aulas: NÃO SHALL invocar o julgamento pareado, SHALL persistir todos os candidatos incondicionalmente (`scoreOriginal` e `scoreCandidato` permanecem `null`, `aceita = true`), e essas aulas permanecem sujeitas normalmente às demais redes de segurança (guarda de truncamento/continuação e rede de segurança de duplicação de seções). No modo legado (`modoLegado: true`), o gate de score permanece ativo com o comportamento descrito acima.

#### Scenario: Candidato aceito por elevar o score (modo legado)
- **WHEN** o upload foi processado pelo parser legado e o julgamento pareado retorna `scoreCandidato = 0.81` e `scoreOriginal = 0.76`
- **THEN** o candidato é persistido normalmente (mesclado no conteúdo, salvo em `aulaNN_conteudo.txt`)

#### Scenario: Candidato rejeitado por não elevar o score o suficiente (modo legado)
- **WHEN** o upload foi processado pelo parser legado e o julgamento pareado retorna `scoreCandidato = 0.77` e `scoreOriginal = 0.76` (delta 0.01, abaixo do limiar de 0.02)
- **THEN** o conteúdo anterior da aula é preservado, o relatório registra "Aula N: melhorias descartadas — score não melhorou (antes 0.76 → depois 0.77)"

#### Scenario: Candidato rejeitado por piorar o score (modo legado)
- **WHEN** o upload foi processado pelo parser legado e o julgamento pareado retorna `scoreCandidato < scoreOriginal`
- **THEN** o conteúdo anterior é preservado (mesmo comportamento do cenário anterior), evitando que uma "melhoria" persista uma regressão de qualidade

#### Scenario: Aula rejeitada por score NÃO aciona realinhamento de plano sem mudança de conteúdo
- **WHEN** uma aula tem o candidato de conteúdo rejeitado pelo gate de score, mesmo que possua melhorias pendentes
- **THEN** a aula não participa da fase de realinhamento de plano — sem mudança real de conteúdo, o plano permanece intocado para aquela aula

#### Scenario: Falha no julgamento pareado não interrompe o ciclo (modo legado)
- **WHEN** o upload foi processado pelo parser legado e a chamada do julgamento pareado falha (erro de rede, resposta malformada)
- **THEN** o sistema registra o erro, trata a aula como não avaliada (mesma política de preservação do conteúdo anterior) e o ciclo continua para as demais aulas

#### Scenario: Modo estruturado bypassa o gate para todas as aulas
- **WHEN** o upload foi processado pela seção estruturada (`modoLegado: false`) e o merge do patch produz um candidato válido (sem truncamento, sem rejeição da rede de segurança de duplicação)
- **THEN** o sistema não chama o julgamento pareado para nenhuma aula
- **THEN** todos os candidatos são persistidos incondicionalmente
- **THEN** o relatório registra cada aula como "aceita (modo estruturado — gate de score desativado)"

#### Scenario: Modo estruturado não bypassa guarda de truncamento nem rede de segurança de duplicação
- **WHEN** o upload foi processado pela seção estruturada mas a resposta do modelo permanece truncada mesmo após as continuações, ou o merge seria rejeitado por duplicar uma seção
- **THEN** o sistema aplica a guarda correspondente normalmente (preserva o conteúdo anterior) — o bypass do gate de score não protege contra truncamento nem duplicação de seções

#### Scenario: Aula com item forçado por [user] em modo estruturado não exibe aviso duplicado
- **WHEN** o upload foi processado pela seção estruturada e a Aula 5 tem ao menos uma melhoria marcada com `[user]`
- **THEN** o relatório registra a aula como "aceita (modo estruturado — gate de score desativado)", sem mencionar o marcador `[user]` separadamente — o bypass já se aplica a toda aula do modo estruturado
