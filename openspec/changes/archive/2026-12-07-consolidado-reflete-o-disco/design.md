## O princípio comum aos dois defeitos

`sess.conteudo` é um **derivado** de `conteudoPorAula`, que por sua vez é um
derivado dos `.txt` em disco. Os dois bugs nascem de tratá-lo como fonte: um o
sobrescreve com dado parcial, o outro esquece de recalculá-lo.

A regra que esta change estabelece: **toda operação que altera uma aula
reconstrói o consolidado a partir das aulas, e nenhuma operação interrompida
substitui o consolidado por um subconjunto dele.**

## Decisão: não sobrescrever, em vez de restaurar depois

Para a desconexão havia duas saídas: deixar o código sobrescrever e depois
reconstruir do disco, ou simplesmente não sobrescrever quando a execução foi
interrompida.

A segunda é melhor por não depender de o disco estar íntegro no momento da
recuperação — se a desconexão aconteceu junto de um erro de escrita, a
reconstrução traria o problema de volta. Não sobrescrever é a operação que não
pode falhar.

## Decisão: reconstruir no import, não no consumo

Para o import havia três saídas:

1. **Reconstruir no import** — ao gravar a aula, recalcular `sess.conteudo`.
2. **Reconstruir no consumo** — `finalizar-conteudo` e o export recalculariam
   antes de usar.
3. **Eliminar `sess.conteudo`** e sempre derivar dos itens.

A 3 é a mais correta estruturalmente e a mais cara: o campo é lido em vários
pontos e a change viraria um refactor. A 2 espalha a responsabilidade por todos
os consumidores, e o próximo consumidor novo vai esquecer. A 1 concentra num
lugar só — quem altera, reconstrói.

A 3 continua sendo o destino certo se alguém for mexer nessa área por outro
motivo. Vale registrar como dívida consciente, não como descuido.

## Atenção: o painel agregado da interface

A spec `stage-import` já determina, em *"Atualizar conteúdo exibido após
importação confirmada"*, que importar **uma** aula não sobrescreve o painel
agregado na tela com o texto daquela aula.

Isso é a interface, e continua valendo. O que esta change muda é o **estado do
servidor** (`sess.conteudo`), não o que a tela exibe. São coisas diferentes com
nomes parecidos, e confundi-las reintroduziria o bug que aquele cenário
descreve.

## Risco do 012 e como contê-lo

Reconstruir o consolidado toca o estado que alimenta o entregável final. Se a
reconstrução montar as aulas em ordem errada, ou perder o separador entre elas,
o resultado é um `.docx` corrompido — pior que o bug original, porque silencioso.

O teste precisa comparar o consolidado reconstruído com o esperado **aula a
aula**, não só verificar que o texto importado aparece em algum lugar. Um teste
que só procura a substring passa mesmo com a ordem trocada.

## Por que isto é mais fácil depois da change da suíte

A change `suite-no-modo-de-producao` faz a suíte exercitar o caminho `secoes`,
que é o que produção usa. Sem ela, o teste de reconstrução do consolidado prova
o comportamento do modo legado — onde a estrutura do texto por aula é diferente.
Não é bloqueante, mas o teste vale bem mais depois.
