## Context

O endpoint `/api/plano-aula` gera um plano detalhado por aula em sequência. Cada aula é gerada via `gerarComContinuacao` → `streamSkillToClient`. O mecanismo de retomada já existe (manifesto + `plano_aula{NN}.txt` individuais), mas **o loop não tem proteção por aula**: uma exceção em qualquer aula termina todo o handler via o `catch` externo, impedindo a geração das aulas seguintes.

Após o fix de stall retry em `streamSkillToClient` (`STALL_MAX_RETRIES=2`), uma aula pode falhar definitivamente com `STALL_EXHAUSTED` ou outro erro não recuperável. Nesse cenário, o comportamento ideal é continuar para a próxima aula em vez de parar tudo.

## Goals / Non-Goals

**Goals:**
- Falha em uma aula emite aviso SSE e prossegue para a próxima
- Consolidado (`plano_de_aula.txt/.docx`) só é gravado se todas as aulas foram geradas
- Evento `done` inclui `incompleto: true` quando há aulas faltando, sinalizando ao frontend que nova execução é necessária
- Comportamento totalmente compatível com o mecanismo de retomada já existente

**Non-Goals:**
- Retry por aula dentro do loop (já coberto por `STALL_MAX_RETRIES` em `streamSkillToClient`)
- Modificar outros endpoints além de `/api/plano-aula`
- Exibir no frontend quais aulas específicas faltam

## Decisions

**D1 — try/catch por aula, não por handler**  
O try/catch externo permanece para erros críticos (config inválida, manifesto corrompido). Dentro do loop, cada `gerarComContinuacao` recebe um try/catch local. Isso mantém a separação entre erros de setup (fatais) e erros de geração de conteúdo (recuperáveis).

**D2 — `continue` em vez de `break` em falha de aula**  
Usar `continue` preserva a possibilidade de gerar as aulas seguintes. Uma aula faltante no disco será regerada automaticamente na próxima execução sem nenhuma mudança de código adicional.

**D3 — verificação de completude com `fs.existsSync` antes de `persistStage`**  
A checagem é simples e consistente com o mecanismo de retomada existente: se `plano_aula{i}.txt` existe e não está vazio, a aula está pronta. A verificação percorre todos os índices do manifesto.

**D4 — `done` com `incompleto: true` em vez de evento `error`**  
Enviar `error` impediria o frontend de exibir o progresso já feito. Com `done` + `incompleto: true`, o frontend pode mostrar as aulas geradas e avisar o usuário que é necessária uma nova execução — sem bloquear a UI.

## Risks / Trade-offs

**[Risco] Aulas puladas ficam como "buracos"** no consolidado em memória (`fullText`) exibido no SSE.  
Mitigação: o `fullText` enviado no `done` omite as aulas faltantes mas contém heading e texto das aulas bem-sucedidas. O arquivo final só é gravado quando completo — sem arquivo parcial persistido.

**[Risco] Frontend ignora `incompleto: true`** (versões antigas do `app.js`).  
Mitigação: ignorar o campo é o comportamento padrão do JavaScript; o evento `done` continua sendo processado normalmente. Nenhuma quebra de compatibilidade.

**[Trade-off] Sem notificação de quais aulas falharam** além das mensagens de `progress`.  
Aceitável para o escopo desta mudança; o usuário pode ver no log quais aulas receberam `⚠️ Aula N falhou`.
