## O erro de fundo: amostra tratada como censo

`textSimilarity` responde "quão parecidos são estes dois começos de texto". O
ciclo de melhorias faz com ela a pergunta "este documento mudou?". As duas
perguntas coincidem em textos curtos e divergem exatamente nos longos — que são
os que importam.

Esse é o mesmo erro que o gap **G11** já corrigiu para a revisão e o score: a
avaliação lia texto truncado e concluía sobre a aula inteira. A correção lá foi
ler tudo, com map-reduce quando não coubesse. Aqui o conserto é mais simples,
porque comparar não custa chamada de API.

## Decisão: parâmetro com padrão, não mudança de comportamento global

`textSimilarity` ganha limite configurável, **com o padrão nos 120 atuais**.
Nenhum chamador muda sem ser tocado explicitamente.

A alternativa — trocar o padrão para "texto inteiro" e deixar os chamadores
pedirem truncagem — é mais limpa no papel e pior na prática: mudaria em silêncio
o comportamento da detecção de aulas duplicadas, que é outro assunto, com outro
limiar calibrado (`LIMIAR_SECAO_SUSPEITA = 0.85`) e outra tolerância a falso
positivo.

Quem muda, declara. É a mesma disciplina da change `suite-no-modo-de-producao`.

## Decisão: por que o limiar de 90% não muda aqui

Tentador: se a medida estava inflada, o limiar calibrado sobre ela também está.

Mas mexer nos dois ao mesmo tempo torna impossível saber qual efeito veio de
qual. A medida passa a ser honesta primeiro; se depois disso o limiar disparar
demais ou de menos, isso aparece nos dados de `meta.json` e vira decisão
informada.

O comentário em `server.js` registra uma observação empírica — reescrita genuína
medindo 0,431, corrupção medindo 0,7–1,0 — que foi feita **com a medida
truncada**. Essa calibração precisa ser relida depois desta change, e vale
anotar isso onde a constante vive.

## Risco: a mudança afeta decisões automáticas

A similaridade não é só relatório. Ela alimenta o aviso de convergência no
upload e pode influenciar a governança de ciclos. Elevar a precisão da medida
muda **quais** aulas disparam o aviso — provavelmente para menos, já que a
medida inflada produzia falso "não mudou".

Isso é a correção funcionando. Mas significa que o teste de integração precisa
cobrir os dois lados: aula genuinamente pouco alterada continua avisando, e aula
reescrita com introdução intacta **deixa** de avisar.

## Por que a suíte precisa estar no modo certo antes

No modo `unico` a aula é gerada numa passada e o texto tem estrutura diferente
da produzida por seções. Um teste que monte "aula com introdução igual e corpo
reescrito" no modo legado não reproduz o caso real — e pode passar por acidente,
provando nada.

Daí a dependência de `suite-no-modo-de-producao`, e daí a primeira tarefa ser
verificá-la e **parar** se não estiver satisfeita.
