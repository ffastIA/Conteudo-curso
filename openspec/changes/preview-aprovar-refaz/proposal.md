## Why

Ao aprovar uma simulação de aula e clicar em "Aprovar e Gerar Todas as Aulas", o sistema chama `executarConteudo()` sem `refazer: true`. Se o projeto já tinha aulas geradas (estadoAulas com entradas completas), `aulaJaCompleta()` as pula e nenhuma aula é regenerada — contrariando a expectativa do usuário de que a aprovação dispara a geração completa com as novas orientações.

Agravante: `assinaturaAula()` não inclui `orientacoes`, então mudar as orientações do instrutor não invalida as aulas existentes pelo mecanismo de retomada.

## What Changes

- `btnAprovarPreview` (app.js): ao aprovar o preview, se `state.estadoAulas` tiver aulas completas, chama `executarConteudo({ refazer: true })` em vez de `executarConteudo()`.
- Resultado: a aprovação do preview sempre regenera o conteúdo quando há aulas existentes, garantindo que as novas orientações sejam aplicadas.

## Capabilities

### New Capabilities
_(nenhuma)_

### Modified Capabilities
- `aula-preview`: o requirement "UI exige aprovação antes da geração completa" ganha novo scenario — aprovação com aulas existentes força regeneração (`refazer: true`).

## Impact

- `public/app.js`: mudança de uma linha no handler `btnAprovarPreview`.
- `openspec/specs/aula-preview/spec.md`: novo scenario no requirement existente.
- Sem impacto em server.js, skills.js ou persistência.

## Non-goals

- Incluir o texto do preview aprovado como few-shot nos prompts de geração (enhancement separado).
- Invalidar aulas automaticamente quando `orientacoes` muda fora do fluxo de preview.
- Alterar o comportamento de `btnConteudo` ou `btnConteudoRefazer`.
