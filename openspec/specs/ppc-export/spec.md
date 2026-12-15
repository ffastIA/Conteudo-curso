## Purpose

Gerar, a partir do pipeline principal já concluído, um Projeto Pedagógico de
Curso (PPC) completo — com as seções complementares não cobertas pelo
pipeline (perfil do egresso, competências, perfil docente, infraestrutura) —
e exportá-lo como `.docx`.

## Requirements

### Requirement: Botão "Gerar PPC" disponível após pipeline completo
O sistema SHALL exibir o botão "Gerar PPC Completo" no frontend após a conclusão
da **Etapa 5**, como ação opcional pós-pipeline, sem ser uma etapa numerada do
fluxo. A Etapa 6 SHALL NOT ser descrita como pré-condição alternativa: a rota
exige conteúdo da Etapa 5 e recusa sem ele, tenha ou não havido ciclo de
melhorias.

#### Scenario: Pipeline concluído com Etapa 5
- **WHEN** o usuário conclui a Etapa 5 e `session.conteudo` está preenchido
- **THEN** o botão "Gerar PPC Completo" torna-se visível e clicável na interface

#### Scenario: Pipeline incompleto
- **WHEN** o usuário tenta gerar o PPC sem ter concluído a Etapa 5
- **THEN** o botão permanece desabilitado com tooltip indicando "Conclua a Etapa 5 para gerar o PPC"
- **THEN** acionada a rota assim mesmo, a resposta é 200 com um evento `error` e a mensagem "Conclua a Etapa 5 antes de gerar o PPC."

### Requirement: Geração das seções complementares do PPC
O sistema SHALL executar 4 skills complementares para gerar as seções do PPC não cobertas pelo pipeline principal: `perfilEgressoSkill`, `competenciasSkill`, `perfilDocenteSkill` e `infraestruturaSkill`, todas usando `gpt-4o-mini`.

#### Scenario: Geração do perfil do egresso
- **WHEN** `perfilEgressoSkill` é chamada
- **THEN** o modelo gera descrição do perfil profissional esperado ao concluir o curso, baseado em `config`, `ementa` e `planoEnsino` da sessão

#### Scenario: Geração de competências e habilidades do curso
- **WHEN** `competenciasSkill` é chamada
- **THEN** o modelo gera lista estruturada de competências e habilidades que o aluno desenvolverá, incluindo referências às seleções BNCC quando `session.bncc.ativo === true`

#### Scenario: Geração do perfil docente necessário
- **WHEN** `perfilDocenteSkill` é chamada
- **THEN** o modelo gera descrição do perfil de formação e experiência recomendados para o professor/facilitador do curso

#### Scenario: Geração de infraestrutura necessária
- **WHEN** `infraestruturaSkill` é chamada
- **THEN** o modelo gera lista de recursos, equipamentos, softwares e ambiente necessários para ministrar o curso, baseado no conteúdo e na proporção teórico/prático

---

### Requirement: Montagem e exportação do PPC como .docx
O sistema SHALL montar o documento PPC completo via `ppcAssemblySkill` e
persistí-lo como todas as outras etapas geradoras: `.txt` em `scr/` e `.docx` na
raiz da pasta do projeto, com estrutura formal de PPC para cursos livres.

O destino SHALL NOT ser descrito como dependente de `pastaSaida`: esse campo não
existe em lugar nenhum do sistema — nem na configuração, nem na sessão, nem no
`projeto.json`. O PPC nunca teve destino próprio; ele segue a pasta do projeto,
como ementa, plano de ensino, plano de aula e conteúdo.

**Estrutura do documento PPC:**
1. Capa (nome do curso, instituição se informada, data)
2. Identificação do Curso (nome, modalidade, carga horária, nível, pré-requisitos, público-alvo, proporção teórico/prático)
3. Justificativa (baseada na pesquisa web — Etapa 2)
4. Objetivos Geral e Específicos (baseados em `config.objetivos` e `ementa`)
5. Perfil do Egresso
6. Competências e Habilidades Desenvolvidas (com referências BNCC se ativo)
7. Estrutura Curricular (baseada no plano de ensino e planos de aula)
8. Ementas por Módulo (baseadas na ementa geral e plano de ensino)
9. Metodologia de Ensino (baseada em `session.metodologia`)
10. Critérios de Avaliação (extraídos do plano de ensino)
11. Perfil do Corpo Docente
12. Infraestrutura e Recursos Necessários
13. Bibliografia (extraída do plano de ensino)

#### Scenario: Exportação bem-sucedida do PPC
- **WHEN** a geração do PPC termina
- **THEN** o sistema grava `ppc_completo.txt` em `scr/` e `ppc_completo.docx` na raiz da pasta do projeto, pelo mesmo `persistStage` de todas as demais etapas
- **THEN** nenhum download é oferecido: o arquivo fica na pasta do projeto, onde o usuário já busca os outros documentos

#### Scenario: PPC com BNCC ativo
- **WHEN** `session.bncc.ativo === true` e o PPC é gerado
- **THEN** a seção "Competências e Habilidades" inclui referência explícita às habilidades/competências BNCC selecionadas com seus códigos e descrições
