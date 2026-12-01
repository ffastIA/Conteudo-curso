## Why

Ao regenerar a pesquisa por módulo (Etapa 5a), o conteúdo das aulas não é invalidado automaticamente: a assinatura de completude (`assinaturaAula`) não inclui informação sobre a pesquisa, então as aulas continuam sendo puladas como "já completas" mesmo com um dossiê completamente diferente. O usuário descobre o problema tarde — quando percebe que o conteúdo gerado ainda cita fontes antigas ou não cita nenhuma fonte nova. Além disso, o prompt de geração atual não proíbe explicitamente a invenção de dados numéricos quando não há fonte no dossiê que os sustente, deixando o LLM livre para fabricar estatísticas plausíveis sem `[F#]`.

## What Changes

- **Invalidação automática do conteúdo:** a assinatura de completude de cada aula (`assinaturaAula`) passa a incluir um fingerprint da pesquisa por módulo (`pesquisa_modulos.json`). Quando a pesquisa é regenerada, todas as assinaturas mudam → `aulaJaCompleta` retorna `false` → o conteúdo é regerado na próxima execução sem necessidade de `?refazer=1`.
- **Cache do fingerprint:** o fingerprint é calculado uma vez por sessão (campo `_modFP` em `sess`) e invalidado quando a pesquisa por módulo é gravada, evitando leituras repetidas de disco a cada verificação de aula.
- **Regra anti-alucinação numérica no prompt:** adicionada instrução explícita ao bloco de citação (`pesquisaBlock`): se não houver achado no dossiê que sustente um dado numérico ou estatístico específico, o LLM deve preferir formulação qualitativa — nunca apresentar número específico sem `[F#]` correspondente.

## Capabilities

### New Capabilities

*(nenhuma)*

### Modified Capabilities

- `research-grounded-content`: o requisito de completude do conteúdo passa a depender do estado da pesquisa por módulo; a invalidação do dossiê força a regeneração do conteúdo.
- `content-generation`: as regras de citação obrigatórias no prompt de geração incluem agora a proibição explícita de dados numéricos sem fonte.

## Impact

- `server.js`: funções `assinaturaAula` e `pesquisaModulosFingerprint` (nova); rota `/api/pesquisa-modulos` (invalidação de cache ao salvar).
- `skills.js`: função `pesquisaBlock` (nova regra no array `regras`).
- Testes: novo cenário de integração verificando que conteúdo é regenerado após nova pesquisa por módulo.
- Sem breaking changes de API SSE ou de arquivos persistidos.

## Non-goals

- Não invalida o conteúdo quando a pesquisa geral (Etapa 2) é regenerada (escopo apenas da pesquisa por módulo, que tem impacto direto no dossiê por aula).
- Não filtra fontes por domínio ou autoridade durante a geração (isso pertence à Etapa de pesquisa, não ao prompt de conteúdo).
- Não bloqueia a geração quando não há fonte para um dado — apenas orienta o LLM a usar linguagem qualitativa.
