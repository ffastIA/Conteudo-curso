## MODIFIED Requirements

### Requirement: Perda de sessão é anunciada no ponto de uso e recuperável em um clique
O sistema SHALL informar que a sessão do servidor não tem projeto no momento em que essa falta estorva uma ação do usuário, e SHALL NOT atribuir a falta a uma etapa de geração que o usuário já concluiu.

A detecção de sessão perdida existente só era avaliada quando a janela ganhava foco. Um reinício no meio do uso — com o usuário olhando a mesma aba — não acendia aviso nenhum, e cada funcionalidade falhava com a sua própria explicação, nenhuma delas verdadeira. O caso observado mandava refazer a Etapa 4, que havia acabado de concluir com sucesso e cujo resultado estava íntegro em disco.

Respostas JSON que dependem de um projeto na sessão SHALL sinalizar `semProjeto` quando ele falta, para que o cliente diagnostique a causa sem precisar de uma requisição adicional. O cliente SHALL reagir a esse sinal; SHALL NOT passar a consultar o estado da sessão periodicamente.

O aviso SHALL permanecer visível enquanto estiver aceso, qualquer que seja a rolagem da página: acender fora da área visível não é avisar. Em 09/12/2026 o aviso acendeu, com a ação de recuperação pronta, a uma página inteira de distância de onde o usuário lia o erro.

Havendo pasta de projeto conhecida pelo navegador, a interface SHALL oferecer recarregar o projeto em uma ação, reconstruindo a sessão a partir do disco sem refazer nenhuma etapa paga. A pasta SHALL ser guardada apenas no navegador do usuário; o servidor SHALL NOT gravar um ponteiro para o último projeto aberto.

#### Scenario: Lista de aulas pedida em sessão sem projeto
- WHEN o cliente pede a lista de aulas
- AND a sessão não tem projeto
- THEN a resposta inclui `semProjeto: true`
- AND continua trazendo a lista vazia, sem mudar o status HTTP

#### Scenario: Banner aceso no momento em que a falta estorva
- WHEN uma resposta sinaliza `semProjeto` durante o uso da tela
- THEN o banner de sessão perdida é aceso imediatamente
- AND o usuário não precisa tirar e devolver o foco da janela para ser avisado

#### Scenario: O aviso aceso acompanha a rolagem
- WHEN o aviso de sessão perdida está aceso
- AND o usuário está lendo uma etapa distante do topo da página
- THEN o aviso continua visível sem que ele precise rolar até o topo
- AND a página NÃO rola sozinha, tirando-o de onde estava

#### Scenario: Recarregar projeto em um clique
- WHEN o banner de sessão perdida está aceso
- AND o navegador guarda a pasta do projeto que estava aberto
- THEN o banner oferece recarregar o projeto
- AND a ação reconstrói a sessão a partir do disco, restaurando a lista de aulas
- AND nenhuma chamada à OpenAI é feita

#### Scenario: Sem pasta guardada, o aviso permanece sem ação
- WHEN o banner de sessão perdida está aceso
- AND o navegador não guarda nenhuma pasta de projeto
- THEN o banner mostra apenas a orientação de carregar o projeto
- AND NÃO oferece a ação de um clique

#### Scenario: A pasta do projeto não é gravada pelo servidor
- WHEN um projeto é configurado ou carregado
- THEN a pasta fica guardada no navegador do usuário
- AND o servidor NÃO grava nenhum arquivo apontando para o último projeto aberto
