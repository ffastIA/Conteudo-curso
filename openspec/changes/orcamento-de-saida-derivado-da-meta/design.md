> Esta change não tem plano em `plans/` — nasceu de uma conversa depois da
> auditoria de 2026-12-07. Por isso este documento carrega o diagnóstico inteiro:
> é o único lugar onde um executor sem contexto o encontra.

## A conta

```
maxTokens = min( TETO_DO_MODELO, ceil( metaPalavras × TOKENS_POR_PALAVRA × MARGEM ) )
```

`TOKENS_POR_PALAVRA ≈ 1,8` (português mais a sobrecarga de Markdown: cabeçalhos,
marcadores, cercas de código). `MARGEM = 1,25`. Efetivo: ~2,25 tokens por palavra
pedida.

Corrige nos dois sentidos:

- Seção de 600 palavras: ~1.350 tokens em vez de 4.000. O teto passa a limitar o
  pior caso de verdade, em vez de ser folga inerte.
- Seção de 2.160 palavras: ~4.860 em vez de 4.000. **Deixa de truncar.**

**Não é economia.** A cobrança é pelos tokens de saída efetivamente gerados, não
pelo `max_tokens` reservado. Baixar o teto da seção pequena não reduz fatura. O
ganho é o truncamento.

## A prova de que fecha, e por que ela precisa ser protegida

`estimarMetaPalavrasAula` limita a aula a 6.000 palavras e
`distribuirMetaPalavras` apenas reparte — nunca aumenta. Logo nenhuma seção pede
mais de 6.000 palavras:

```
6.000 × 1,8 × 1,25 = 13.500 tokens  <  16.000 (teto do gpt-4o-mini)
```

Qualquer orçamento derivado da Etapa 5 cabe. Subdividir seção é desnecessário.

**Mas essa prova está desprotegida hoje.** O `6.000` é literal solto dentro de
`Math.min(6000, ...)` em `conteudo-secoes.js:157`, ao lado de `800` e `30`. O
`16.000` é `MAX_TOKENS_AULA` em `server.js:397`. Dois números independentes, em
arquivos diferentes, que não se conhecem. Trocar 6.000 por 8.000 — mudança de
produto plausível — faria `8.000 × 2,25 = 18.000 > 16.000`, e o truncamento
voltaria **em silêncio**.

## Decisão: parâmetro, não `process.env` no módulo puro

`conteudo-secoes.js` declara no próprio `@module`: *"Funções puras… Sem I/O e sem
chamadas à OpenAI — tudo testável de forma isolada"*, e cumpre (zero `require`,
zero `process.env`). Ler ambiente ali quebraria o contrato e tornaria os testes
dependentes de ordem de execução.

Então os literais viram **constantes nomeadas e parâmetros opcionais**:
`estimarMetaPalavrasAula({ duracao, nivel, metaMax, palavrasPorMinuto })`. O
`server.js`, que já lê `.env`, lê e repassa. Há **um único chamador**
(`server.js:4526`).

## Decisão: `Math.min` em vez de asserção

```js
const pedido  = Number(process.env.META_PALAVRAS_MAX) || META_PALAVRAS_MAX;
const metaMax = Math.min(pedido, palavrasQueCabem(tetoDoModelo, fator, margem));
if (metaMax < pedido) logger.warn(`[conteudo] META_PALAVRAS_MAX=${pedido} não cabe no teto de saída; usando ${metaMax}.`);
```

Com os valores atuais, `palavrasQueCabem(16.000) = 7.111`. O padrão de 6.000 fica
abaixo — **nada muda hoje**. Configurar acima de 7.111 passa a ser limitado com
aviso, em vez de aceito e truncado.

Três opções foram consideradas:

| | Hardcoded + teste | `.env` lido no módulo | **Parâmetro + `Math.min`** |
|---|---|---|---|
| Configurável | não | sim | **sim** |
| Módulo continua puro | sim | **não** | **sim** |
| Garantia | assertada | perdida | **estrutural** |

A asserção detecta a violação *depois* que alguém a comete. O `Math.min` torna a
violação **impossível**, qualquer que seja o conteúdo do `.env`. O teste
permanece, como rede, não como única proteção.

**Nota sobre qual botão é qual**: `META_PALAVRAS_MAX` só age em aulas acima de
~200 min (6.000 ÷ 30). Quem quiser aulas maiores em geral precisa de
`PALAVRAS_POR_MINUTO` ou da duração no formulário. O `.env.example` tem de dizer
isso, senão alguém mexe no botão errado.

## Decisão: condicionar a escapatória da Etapa 6, não removê-la

A regra 4 de `aplicarMelhoriasSkill` autoriza reescrever a aula inteira "se a
melhoria for estrutural". Uma aula de 6.000 palavras reescrita com expansão passa
de 16.000 tokens — não há orçamento que caiba.

Remover a escapatória tornaria melhorias estruturais impossíveis. A correção é
**condicioná-la**: o servidor calcula antes da chamada, com `contarPalavras` do
texto atual, se a aula inteira caberia. Se couber, o prompt mantém a regra 4; se
não couber, o prompt é montado sem ela. A decisão é determinística, testável, e o
modelo nunca recebe permissão para produzir algo que não cabe.

Isso entra como **requisito novo**, não como modificação de
*"Aplicação de melhorias como patch por seção, com fallback de reescrita
integral"* — aquele requisito descreve **como** o patch funciona; este descreve
**quando** o fallback é oferecido. Concerns distintos, e modificar aquele
exigiria reproduzir seus 12 cenários sem necessidade.

## Decisão: a Etapa 4 declara tamanho, medido antes

O prompt de `planoAulaSkill` termina listando o que incluir — "objetivos,
pré-requisitos, sequência didática com tempos, atividades, recursos e avaliação"
— e nunca diz quanto. Só o adjetivo "detalhado", que não é número. Sem meta, a
fórmula não tem entrada.

A correção é declarar uma, **medindo antes**: contar as palavras dos
`scr/plano_aula*.txt` já gerados, tomar o percentil alto e declarar esse valor.
O número descreve o que já acontece em vez de impor algo novo. Declarar "máximo
900" quando os planos saem com 1.200 encurtaria os planos de aula — mudança de
produto disfarçada de ajuste técnico.

**Ressalva honesta**: 8.000 tokens dão ~4.400 palavras para o plano de *uma*
aula. Para um documento de sete seções sobre uma aula só, é folgado — o
truncamento ali é provavelmente raro. O ganho na Etapa 4 **não é mais espaço**; é
tornar verificável uma folga que hoje só se presume.

## Calibração: o fator sai de dados

`1,8 token/palavra` é ponto de partida. O projeto já grava `usage` por chamada em
`scr/geracao_log.json`, e `orcamento.js` já tem o conceito de calibração da
estimativa com uso real. O fator deve ser derivado do mesmo jeito: tokens de
saída reais ÷ palavras geradas, sobre a linha de base em `docs/baseline/`. Fator
medido acima do configurado é aviso, não falha silenciosa.

## O que é garantido e o que não é

**Garantido:**
1. O orçamento de toda chamada excede o tamanho pedido pela margem documentada.
2. Nenhuma chamada é emitida com orçamento acima do teto do modelo.
3. Quando o pedido não cabe, o sistema limita **antes** de chamar, e avisa.
4. Nenhum valor de `.env` consegue produzir pedido que não caiba.

**Não garantido, e precisa estar dito:** nenhum sistema força um modelo de
linguagem a parar no limite pedido. O que fecha o ciclo são as outras camadas: a
verificação mecânica (`caudaAberta`, `blocoDeCodigoAberto`,
`verificacaoMecanica`) detecta o corte, e a change
`conteudo-parcial-nunca-vira-entregavel` garante que nada truncado seja aceito
como definitivo.

**Por isso esta change vem depois daquela.** Ela mexe no `max_tokens` de todas as
chamadas de geração; um erro de calibração aqui precisa aparecer como aviso e
`.partial`, não como plano de aula cortado gravado como oficial. Rede antes do
salto.
