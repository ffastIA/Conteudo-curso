# Spec Delta

## ADDED Requirements

### Requirement: Desconexão no ciclo não reduz o curso consolidado
Quando o cliente desconecta durante `GET /api/aplicar-melhorias/confirmar`, o sistema SHALL NOT substituir o conteúdo consolidado em memória pelo resultado parcial das aulas já processadas. As aulas não alcançadas pelo ciclo SHALL permanecer no consolidado com o texto que tinham antes.

#### Scenario: Desconexão no meio do ciclo
- **WHEN** o cliente fecha a aba na aula 3 de um curso de 10 durante a aplicação de melhorias
- **THEN** o conteúdo consolidado em memória continua com as 10 aulas, as 3 processadas com o texto novo e as 7 restantes com o texto anterior

#### Scenario: Ciclo concluído normalmente
- **WHEN** o ciclo termina sem desconexão
- **THEN** o consolidado é atualizado com todas as aulas processadas, como antes desta mudança

#### Scenario: Estado em memória não diverge do disco
- **WHEN** o projeto é recarregado após uma desconexão no meio do ciclo
- **THEN** o conteúdo reconstruído do disco coincide com o que estava em memória, sem aulas faltando
