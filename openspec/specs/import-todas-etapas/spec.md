# Import Todas Etapas Specification

## Purpose
TBD

## Requirements

### Requirement: Revisão de Qualidade aceita import
O sistema SHALL permitir que o usuário importe uma versão editada da Revisão de Qualidade.

#### Scenario: Importar revisão de qualidade
- **WHEN** o usuário faz upload de um `.docx` editado com stage `revisao_qualidade`
- **THEN** `scr/revisao_qualidade.txt` é atualizado com o texto importado
- **THEN** `sess.revisaoQualidade` é atualizado na sessão

### Requirement: Análise de Qualidade aceita import
O sistema SHALL permitir que o usuário importe uma versão editada do Relatório Técnico-Pedagógico (Análise de Qualidade).

#### Scenario: Importar análise de qualidade
- **WHEN** o usuário faz upload de um `.docx` editado com stage `relatorio_qualidade`
- **THEN** `scr/relatorio_qualidade.txt` é atualizado
- **THEN** `sess.relatorioQualidade` é atualizado na sessão

### Requirement: PPC aceita import
O sistema SHALL permitir que o usuário importe uma versão editada do PPC.

#### Scenario: Importar PPC
- **WHEN** o usuário faz upload de um `.docx` editado com stage `ppc_completo`
- **THEN** `scr/ppc_completo.txt` é atualizado com o texto importado

### Requirement: Roteiro de Aula aceita import
O sistema SHALL permitir que o usuário importe uma versão editada de um roteiro de aula (`roteiro{NN}`).

#### Scenario: Importar roteiro de aula
- **WHEN** o usuário faz upload de um `.docx` editado com stage `roteiro01` (ou qualquer `roteiro{NN}`)
- **THEN** `scr/roteiro01.txt` é atualizado com o texto importado

#### Scenario: Stage desconhecido é rejeitado
- **WHEN** o usuário tenta importar um stage não listado em `STAGES_FIXOS` nem no padrão dinâmico
- **THEN** o sistema responde `400 { error: 'Stage desconhecido' }`

### Requirement: Botão Importar presente em todas as etapas editáveis
O frontend SHALL exibir botão "Importar .docx" nas seções de Revisão de Qualidade, Análise de Qualidade, PPC e Roteiro de Aula.

#### Scenario: Botão Importar visível após geração
- **WHEN** a etapa (Revisão de Qualidade, Análise, PPC ou Roteiro de Aula) conclui com sucesso
- **THEN** o botão Importar é visível e clicável
- **THEN** clicar no botão abre o modal de importação com o `stageHint` correto
