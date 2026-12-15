## Why

A curadoria existe para o usuário decidir quais temas o curso ensina. Aprovado o
catálogo, a Etapa 3 gera o plano de ensino com os temas aprovados no prompt —
"DEVEM aparecer em ao menos um módulo". Não há nenhuma conferência de que
apareceram.

Duas specs mandam coisas diferentes, e o código não faz nenhuma das duas:

- `curadoria-temas`: "tema aprovado sem módulo dispara nova tentativa com o erro
  no prompt".
- `plano-ensino-estruturado`: "o sistema loga aviso com o tema não coberto" e "o
  plano é entregue normalmente (sem regeneração automática)".

A rota `GET /api/plano-ensino` monta o prompt, streama a resposta, grava e
termina. Não confere, não refaz e **não loga nada** — nem o aviso que a spec mais
modesta promete. Um tema aprovado pode sumir do curso inteiro sem uma linha em
lugar nenhum: o plano de ensino é a referência oficial das Etapas 4 e 5, então o
tema some do plano de aula e do conteúdo junto.

A spec de `plano-ensino-estruturado` ainda justifica o "sem regeneração
automática" com "Jaccard só é informativo" — frase copiada do relatório de
qualidade, onde Jaccard de fato mede sobreposição entre aulas. Cobertura de tema
não tem nada a ver com Jaccard.

O princípio para desempatar já está escrito em `content-generation`: tema
aprovado entra no plano mesmo que a ementa não o nomeie, e "a coerência com a
ementa nunca é motivo para excluir um deles". Tema aprovado só sai por decisão do
usuário.

## What Changes

- A rota passa a **conferir mecanicamente** se cada tema aprovado aparece no
  plano gerado, por nome e sinônimos.
- Faltando tema, **uma** nova tentativa, com os que faltaram nomeados no prompt.
- Faltando ainda depois dela, o plano é entregue com **aviso na tela** e no log,
  nomeando os temas — em vez do silêncio de hoje.
- As duas specs passam a descrever essa regra, com o limite de uma tentativa
  escrito.

## Capabilities

### New Capabilities
<!-- nenhuma -->

### Modified Capabilities
- `plano-ensino-estruturado`: a cobertura dos temas aprovados é conferida, com
  uma nova tentativa e aviso quando ela não basta.
- `curadoria-temas`: o cenário "Plano cobre todos os temas aprovados" passa a
  descrever a conferência por nome e sinônimos — não por `id` de módulo, que
  nunca existiu.

## Impact

- `server.js`: `temasNaoCobertos` (nova, exportada para teste) e o trecho pós-stream
  de `GET /api/plano-ensino`.
- `skills.js`: `planoEnsinoSkill` ganha `temasFaltantes`, usado só na segunda
  tentativa.
- **Custo**: no máximo **uma** chamada extra de plano de ensino, e só quando a
  conferência acusa falta. O plano roda uma vez por curso no modelo de economia.
- A segunda tentativa não é streaming: o cliente já recebeu a primeira token a
  token, e é o evento `done` que fixa o texto final.
- Sem rota nova, sem dependência nova, sem migração.

## Non-goals

- **Mudar o formato do plano** para declarar `ids` de tema por módulo. Cumpriria
  a promessa antiga ao pé da letra, mas muda o documento entregue e o que as
  Etapas 4 e 5 leem. Change própria, se valer.
- **Mais de uma nova tentativa.** Duas omissões seguidas do mesmo tema indicam
  problema no tema ou no escopo do curso, não falta de insistência — e cada
  tentativa custa uma chamada.
- **Provar que o plano *ensina* o tema.** A conferência prova que o nome aparece.
  É a mesma garantia mecânica que a verificação de completude dá a uma seção de
  aula: barata e capaz de pegar a omissão inteira.
- **Conferir tópico órfão na consolidação** (`curadoria-temas`), promessa igual e
  igualmente não implementada. Aquela spec já foi corrigida para descrever o que o
  código faz; implementar a verificação é decisão separada.
