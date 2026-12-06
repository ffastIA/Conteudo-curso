# Spec Delta

## ADDED Requirements

### Requirement: Fechamento do painel de decisão após a escolha do usuário
O painel de decisão de orçamento (`orcamentoOverlay` + `orcamentoDecisao`) SHALL ser escondido assim que a decisão do usuário for concluída, em TODOS os fluxos que o abrem: confirmação de estimativa, pausa por orçamento e disparo do disjuntor. O usuário SHALL NOT precisar fechar o painel manualmente para voltar a usar a etapa.

#### Scenario: Painel fecha após decidir o disjuntor
- **WHEN** o disjuntor dispara e o usuário escolhe `aumentar-limite`, `trocar-perfil` ou `pular`
- **THEN** a decisão é enviada por `POST /api/orcamento`
- **AND** `orcamentoOverlay` e `orcamentoDecisao` voltam a ficar ocultos
- **AND** os botões da etapa ficam acessíveis sem nenhum clique adicional

#### Scenario: Painel fecha após decidir a pausa por orçamento
- **WHEN** a geração pausa por teto de orçamento e o usuário conclui a decisão
- **THEN** `orcamentoOverlay` e `orcamentoDecisao` voltam a ficar ocultos

#### Scenario: Resultado da decisão fica registrado no log da etapa
- **WHEN** o painel é fechado após uma decisão que produziu mensagem de confirmação
- **THEN** essa mensagem é registrada como aviso no painel de log da etapa
- **AND** o usuário continua vendo o que foi decidido depois que o painel some

#### Scenario: Confirmação de estimativa continua fechando o painel
- **WHEN** o usuário responde ao aviso de estimativa acima do saldo
- **THEN** o painel é escondido, como antes desta mudança
