# guarda-de-recarga-automatica Specification

## Purpose

Impedir que uma etapa geradora comece quando o servidor roda sob um supervisor
que o reinicia a cada mudança de arquivo. A geração dura minutos e a sessão vive
só em memória: um toque em arquivo — inclusive o de uma pasta sincronizada — mata
o processo e perde o trabalho pago, no Windows sem sinal, sem evento `exit` e sem
nada escrito no arquivo de falhas. A regra existia escrita na documentação e foi
violada assim mesmo: esta capability a torna executável.

## Requirements

### Requirement: Etapas geradoras recusam iniciar sob supervisor de recarga
O servidor SHALL recusar iniciar qualquer rota SSE geradora quando estiver rodando sob um supervisor que o reinicia a cada mudança de arquivo (`node --watch`), e SHALL explicar a recusa em vez de deixar a geração começar e morrer no meio.

Uma geração dura minutos e a sessão vive só em memória: um toque em qualquer módulo que o servidor carrega — inclusive um toque do OneDrive sincronizando a pasta — mata o processo, derruba o SSE e perde o trabalho pago. No Windows o filho morre sem sinal e sem evento `exit`, então nada é escrito no arquivo de falhas e a queda parece um crash sem rastro. Em 09/12/2026 o servidor subiu 47 vezes num dia, sete delas em 65 segundos, e um desses reinícios apagou a sessão de um curso cuja Etapa 4 acabara de concluir.

A regra já estava escrita na documentação do projeto e mesmo assim foi violada o dia inteiro: documentação não impede, guarda impede.

A verificação do supervisor SHALL preceder qualquer outra guarda da rota, inclusive a de projeto na sessão, e SHALL recusar mesmo quando a sessão está vazia. Sob recarga automática a sessão vazia é EFEITO do processo que acabou de morrer: anunciar a falta de projeto primeiro devolve um diagnóstico verdadeiro e inútil, porque recarregar o projeto só dura até o próximo toque de arquivo.

A recusa SHALL informar que parar o servidor apaga a sessão e que o projeto precisará ser recarregado, sem perda em disco. Uma instrução que produz o próximo erro está incompleta: em 09/12/2026 o usuário seguiu a recusa, reiniciou e caiu direto na mensagem de sessão perdida.

Rotas de leitura, a interface e o carregamento de projeto SHALL continuar funcionando sob o supervisor, para que o modo de desenvolvimento siga servindo ao desenvolvimento de tela.

#### Scenario: Etapa geradora recusada sob watch
- WHEN o servidor roda sob `node --watch`
- AND o cliente abre uma rota SSE geradora
- THEN o servidor emite um evento `error` explicando que uma geração sob recarga automática morre no meio
- AND encerra a resposta sem fazer nenhuma chamada à OpenAI

#### Scenario: Sem supervisor, nada muda
- WHEN o servidor roda como `node server.js`
- AND o cliente abre uma rota SSE geradora
- THEN a rota prossegue normalmente

#### Scenario: Detecção ausente libera em vez de bloquear
- WHEN a variável de ambiente que denuncia o supervisor não está presente
- THEN o servidor trata o estado como "não é possível saber" e libera a geração
- AND NÃO recusa por suspeita

#### Scenario: Escotilha explícita libera a geração sob watch
- WHEN o servidor roda sob supervisor de recarga
- AND a variável `PERMITIR_GERACAO_SOB_WATCH` está ligada
- THEN as rotas geradoras prosseguem normalmente

#### Scenario: Sessão sem projeto E supervisor: fala o supervisor
- WHEN o servidor roda sob supervisor de recarga
- AND a sessão não tem projeto
- AND o cliente abre uma rota SSE geradora
- THEN a recusa é a do supervisor, e NÃO a de projeto ausente
- AND a mensagem NÃO manda carregar o projeto como se isso resolvesse

#### Scenario: A recusa diz o que o reinício vai custar
- WHEN uma etapa geradora é recusada por causa do supervisor
- THEN a mensagem avisa que parar o servidor apaga a sessão
- AND avisa que o projeto precisará ser recarregado
- AND esclarece que nada se perde em disco

#### Scenario: Rotas de leitura não são afetadas
- WHEN o servidor roda sob supervisor de recarga
- AND o cliente consulta uma rota de leitura, como a lista de aulas ou o estado da sessão
- THEN a resposta é a normal, sem recusa

#### Scenario: A subida sob supervisor fica registrada
- WHEN o servidor sobe sob supervisor de recarga
- THEN o rastro de subida registra essa condição, para que uma investigação futura distinga morte vinda de fora de queda própria
