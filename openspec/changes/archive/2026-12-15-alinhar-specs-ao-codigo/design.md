## Context

Esta é a quinta de seis changes que fecham as contradições listadas no manual de
regras de negócio. As quatro anteriores mexeram em código; esta não mexe em nada:
é a parte em que o código está certo e a spec está velha.

A auditoria de 14/12 já tinha mostrado por que isso acontece: a spec principal
fica atrás da implementação até alguém sincronizar o delta. Quando a mudança sai
sem delta — ou com delta que não cobre o requisito vizinho — o texto antigo fica.

## Goals / Non-Goals

**Goals**
- Nenhuma capability descrevendo parâmetro, mensagem ou fluxo que não existe.
- Nenhuma capability se contradizendo internamente.
- Toda regra viva com pelo menos uma spec que a descreva.

**Non-Goals**
- Mudar comportamento.
- Melhorar mensagens.
- A validação de pasta de projeto.

## Decisions

### Remover requisito é perder regra junto, a menos que se olhe

Dois requisitos que saem carregavam, além do parâmetro morto, uma regra viva:

`improvement-application-cycle` "Limite de tokens na geração via web search" era o
**único** lugar em todas as capabilities a dizer para onde vai um evento
`{ type: 'warning' }`. Há vinte emissores no servidor e um renderizador no
cliente — incluindo os avisos de meta desalinhada, de dimensionamento mudado e de
tema fora do plano de ensino, todos de dezembro. Apagar o requisito inteiro
deixaria esse código sem spec nenhuma. A regra vira requisito próprio.

`content-generation` "Pausa entre chamadas sequenciais" tinha o número errado
(4 s fixos), não a ideia errada: o sistema **pausa** entre aulas, por
`CONTEUDO_PAUSA_MS`, padrão 2 s, requisito de `correcoes-aulas-delay`. O delta
remete a essa capability, e `rate-limit-handling` passa a distinguir a pausa fixa
que saiu da configurável que ficou — senão a próxima leitura conclui que qualquer
pausa é proibida e tira a que funciona.

### A mensagem entra verbatim

Cada recusa passa a citar a mensagem exata do código. Foi a distância entre o
texto prometido e o texto real que deixou quatro capabilities descrevendo recusas
que o sistema não dá: `400 { error: '...' }` quando a rota responde 200 com evento
`error`, porque `EventSource` não lê corpo de resposta não-200.

### Cenário duplicado sai do requisito que foi substituído

"Nível com peso alto declarado no system prompt" e "Mesmo curso, níveis
diferentes, saídas diferentes" estavam **literalmente** nos dois requisitos de
nível. O que fica é "Nível do curso como fator de peso alto", que os reescreveu —
e a cópia antiga ainda dizia que o nível é "subordinado apenas à Metodologia
Pedagógica", a frase que `hierarquia-objetivos-metodologia` corrigiu por dar à
metodologia autoridade sobre o assunto.

Remover só um dos dois cenários duplicados, como o plano original previa,
deixaria o outro par de pé.

### `pastaSaida` não é corrigido: é desmentido

`ppc-export` condiciona o destino do PPC a `pastaSaida` "se estiver definida".
Varri o repositório: o campo não existe na configuração, na sessão, no
`projeto.json`, em lugar nenhum. Não é um campo que deixou de ser usado — nunca
existiu. O PPC sempre foi gravado por `persistStage`, como todas as etapas. A
spec passa a dizer isso e a negar o campo pelo nome, para que ninguém o
implemente achando que está consertando uma regressão.

### Um limiar de cobertura, não dois

`test-verification-baseline` tinha 40% num requisito e 60/70% em outro, os dois no
presente. O `jest.config.js` diz 70. Fica um requisito só, com o valor do arquivo,
e uma frase dizendo que é o arquivo que manda — os degraus de 40% e 60% eram
etapas de um plano concluído, não exigências concorrentes.

## Risks / Trade-offs

- **Spec só documenta; não trava.** Nada aqui vira teste, então nada impede o
  descompasso de voltar. O que reduz o risco é o hábito de sincronizar o delta na
  mesma change — não este texto.
- **Mensagem verbatim envelhece.** Mudar a mensagem no código passa a exigir
  mudar a spec. É o preço de ter uma spec verificável; a alternativa foi o que
  produziu estas dez divergências.

## Migration Plan

Nenhuma. Nada em execução muda.
