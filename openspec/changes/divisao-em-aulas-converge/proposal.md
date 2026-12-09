## Why

A Etapa 4 não consegue dividir um curso de 20 aulas em 20 aulas. O log de uma
execução real mostra as três tentativas: **21 → 18 → 21**. Não é uma
aproximação que erra por pouco; é um passeio aleatório, e a terceira tentativa
— já com a correção aplicada duas vezes — terminou no mesmo número da primeira.

A causa está na retentativa que a change `aulas-cabem-na-carga-horaria`
introduziu. `planLessons()` chama a skill com um **número** (`correcao: 21`) e
nada mais: o modelo nunca recebe a divisão que ele próprio produziu, e cada
tentativa é uma chamada independente, sem histórico de mensagens. A instrução
"CONSOLIDE: redistribua e funda tópicos afins" é, nessas condições,
**impossível de executar** — não existe lista para fundir. O modelo refaz as 20
aulas do zero e cai onde cair.

Some-se a isso que o bloco de correção manda `CONSOLIDE` **sempre**, qualquer
que seja o sinal do erro. Quando a tentativa 2 devolveu 18 (faltando duas), a
tentativa 3 foi instruída a fundir ainda mais. É o mesmo defeito de direção já
corrigido no painel da Etapa 4 e no spec, sobrevivendo no prompt — onde causa
dano de verdade.

E a divisão roda em `modeloEconomia()` (`gpt-4o-mini`), cuja fraqueza clássica é
justamente produzir um array com exatamente N itens.

Por fim: 21 para 20 é **uma** aula de fragmentação, e mesmo assim a etapa para e
manda o usuário retirar um tema na Etapa 2.5 — com 8 temas aprovados para 20
aulas, onde não sobra tema nenhum.

Registro o que a change anterior não quebrou: antes dela o sistema também não
dividia em 20 — devolvia 21 ou 22 e aceitava como sucesso. Ela não criou o
defeito, parou de escondê-lo. Mas prometeu uma retentativa que converge, e a
retentativa não converge.

## What Changes

- A retentativa passa a receber a **divisão anterior**, não só a contagem: a
  correção vira uma edição delimitada em vez de uma rederivação completa.
- A instrução de correção passa a seguir o **sinal** do erro: fundir N pares
  quando sobra, desdobrar N aulas quando falta. Sai a frase condicional sobre
  fragmentação, que contradizia o imperativo anterior.
- Papel de modelo novo, `divisao`, com `OPENAI_DIVISAO_MODEL` e padrão no modelo
  de pesquisa. Uma chamada por curso, de saída curta.
- Rede de segurança: sobrando até 2 aulas depois de todas as tentativas, o
  servidor funde aulas adjacentes do mesmo módulo, anuncia quais fundiu e segue.
  Faltando aulas, nunca funde — não se inventa conteúdo.
- `planLessons()` passa a guardar a **melhor** tentativa, não a última.

## Capabilities

### New Capabilities

Nenhuma.

### Modified Capabilities

- `content-generation`: o requisito da quantidade passa a exigir que a
  retentativa receba a divisão anterior e instrução no sentido do erro;
  requisito novo para a reconciliação determinística e seu limite.
- `model-configuration`: o papel `divisao` e a variável `OPENAI_DIVISAO_MODEL`.

## Non-goals

- Reestruturar a divisão para alocar aulas por módulo com verificação
  aritmética no servidor. É o caminho se a divergência continuar passando da
  tolerância, mas é mudança maior e não se justifica antes de medir o efeito
  desta.
- Rever a regra de alvo exato. 19 ou 21 para um curso de 20 continua
  divergência: não fecha a carga horária contratada.
- Mexer no teto de tentativas, que segue em 3 (`PLANO_AULA_MAX_TENTATIVAS`).
- Reconciliar quando faltam aulas. Fundir preserva conteúdo; desdobrar exigiria
  inventá-lo, e quem decide acrescentar escopo é o usuário na Etapa 2.5.

## Impact

- `skills.js` — `planLessonsSkill`.
- `config/modelos.js`, `config/modelos-capacidades.json` — papel `divisao`.
- `server.js` — `planLessons()` e a reconciliação.
- `public/orcamento.js` — rótulo do papel novo no seletor de modelos.
- `.env.example` — `OPENAI_DIVISAO_MODEL`, `PLANO_AULA_TOLERANCIA_FUSAO`.
- `tests/unit/divisao-em-aulas.test.js` afirma hoje o `CONSOLIDE` incondicional
  que está saindo: será reescrito.
