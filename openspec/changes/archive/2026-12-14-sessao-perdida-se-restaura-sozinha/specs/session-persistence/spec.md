## MODIFIED Requirements

### Requirement: Perda de sessão é anunciada no ponto de uso e recuperável em um clique
O sistema SHALL reconstruir a sessão a partir do disco, sem pedir confirmação, assim que detectar que a sessão do servidor não tem projeto e o navegador guardar a pasta do projeto aberto. A reconstrução SHALL usar o carregamento de projeto já existente e SHALL NOT fazer nenhuma chamada à OpenAI. O sistema SHALL informar que a sessão do servidor não tem projeto, no momento em que essa falta estorva uma ação do usuário, quando não houver pasta guardada ou quando a reconstrução automática falhar; e SHALL NOT atribuir a falta a uma etapa de geração que o usuário já concluiu.

O clique existia por uma razão: recarregar o projeto repõe os campos da tela com o que está em disco, e isso apaga texto que o usuário digitou e ainda não salvou. Por isso a reconstrução automática SHALL preservar o valor dos campos editados desde a última vez em que tela e disco concordaram, e SHALL repor do disco apenas os demais.

A reconstrução automática SHALL se anunciar na tela: restaurar em silêncio deixaria o usuário sem saber que a tela voltou a valer, o que é pior que o clique que ela substitui.

A reconstrução automática SHALL ser tentada no máximo uma vez por perda detectada, e uma tentativa que falhe SHALL NOT ser repetida sozinha — a ação de um clique permanece disponível. Detecções simultâneas SHALL resultar em uma única reconstrução.

Respostas JSON que dependem de um projeto na sessão SHALL sinalizar `semProjeto` quando ele falta, para que o cliente diagnostique a causa sem precisar de uma requisição adicional. O cliente SHALL reagir a esse sinal; SHALL NOT passar a consultar o estado da sessão periodicamente.

O aviso SHALL permanecer visível enquanto estiver aceso, qualquer que seja a rolagem da página: acender fora da área visível não é avisar. Em 09/12/2026 o aviso acendeu, com a ação de recuperação pronta, a uma página inteira de distância de onde o usuário lia o erro.

Havendo pasta de projeto conhecida pelo navegador, a interface SHALL oferecer recarregar o projeto em uma ação, reconstruindo a sessão a partir do disco sem refazer nenhuma etapa paga. A pasta SHALL ser guardada apenas no navegador do usuário; o servidor SHALL NOT gravar um ponteiro para o último projeto aberto.

#### Scenario: Lista de aulas pedida em sessão sem projeto
- WHEN o cliente pede a lista de aulas
- AND a sessão não tem projeto
- THEN a resposta inclui `semProjeto: true`
- AND continua trazendo a lista vazia, sem mudar o status HTTP

#### Scenario: Sessão perdida com pasta guardada volta sozinha
- WHEN a perda de sessão é detectada
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN a sessão é reconstruída a partir do disco sem nenhum clique do usuário
- AND o aviso de sessão perdida NÃO é aceso
- AND nenhuma chamada à OpenAI é feita

#### Scenario: A restauração é disparada no momento em que a falta estorva
- WHEN uma resposta sinaliza `semProjeto` durante o uso da tela
- THEN a reconstrução é tentada imediatamente
- AND o usuário não precisa tirar e devolver o foco da janela para ser atendido

#### Scenario: O que o usuário digitou sobrevive à restauração
- WHEN a sessão é reconstruída sozinha
- AND o usuário havia editado um campo desde a última vez que tela e disco concordaram
- THEN esse campo mantém o texto digitado
- AND os campos não editados são repostos com o que está em disco

#### Scenario: A restauração automática se anuncia
- WHEN a sessão é reconstruída sozinha
- THEN a tela informa que o servidor havia reiniciado, que a sessão foi reconstruída a partir do disco e que nada foi regerado

#### Scenario: Sem pasta guardada, o aviso permanece sem ação
- WHEN a perda de sessão é detectada
- AND o navegador não guarda nenhuma pasta de projeto
- THEN o aviso de sessão perdida é aceso
- AND NÃO oferece a ação de um clique
- AND nenhuma reconstrução é tentada

#### Scenario: Restauração que falha não vira laço
- WHEN a reconstrução automática falha
- THEN o aviso de sessão perdida é aceso com a ação de um clique
- AND uma detecção seguinte NÃO dispara nova reconstrução automática
- AND o usuário continua podendo recarregar o projeto pela ação do aviso

#### Scenario: Duas detecções ao mesmo tempo reconstroem uma vez só
- WHEN dois pontos diferentes detectam a perda de sessão antes de a reconstrução terminar
- THEN apenas uma reconstrução é executada

#### Scenario: O aviso aceso acompanha a rolagem
- WHEN o aviso de sessão perdida está aceso
- AND o usuário está lendo uma etapa distante do topo da página
- THEN o aviso continua visível sem que ele precise rolar até o topo
- AND a página NÃO rola sozinha, tirando-o de onde estava

#### Scenario: Recarregar projeto em um clique
- WHEN o aviso de sessão perdida está aceso
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN o aviso oferece recarregar o projeto
- AND a ação reconstrói a sessão a partir do disco, restaurando a lista de aulas
- AND nenhuma chamada à OpenAI é feita

#### Scenario: Escolher uma aula numa sessão perdida deixa de ser beco sem saída
- WHEN o usuário pede a lista de aulas e a resposta sinaliza `semProjeto`
- AND a reconstrução automática é bem-sucedida
- THEN a lista é buscada outra vez e a escolha da aula prossegue normalmente

#### Scenario: A pasta do projeto não é gravada pelo servidor
- WHEN um projeto é configurado ou carregado
- THEN a pasta fica guardada no navegador do usuário
- AND o servidor NÃO grava nenhum arquivo apontando para o último projeto aberto
