## Why

O endpoint `/api/importar/confirmar` grava apenas o `.txt` em `scr/`; o `.docx` na raiz do projeto fica com a versão original do LLM mesmo após o usuário importar uma versão editada. Além disso, quatro etapas que geram texto editável (Revisão de Qualidade, Análise de Qualidade, PPC e Roteiro de Aula) não têm botão Importar — o usuário não consegue devolver ao sistema uma versão editada dessas saídas.

## What Changes

- **Novo comportamento de `/api/importar/confirmar`**: após gravar o `.txt`, também regenera e sobrescreve o `.docx` na raiz do projeto usando `buildDocx + Packer.toBuffer` (mesmo mecanismo de `persistStage`). Exceções: `aula{NN}_conteudo` e `roteiroAvatar{NN}`, onde o `.docx` por aula já é gerado individualmente pelo sistema.
- **Novos stages em `STAGES_FIXOS`**: adicionar `revisao_qualidade`, `relatorio_qualidade` (Análise de Qualidade), `ppc_completo` e suporte dinâmico a `roteiro{NN}` (Roteiro de Aula — Etapa 9).
- **Novos botões Importar** nas seções de Revisão de Qualidade, Análise de Qualidade, PPC e Roteiro de Aula em `public/index.html`.

## Capabilities

### New Capabilities

- `import-sync-docx`: ao importar um arquivo editado, o `.docx` em disco é mantido em sincronia com o `.txt` aceito — sem etapa de exportação manual após o import.
- `import-todas-etapas`: todas as etapas com texto editável passam a ter botão Importar, unificando o fluxo de edição humana no sistema.

### Modified Capabilities

- `session-persistence`: o carregamento de projeto pode precisar detectar `revisao_log.json` atualizado com imports de Revisão/Análise de Qualidade — sem mudança de requisito formal, apenas verificação de compatibilidade.

## Impact

- **`server.js`**: `STAGES_FIXOS` (adicionar stages) + `/api/importar/confirmar` (adicionar escrita do `.docx`)
- **`public/index.html`**: 4 novos botões Importar
- **`public/app.js`**: 4 novos event listeners chamando `abrirImportar(stageHint)`
- **Sem novas dependências npm**: `buildDocx` e `Packer` já estão em uso no projeto
- **Sem breaking changes**: o comportamento atual de import (`.txt` + `sess`) não muda — apenas `.docx` é adicionado

## Non-goals

- Não regenerar o `.docx` automaticamente nas etapas Gamma (Slides) e HeyGen (Vídeo)
- Não adicionar Importar a etapas sem saída textual (configuração de curso, BNCC)
- Não modificar o formato do `.docx` gerado — continua usando `buildDocx` sem alterações
