## Context

`planLessons()` monta cada tentativa com `skills.planLessonsSkill({ ..., numAulas,
correcao })` e chama `chamarOpenAI('chat', ...)` com
`response_format: { type: 'json_object' }` — JSON livre, sem schema. Não há
histórico de mensagens entre tentativas: cada chamada leva `system` + `user` e
nada mais. `correcao` é um inteiro.

O modelo efetivo não é o que a skill declara. `chamarOpenAI` reescreve:
`governanca.modeloPara(sess, nome, params.model)`, e `papelDaChamada()` resolve
`plano-aula.dividir` para o papel `resumos`, porque é o `return` final do
encadeamento. `resolverModelo('resumos', { original })` devolve `original` — o
modelo da skill — **a menos** que `OPENAI_SUMMARY_MODEL` esteja definida.

`fundamentacao.js` já tem `agruparModulos(aulas)`, que agrupa aulas por módulo
preservando os índices, e uma similaridade de Jaccard entre textos.

## Goals / Non-Goals

**Goals:**
- A retentativa converge: cada tentativa parte da anterior, não do zero.
- A instrução de correção nunca empurra para o lado errado.
- Um erro de uma ou duas aulas não bloqueia o usuário.
- O usuário continua vendo e controlando o que o sistema fez.

**Non-Goals:**
- Garantir a contagem por construção (alocação por módulo verificada).
- Inventar conteúdo para preencher aulas que faltam.
- Trazer a divisão para os perfis de custo Econômico/Padrão/Premium.

## Decisions

**1. A divisão anterior vai no prompt, compacta.**
Uma linha por aula, `N. Título [módulo]`, sem objetivos. Os objetivos são o
grosso do payload e não são necessários para decidir o que fundir ou desdobrar;
o título e o módulo são. Mantém o prompt curto numa chamada que já carrega o
plano de ensino inteiro.

Sem a lista, "funda tópicos afins" é uma ordem sem objeto. Com ela, a tarefa
vira copiar 19 linhas e alterar 2 — que modelos pequenos fazem bem, e que é
verificável pela contagem.

**2. A direção é calculada, não narrada.**
`N = |correcao − numAulas|` na skill, e só uma das duas instruções entra no
prompt. A versão atual descreve a condição dentro do texto (`Se X > Y, o
excesso é de fragmentação`) logo depois de um `CONSOLIDE` imperativo — o modelo
lê a ordem, não a condição. Instrução condicional em prosa é instrução que o
modelo pode ignorar; instrução escolhida em código, não.

A proibição de remover conteúdo continua nas duas direções: ela existe porque o
caminho natural do modelo para baixar a contagem é descartar tema, e tema
aprovado na curadoria não sai daqui.

**3. Papel `divisao`, não troca do `model:` da skill.**
Trocar só a skill funciona hoje e **para de funcionar em silêncio** no dia em
que alguém definir `OPENAI_SUMMARY_MODEL`: `resolverModelo` passaria a devolver
o modelo de resumos para a divisão. Um papel próprio põe a decisão no lugar em
que o projeto já a guarda, e de quebra expõe a divisão no seletor de modelos por
papel — quem quiser baratear, baixa ali.

Padrão `MODEL_RESEARCH` (`gpt-4o`) e não o econômico: produzir exatamente N
itens é a fraqueza do mini, e esta é uma chamada por curso com saída de ~20
linhas. Exigência de capacidade: `saida_estruturada`, porque a resposta é JSON.

**4. A reconciliação é último recurso, assimétrica e anunciada.**
Só depois de esgotadas as tentativas, só quando **sobram** aulas, e só até
`PLANO_AULA_TOLERANCIA_FUSAO` (padrão 2). Funde o par adjacente **do mesmo
módulo** com maior similaridade de Jaccard entre títulos e objetivos — o par
mais parecido é o que menos perde ao virar uma aula só. Título `"A e B"`,
objetivos unidos com `; `, módulo preservado. Emite `warning` nomeando as aulas.

A assimetria tem razão: fundir redistribui conteúdo que já existe; desdobrar
exigiria inventar conteúdo que ninguém pediu. Faltando aulas, o painel manda
acrescentar tema — que é a decisão do usuário.

> Isto revê uma decisão de 09/12/2026, quando descartei fundir no servidor com o
> argumento de que "a contagem ficaria certa com o conteúdo errado". O argumento
> valia para uma fusão silenciosa e irrestrita, aplicada a qualquer diferença.
> Esta é limitada a 2, restrita a aulas adjacentes do mesmo módulo, sem perda de
> conteúdo e visível na tela. O usuário continua podendo refazer.

**5. Melhor tentativa, não a última.**
`aulas` é sobrescrito a cada tentativa, então vale a última. Com 21 → 18 → 21 dá
no mesmo; com 21 → 18 o sistema reportaria 18 e a reconciliação — que só atua
sobre excesso — nem teria chance. Guarda-se a de menor `|diff|`, desempatando
pela que sobra, porque essa é reconciliável.

## Risks / Trade-offs

**A fusão produz um título composto.** `"Rotas e Views e Templates Jinja2"` lê
mal. É o preço de não bloquear por uma aula, acontece no máximo duas vezes, está
anunciado na tela e o usuário pode refazer a Etapa 4. Preferível a travar o
curso inteiro.

**O modelo melhor custa mais.** Uma chamada por curso, saída de ~20 linhas: na
ordem de centavos. E o custo atual do defeito é maior — cada divergência hoje
custa três chamadas de divisão e nenhum resultado.

**Um papel novo aparece no seletor de modelos.** Superfície a mais na tela de
orçamento. É coerente com o que já existe ali e dá controle sobre o custo que a
decisão anterior introduz.

**A divisão anterior aumenta o prompt.** ~20 linhas curtas contra um plano de
ensino inteiro que já vai no mesmo pedido: ruído no total.
