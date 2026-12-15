# Spec Delta

## MODIFIED Requirements

### Requirement: Pesquisa complementar por tema faltante
O sistema SHALL suportar pesquisa complementar sob demanda: o usuário digita um
ou mais temas ausentes, o sistema verifica duplicatas no catálogo, executa uma
busca focada de eixo `conteudo` e insere os novos temas na tela de curadoria com
`origem: "complementar"`, mantendo as seleções existentes.

Tema já presente SHALL ser recusado antes de qualquer busca, com evento `error`
levando `status: 409` e nomeando o tema existente — não se gasta uma pesquisa web
para devolver o que o catálogo já tem. A tela SHALL então apontar o tema: rolar
até a linha dele e realçá-la (ver `curadoria-ui`). Recusar sem apontar deixa o
usuário procurando numa tabela longa o tema que acabou de pedir.

#### Scenario: Deduplicação antes da pesquisa
- **WHEN** o usuário digita um tema para adicionar
- **THEN** o sistema compara o termo com nomes e sinônimos do catálogo (normalização + chamada curta ao mini)
- **THEN** se o tema já existe, nenhuma busca web é executada
- **THEN** a recusa chega como evento `error` com `status: 409`, a mensagem nomeando o tema e o tema existente no próprio evento
- **THEN** a tela rola até a linha desse tema e a realça

#### Scenario: Tema sem fonte
- **WHEN** a pesquisa complementar não encontra resultados para o tema pedido
- **THEN** o tema é adicionado mesmo assim com selo "sem fonte" e nível informado manualmente

#### Scenario: Seleções preservadas
- **WHEN** novos temas são inseridos via pesquisa complementar
- **THEN** as seleções já feitas pelo usuário nos temas existentes são mantidas intactas

#### Scenario: Nova pesquisa focada no conteúdo
- **WHEN** o tema não existe no catálogo
- **THEN** uma busca web é executada pedindo conteúdo, aplicações práticas e referências sobre o tema no contexto do curso
- **THEN** o resultado é salvo como nova entrada em `pesquisa.json` com `eixo: conteudo`
- **THEN** a extração roda só na nova pesquisa e funde os tópicos ao catálogo existente
