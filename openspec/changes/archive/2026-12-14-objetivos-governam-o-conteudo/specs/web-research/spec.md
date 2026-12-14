# Spec Delta

## ADDED Requirements

### Requirement: Temas de conteúdo extraídos dos objetivos
O sistema SHALL extrair do texto livre de `sess.config.objetivos` a lista de
temas de conteúdo do curso, por uma chamada ao modelo de economia, e SHALL usar
cada tema como assunto de uma consulta de pesquisa de eixo `conteudo`. A
quantidade de consultas geradas SHALL respeitar o teto
`CURADORIA_MAX_CONSULTAS_OBJETIVOS` (padrão 4), agrupando os temas excedentes na
última consulta. Objetivos vazios SHALL manter o comportamento anterior, sem
consulta de objetivos e sem chamada extra.

#### Scenario: Objetivos em prosa corrida
- **WHEN** os objetivos são um parágrafo que nomeia dois conceitos numa mesma frase
- **THEN** a extração devolve os dois temas separados
- **THEN** uma consulta de eixo `conteudo` é planejada para cada um

#### Scenario: Objetivos em lista
- **WHEN** os objetivos vêm como lista numerada ou separada por `;`
- **THEN** cada item resulta em um tema, até o teto configurado

#### Scenario: Mais temas que o teto
- **WHEN** a extração devolve mais temas que `CURADORIA_MAX_CONSULTAS_OBJETIVOS`
- **THEN** são planejadas no máximo `CURADORIA_MAX_CONSULTAS_OBJETIVOS` consultas
- **THEN** os temas excedentes são agrupados na última consulta, sem descarte

#### Scenario: Falha na extração dos temas
- **WHEN** a chamada de extração falha (timeout, erro de API, JSON inválido)
- **THEN** o erro é registrado em log e a Etapa 2 segue com o texto integral dos objetivos em uma consulta, como antes desta mudança

### Requirement: Divergência entre identificação e objetivos avisada antes de pesquisar
A mesma chamada que extrai os temas SHALL comparar `nome` e `publico` com os
temas dos objetivos e SHALL relatar divergência de assunto. Havendo divergência,
a Etapa 2 SHALL exibir o conflito campo a campo e aguardar confirmação explícita
do usuário **antes** de executar qualquer busca web. A confirmação SHALL
prosseguir com os campos como estão, sem alterá-los.

#### Scenario: Nome descreve outro assunto
- **WHEN** o nome do curso é um rótulo de trabalho ou nomeia assunto diverso dos objetivos
- **THEN** a Etapa 2 não dispara nenhuma busca web
- **THEN** a tela mostra o campo divergente, o assunto que os objetivos declaram e as opções de confirmar ou corrigir

#### Scenario: Público-alvo descreve outro assunto
- **WHEN** o público-alvo cita um assunto ausente dos objetivos
- **THEN** a divergência é relatada com o mesmo tratamento, nomeando o campo

#### Scenario: Usuário confirma a divergência
- **WHEN** o usuário confirma que os campos estão corretos
- **THEN** a pesquisa prossegue com os campos como estão
- **THEN** a confirmação não é pedida de novo na mesma sessão, para os mesmos valores

#### Scenario: Campos coerentes
- **WHEN** nome, público e objetivos tratam do mesmo assunto
- **THEN** nenhuma parada é introduzida e a Etapa 2 segue direto para as buscas

#### Scenario: Falha na checagem de coerência
- **WHEN** a chamada falha ou não devolve veredito utilizável
- **THEN** a pesquisa prossegue sem parada, com o motivo registrado em log — a checagem nunca bloqueia a etapa por falha própria

## MODIFIED Requirements

### Requirement: Pesquisa em múltiplas consultas atuais
A Etapa 2 SHALL executar de 3 a 6 consultas planejadas. O **assunto** de cada
consulta de eixo `conteudo` SHALL derivar dos temas extraídos dos objetivos do
curso; ementa, nível, público e tópicos extras SHALL entrar como contexto, e o
nome do curso SHALL servir apenas de identificação, nunca como fonte do assunto
pesquisado. Cada consulta SHALL declarar `eixo: 'conteudo' | 'didatica'`. O ano
corrente SHALL vir de `new Date().getFullYear()`, as consultas SHALL pedir
fontes primárias e cada consulta executada SHALL emitir `progress`.

#### Scenario: Consultas planejadas
- **WHEN** a Etapa 2 inicia
- **THEN** entre 3 e 6 consultas são executadas e cada uma gera um evento `progress`
- **THEN** cada consulta carrega seu `eixo`

#### Scenario: Nome do curso não define o assunto
- **WHEN** o nome do curso não descreve o conteúdo (rótulo de trabalho, data, versão)
- **THEN** as consultas de eixo `conteudo` ainda tratam dos temas declarados nos objetivos
- **THEN** nenhuma consulta pede ao modelo que infira o assunto a partir do nome

#### Scenario: Objetivos ausentes
- **WHEN** `objetivos` está vazio
- **THEN** as consultas usam ementa, nível, público e tópicos extras, como antes desta mudança

#### Scenario: Ano dinâmico
- **WHEN** o prompt de pesquisa é montado
- **THEN** ele não contém o texto fixo "2024-2025" e usa o ano corrente
