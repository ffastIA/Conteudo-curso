# Spec Delta

## ADDED Requirements

### Requirement: Invalidação do conteúdo ao regenerar a pesquisa por módulo
A assinatura de completude de cada aula (`assinaturaAula`) SHALL incluir um fingerprint derivado do campo `geradoEm` do `pesquisa_modulos.json`. Quando a pesquisa por módulo é regenerada, o fingerprint muda e todas as aulas passam a ser tratadas como não concluídas no próximo `/api/conteudo`, independente de `?refazer=1`. O fingerprint SHALL ser vazio (`''`) quando a pesquisa não está completa ou foi pulada. O resultado SHALL ser cacheado em `sess._modFP` para evitar múltiplas leituras de disco por run; o cache SHALL ser invalidado ao término de `/api/pesquisa-modulos`.

#### Scenario: Regeneração invalida o conteúdo
- **WHEN** o usuário regenera a pesquisa por módulo (re-executa `/api/pesquisa-modulos`)
- **THEN** o campo `geradoEm` do `pesquisa_modulos.json` tem um novo valor
- **THEN** na próxima execução de `/api/conteudo`, `aulaJaCompleta` retorna `false` para todas as aulas (mesmo que os arquivos de conteúdo ainda existam no disco)
- **THEN** todas as aulas são regeradas com o novo dossiê

#### Scenario: Sem pesquisa por módulo não invalida
- **WHEN** a pesquisa por módulo nunca foi executada ou foi pulada (`pulada: true`)
- **THEN** o fingerprint é `''` e `aulaJaCompleta` não é afetada pela ausência de pesquisa

#### Scenario: Cache evita leituras repetidas
- **WHEN** `/api/conteudo` gera N aulas em sequência
- **THEN** `pesquisa_modulos.json` é lido no máximo uma vez (resultado cacheado em `sess._modFP`)

## MODIFIED Requirements

### Requirement: Regras de citação no conteúdo
`conteudoSkill` SHALL instruir a marcar afirmações factuais com `[F#]`, citar apenas IDs fornecidos, não inventar fontes e encerrar com `### Referências da aula`. Quando não houver achado no dossiê que sustente um dado numérico ou estatístico específico, o LLM SHALL preferir formulação qualitativa — nunca apresentar número específico sem `[F#]` correspondente. Quando a pesquisa estiver em `sem_web`, a skill SHALL instruir o oposto: não citar nem simular referências.

#### Scenario: Modo web
- **WHEN** a pesquisa está em `web`
- **THEN** o prompt exige `[F#]` e a seção `### Referências da aula`

#### Scenario: Modo sem_web
- **WHEN** a pesquisa está em `sem_web`
- **THEN** o prompt proíbe citações e a aula gerada não contém seção de referências

#### Scenario: Dado numérico sem fonte disponível
- **WHEN** o dossiê não contém achado que suporte um número ou estatística específica
- **THEN** o LLM usa formulação qualitativa (ex.: "tipicamente", "em geral", "na maioria dos casos") em vez de apresentar um valor numérico inventado
