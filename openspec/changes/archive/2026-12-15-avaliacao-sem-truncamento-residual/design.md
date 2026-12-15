## Context

`full-content-evaluation` nasceu de uma correção: a avaliação lia um pedaço da
aula e dava nota ao curso inteiro. Virou capability própria, com teste estático
varrendo o `server.js` atrás de `truncate(` e de `.slice(0, NNN)` nas rotas e
funções de avaliação, mais uma asserção de que `function truncate(` não existe
mais no servidor.

`quality-certification` ficou para trás, ainda exigindo o corte em 1.500
caracteres. E `skills.js` ficou com `truncateAula`, a função que cumpria aquele
requisito — sem nenhuma chamada, e fora do alcance da varredura.

## Goals / Non-Goals

**Goals**
- Nenhuma capability pedindo corte por caracteres na avaliação.
- Nenhum caminho para reintroduzi-lo sem o teste acusar.

**Non-Goals**
- Mudar a forma de avaliar.
- Melhorar a mensagem de recusa para nomear as etapas que faltam.

## Decisions

### Apagar, não deixar depreciada

`truncateAula` não é exportada e não é chamada por nada — conferido por varredura
no repositório inteiro. Uma função morta que cumpre um requisito revogado é um
convite: quem precisar cortar texto a encontra pronta, com o limite "oficial" de
1.500 já embutido, e o teste estático de hoje não veria a chamada se ela
acontecesse dentro de uma skill.

### A varredura passa a cobrir os dois arquivos

O teste lia só o `server.js` porque as rotas de avaliação vivem lá. Mas o prompt
é montado nas skills, e é lá que um corte entraria com mais naturalidade — foi
exatamente onde a função sobreviveu. Estender a varredura é uma linha e fecha o
caminho.

### A mensagem real entra na spec como ela é

`quality-certification` prometia "mensagem indicando quais etapas ainda precisam
ser concluídas". O código diz "Conclua ao menos a Etapa 5 antes de gerar o
relatório de qualidade." — que é verdade e é suficiente, porque a Etapa 5 é a
única pré-condição da rota. A spec passa a citar a mensagem exata; melhorar a
mensagem seria mudar comportamento, e não é o que esta change faz.

Escrever a mensagem exata na spec não é detalhe: foi a divergência entre o texto
prometido e o texto real que deixou quatro capabilities descrevendo recusas que o
sistema não dá.

## Risks / Trade-offs

- **Apagar função é irreversível fora do git.** Ela está no histórico, e o
  requisito que a justificava sai junto.
- **A varredura estática pega o nome, não a intenção.** Um corte escrito de outro
  jeito (`substring`, fatia calculada) passaria. É o limite de qualquer teste
  estático; a asserção `.slice(0, NNN)` cobre a forma mais provável.

## Migration Plan

Não há. Nenhum comportamento muda: a função já não era chamada.
