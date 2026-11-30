## Context

Atualmente o endpoint `POST /api/importar/confirmar` grava o texto editado apenas em `scr/{stage}.txt` e atualiza `sess[field]`. O `.docx` na raiz do projeto não é atualizado — fica com a versão gerada pelo LLM. O projeto já usa `buildDocx + Packer.toBuffer` em `persistStage` para produzir `.docx`; a mesma lógica pode ser reutilizada no import sem nenhuma dependência nova.

Além disso, quatro etapas que geram texto editável (Revisão de Qualidade, Análise de Qualidade, PPC e Roteiro de Aula) não estão em `STAGES_FIXOS` nem têm botão Importar na UI — o usuário não tem caminho para devolver uma versão editada ao sistema.

## Goals / Non-Goals

**Goals:**
- `/api/importar/confirmar` grava `.docx` além do `.txt` para todos os stages aplicáveis
- Revisão de Qualidade, Análise de Qualidade, PPC e Roteiro de Aula ganham botão Importar
- Comportamento atual (`.txt` + `sess`) permanece idêntico — adição pura

**Non-Goals:**
- Não alterar o formato `.docx` (continua usando `buildDocx` sem modificação)
- Não adicionar Importar a Gamma/HeyGen (saídas não-textuais)
- Não modificar `persistStage`

## Decisions

### Decisão 1: Reutilizar `buildDocx + Packer.toBuffer` diretamente no endpoint de import

**Escolhida:** chamar `buildDocx(sess.config, label, texto, [])` + `Packer.toBuffer` em `/api/importar/confirmar` após gravar o `.txt`.

**Alternativa rejeitada:** extrair uma função `persistDocx` compartilhada com `persistStage`.

**Razão:** a mudança é local a um único endpoint e o label vem de `STAGES_FIXOS[stage].label`; não justifica refatoração de `persistStage` para esta entrega.

### Decisão 2: Exceções para stages sem `.docx` individual

Stages `aula{NN}_conteudo` e `roteiroAvatar{NN}` não recebem a escrita do `.docx` no import:
- `aula{NN}_conteudo`: o `.docx` por aula já existe e é gerado individualmente por `persistStage`; sobrescrevê-lo com `buildDocx` genérico apagaria formatação específica
- `roteiroAvatar{NN}`: é texto intermediário (prompt para HeyGen), não um entregável

Implementação: checar `!/^(aula\d{2}_conteudo|roteiroAvatar\d{2})$/.test(stage)` antes de gravar o `.docx`.

### Decisão 3: `roteiro{NN}` como stage dinâmico

Assim como `aula{NN}_conteudo`, os roteiros de aula são N stages dinâmicos. Adicionar ao bloco `if (sess.aulas?.length)` em `/api/importar/confirmar` que já registra `aula{NN}` e `roteiroAvatar{NN}`.

## Risks / Trade-offs

- [Risco: `buildDocx` falhar no import] → `Packer.toBuffer` pode falhar se `sess.config` estiver incompleto. Mitigação: envolver em `try/catch` isolado; falha no `.docx` não bloqueia a resposta — o `.txt` já foi gravado com sucesso.
- [Trade-off: `.docx` sem citações] → o import não tem acesso à lista de `sites` usada em `persistStage`. O `.docx` gerado usará `[]` como sites. Aceitável: o botão "Exportar" já gera o `.docx` com sites se necessário.
