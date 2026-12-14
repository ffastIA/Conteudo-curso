# Design

## A separação de autoridade

Duas perguntas diferentes são decididas hoje pelo mesmo bloco de prompt:

| Pergunta | Quem deve decidir | Quem decide hoje |
|---|---|---|
| O que o curso ensina | objetivos + temas aprovados | metodologia, por declaração de precedência |
| Como ensina: sequência, atividades, avaliação, formato | metodologia + nível + modalidade | metodologia |

A segunda linha está certa. A primeira é o defeito, e ele é **declarativo**:
`NIVEL_PESO_ALTO` diz "subordinado apenas à Metodologia Pedagógica" sem
qualificar a dimensão, e `pedagCtxBlock` entrega o texto da metodologia sem
dizer para que serve. Nada no prompt informa ao modelo que a metodologia é
contexto de uso e não pauta de conteúdo.

Por isso o conserto começa pela declaração, não pela curadoria. Mexer só na
Etapa 2.5 trataria o sintoma onde ele foi visto e deixaria a mesma inversão
operando na ementa, no plano de ensino, no plano de aula e nas seções da aula —
os cinco lugares onde o conteúdo é efetivamente escolhido.

## Um ponto de mudança, dezoito prompts

A frase de enquadramento entra em `pedagCtxBlock`, que tem 18 chamadas em
`skills.js`. Alternativas descartadas:

- **Frase no `system` de cada skill**: 18 edições, 18 oportunidades de
  divergência, e a próxima skill nasce sem ela.
- **Remover a metodologia dos prompts de seleção de conteúdo**: viola a regra do
  CLAUDE.md de que toda etapa geradora injeta o contexto pedagógico via
  `pedagCtxBlock(...)`, e estaria errada no mérito — o tipo de exemplo que serve
  a uma metodologia ativa não é o que serve a uma expositiva. A metodologia
  **deve** influenciar o conteúdo; o que ela não deve fazer é escolher o assunto.

A frase fica no `user`, junto ao bloco que ela qualifica, e não no `system`: é
aquele bloco específico que precisa de legenda, e legenda longe do conteúdo
legendado é o que produziu o problema.

## O que a metodologia continua governando

Explicitar isso é parte do desenho, para que a mudança não seja lida como
"a metodologia importa menos":

- a sequência didática e a progressão entre aulas;
- o tipo de atividade, exemplo e recurso;
- a forma de avaliação;
- o formato da aula (expositiva, problema, projeto, invertida);
- a precedência sobre as diretrizes genéricas de modalidade, que
  `pedagogical-methodology` já define e esta mudança não toca.

O que ela deixa de fazer é decidir **qual assunto** entra no curso.

## A ementa não pode excluir um tema aprovado

`planoEnsinoSkill` hoje instrui "não contradiga nem amplie o escopo definido"
pela ementa e "não introduza temas que fujam da ementa". A ementa é gerada na
Etapa 1 pelo mesmo prompt enviesado — então, se ela pendeu para metodologia, a
Etapa 3 recebe ordem de não sair de lá.

Sob a hierarquia, a ementa é a **expressão formal** dos objetivos, não uma
autoridade paralela: ela segue valendo contra invenção de escopo, mas não pode
ser usada para excluir um tema que a curadoria aprovou. O bloco de temas
aprovados já diz "DEVEM aparecer em ao menos um módulo"; falta dizer o que vence
no conflito.

## De onde a consulta tira o assunto

As quatro consultas de pesquisa derivam o assunto do **nome do curso**, e só a
`c_obj` usa os objetivos. O nome é um campo de identificação: nada obriga que
descreva o conteúdo, e na prática ele carrega rótulo de trabalho, data, versão.
Interpolar esse campo numa busca web é pedir ao modelo que adivinhe o curso a
partir do seu título — e, quando não há o que adivinhar, ele preenche o vazio
com a associação mais próxima do rótulo. Foi o que a medição mostrou: quatro
consultas sobre a especialidade que a palavra do rótulo sugere, nenhuma sobre o
curso.

Os objetivos são o único campo em que o assunto está escrito por extenso, em
frases que o usuário redigiu para dizer o que o aluno vai aprender. É de lá que
o assunto das consultas de conteúdo passa a sair. O nome continua no prompt como
identificação, e ementa, público e nível seguem como contexto — o que muda é
quem define o **tema** da busca.

Isso também torna o conserto independente de qualidade de preenchimento: um
nome ruim deixa de contaminar o corpus inteiro.

## Extrair os temas dos objetivos exige uma chamada ao modelo

A primeira versão deste desenho dividia os objetivos mecanicamente — por linha,
`;`, marcador e numeração — para não gastar uma chamada. O objetivo real que
motivou esta mudança derruba essa escolha: duas frases de prosa corrida, os dois
temas centrais separados por um "e" no meio da primeira. A divisão mecânica não
encontra nada ali e cai no fallback de uma consulta com o texto inteiro, que é
exatamente o comportamento de hoje. A correção não corrigiria o caso que a
motivou.

Então entra uma chamada ao **modelo de economia**, e ela faz dois trabalhos de
uma vez:

1. **extrair os temas de conteúdo** declarados nos objetivos, já separados;
2. **comparar nome e público-alvo com esses temas** e apontar divergência.

Juntar as duas é o que torna a checagem de coerência barata: ela não custa uma
chamada adicional, custa dois campos a mais na resposta de uma chamada que
precisava existir. A alternativa — comparar campos por heurística de palavras —
não distingue "outro assunto" de "mesmo assunto com outras palavras", que é
justamente a decisão difícil.

O teto (`CURADORIA_MAX_CONSULTAS_OBJETIVOS`, padrão 4) permanece: o campo é
texto livre, e quinze objetivos virariam quinze buscas web numa etapa que não se
anuncia como caro. Acima do teto, os temas restantes são agrupados na última
consulta.

## A divergência para a etapa, em vez de ser descoberta depois

Detectada divergência entre nome ou público e os objetivos, a Etapa 2 não
dispara as buscas: mostra o conflito campo a campo e espera confirmação. Duas
razões para parar em vez de avisar e seguir:

- **O gasto é irreversível.** De quatro a seis buscas web pagas produzem um
  corpus que será a base da curadoria, do plano de ensino e de todo o conteúdo.
  Avisar depois de gastar transfere ao usuário um prejuízo que o aviso existia
  para evitar.
- **O erro é silencioso.** Um corpus sobre outro assunto não parece defeito: a
  tela mostra temas plausíveis, com fontes reais. Sem o aviso, o usuário só
  descobre lendo o catálogo e reconhecendo que aquilo não é o curso dele.

Confirmar segue em frente com os campos como estão — a divergência pode ser
intencional (um curso de didática para uma área técnica tem, legitimamente, nome
e objetivos de assuntos diferentes). O aviso informa; não decide.

## O eixo separa conteúdo de didática

Todas as outras peças dependem de uma distinção que hoje não existe em nenhum
lugar do sistema: **uma consulta pergunta sobre o assunto do curso ou sobre como
ensiná-lo?** Sem ela, não há como calcular frequência honesta, não há como
instruir a extração e não há como classificar um tema.

Por isso o eixo é declarado no planejamento, onde a intenção da consulta é
conhecida por construção, e não inferido depois por palavra-chave no texto do
resultado. Inferir seria adivinhar justamente o que já se sabia.

| Consulta | Eixo | Por quê |
|---|---|---|
| `c1` mercado e tendências | conteudo | o que existe na área |
| `c2` ferramentas e documentação | conteudo | o que o aluno vai usar |
| `c3` referências didáticas | didatica | pergunta como ensinar |
| `c4` certificações | conteudo | o que se exige do profissional |
| `c5` referências educacionais | didatica | pergunta boas práticas pedagógicas |
| `c_objN` temas dos objetivos | conteudo | o que o curso declarou ensinar |
| `cc-*` complementar | conteudo | o usuário pediu o tema |

As consultas de didática **continuam existindo**: material de referência para o
instrutor é legítimo, e o PPC e o relatório pedagógico consomem isso. O que
muda é que elas deixam de disputar a curadoria do **conteúdo** do curso.

## A frequência precisa de um denominador honesto

Hoje `frequencia` é "fração de consultas em que apareceu", com o total incluindo
as consultas de didática. A medição mostrou que isso não derruba os temas dos
objetivos — eles chegam com `frequencia` 1 pela regra obrigatória —, mas premia
o tema de didática: basta aparecer em duas das cinco consultas, e as duas
consultas que pedem didática por construção entregam isso sozinhas. Com corpus
e eixo corretos, a conta precisa medir presença **no assunto do curso**, não
insistência no conjunto.

A conta passa a ser:

```
frequencia = consultas de conteúdo que citam o tema / total de consultas de conteúdo
```

O total vai **explícito no prompt**, porque o modelo não tem como contá-lo de
forma confiável a partir do JSON e já erra esse tipo de agregação. Tema visto
apenas em consultas de didática recebe `frequencia: 0` e `eixo: 'didatica'` — e
`0` aqui quer dizer "nenhuma evidência no eixo de conteúdo", não "irrelevante".

## `sugerido`: três regras, em ordem

1. Tema citado nos objetivos → `sugerido: true`, `origem: 'objetivo'`. Sem
   exceção: foi o usuário que declarou o escopo do curso.
2. Tema de eixo conteúdo com `frequencia >= 0.4` → `sugerido: true`. É a regra
   de hoje, agora sobre o denominador certo.
3. Tema de eixo didática → `sugerido: false`, a não ser que os objetivos do
   curso tratem de ensino (formação de professores, didática, alfabetização
   docente). Nesse caso a regra 1 já o alcança pelos objetivos.

A regra 3 é a que corrige o sintoma relatado, e a 1 é a que garante que o
conserto não dependa de frequência nenhuma. A ordem importa: um tema que é dos
objetivos **e** aparece em consulta de didática continua sugerido.

Nada disso remove tema do catálogo. Um tema de didática segue listado,
desmarcado, com justificativa — o princípio declarado no spec é que nenhum tema
da pesquisa desapareça sem visibilidade.

## A metodologia fica no prompt, mas declarada como contexto

A tentação é tirar `pedagCtxBlock` das consultas de conteúdo. Duas razões para
não fazer:

- O CLAUDE.md determina que toda etapa geradora injete o contexto pedagógico via
  `pedagCtxBlock(...)`. É regra de projeto, não detalhe de implementação.
- A metodologia **deve** influenciar a pesquisa: o tipo de exemplo e de recurso
  que serve a uma metodologia ativa não é o mesmo que serve a uma expositiva.

O defeito não é a presença do bloco, é a ausência de enquadramento. O prompt
ganha uma frase que diz o que fazer com ele: a metodologia descreve **como** o
material será usado e não é assunto da pesquisa; a resposta deve tratar do tema
do curso. Instrução de enquadramento no `user`, junto ao bloco que ela
qualifica, e não no `system` — é o bloco específico que precisa de legenda.

## A extração passa a marcar o eixo do tópico

`extrairTopicosSkill` recebe `objetivos` e o `eixo` da consulta, e cada tópico
ganha `eixo` no `SCHEMA_TOPICOS`. Duas instruções:

- Extraia tópicos de **conteúdo**: o que o aluno aprende a fazer ou entender.
- Tópico sobre **como ensinar** (metodologia, didática, avaliação, formação
  docente) só quando os objetivos do curso tratarem disso; caso contrário,
  marque-o `eixo: 'didatica'` em vez de descartá-lo.

Marcar em vez de descartar é deliberado: a consolidação precisa dos tópicos de
didática para fundir sinônimos e para o spec continuar valendo — "todo tópico
extraído aparece em exatamente um tema consolidado". Descartar na extração
quebraria essa invariante e esconderia a decisão do usuário.

## Por que a origem precisa aparecer na tela

`origem: 'objetivo'` já é gravada hoje e a tela a mostra como "📄 pesquisa",
porque o rótulo só distingue `complementar` do resto. O usuário está sendo
privado da informação mais útil para decidir: *este tema veio do que eu mesmo
declarei*. O selo passa a ter três valores, e a coluna vira o lugar onde o
conserto é verificável a olho.

## O que não entra nesta mudança

- **Reordenar a tabela** por relevância. É mudança de interface com efeito
  colateral no filtro existente, e o selo de origem já resolve a leitura.
- **Peso por nível** na sugestão. O spec já trata níveis por filtro explícito do
  usuário; misturar os dois critérios tornaria `sugerido` opaco.
- **Reprocessar catálogos antigos.** Migração automática exigiria reclassificar
  temas sem saber de que consulta vieram — o `eixo` não existe nos achados
  gravados. O botão "Regenerar catálogo" já cobre o caso, por decisão do
  usuário.
