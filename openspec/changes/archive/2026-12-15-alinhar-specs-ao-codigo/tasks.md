## 1. Recusa de rota SSE descrita como ela é

- [x] 1.1 `plano-ensino-estruturado`: as duas recusas por catálogo viram evento `error` com a mensagem real
- [x] 1.2 `content-quality-review`: a recusa por pré-condição vira evento `error` com a mensagem real

## 2. Parâmetros que não existem mais

- [x] 2.1 `content-generation` REMOVED "Timeout em chamadas não-streaming de conteúdo com busca web" (`web_search_options` saiu do código)
- [x] 2.2 `improvement-application-cycle` REMOVED "Limite de tokens na geração via web search" (`max_tokens: 16000`)
- [x] 2.3 No delta, registrar que "Proteção contra persistência de respostas truncadas" passa a ser a única regra sobre texto cortado — a removida mandava salvar o parcial, a que fica proíbe

## 3. Pausas e retentativas

- [x] 3.1 `content-generation` REMOVED "Pausa entre chamadas sequenciais na geração de conteúdo por aula", remetendo a `correcoes-aulas-delay`
- [x] 3.2 `improvement-application-cycle` REMOVED "Resiliência a rate limit durante aplicação de melhorias" (`maxRetries: 6`), remetendo a `rate-limit-handling`
- [x] 3.3 `rate-limit-handling` MODIFIED: distinguir a pausa fixa de 4 s removida da configurável de `correcoes-aulas-delay` que ficou

## 4. Regras vivas preservadas no caminho

- [x] 4.1 `improvement-application-cycle` ADDED "Aviso de etapa chega ao usuário como linha âmbar no log" — única spec dos vinte emissores de `warning`
- [x] 4.2 Corrigir o texto: é linha no log da etapa, não banner abaixo do painel de progresso

## 5. Texto que o código já não produz

- [x] 5.1 `improvement-application-cycle` MODIFIED "Seção de scores": "aceita (modo estruturado — gate de score desativado)" no lugar de "forçada por [user]"
- [x] 5.2 No mesmo requisito, declarar que `[user]` segue reconhecido e removido do texto, sem ser a causa da aceitação

## 6. Contradições internas

- [x] 6.1 `sectioned-lesson-generation` MODIFIED: remover o cenário "Meta declarada como limite, não como alvo aproximado", que contradiz a faixa do próprio enunciado
- [x] 6.2 `cost-circuit-breaker` MODIFIED: "quatro gatilhos" → "cinco gatilhos"

## 7. Cenários duplicados

- [x] 7.1 `content-generation` MODIFIED "Diretrizes de nível governam a geração de todas as etapas": remover os **dois** cenários que o requisito "Nível do curso como fator de peso alto" já contém
- [x] 7.2 Conferir que a frase "subordinado apenas à Metodologia Pedagógica" sai junto

## 8. Prévia como escolha, em todos os cenários

- [x] 8.1 `aula-preview` MODIFIED: remover os cenários que a descrevem como pré-condição ("UI exige aprovação", "Bypass", "Pular prévia")
- [x] 8.2 Reescrever "Aprovação é recuperada ao recarregar" e "Mudança de orientações invalida" como aviso, não bloqueio
- [x] 8.3 Declarar que a comparação cobre escopo e quantidade de exemplos, não só orientações

## 9. Destino de arquivo e limiar de cobertura

- [x] 9.1 `ppc-export` MODIFIED: `.txt` em `scr/`, `.docx` na raiz da pasta do projeto, sem download; negar `pastaSaida` pelo nome
- [x] 9.2 `ppc-export` MODIFIED: Etapa 5 como pré-condição, com a mensagem real da recusa
- [x] 9.3 `test-verification-baseline`: um requisito só, com o gate de 70%; REMOVED "Cobertura acompanha o nível real"

## 10. Verificação

- [x] 10.1 `openspec validate --all` sem erros
- [x] 10.2 `npm test` verde (nenhum teste deveria mudar — se algum mudar, é sinal de que uma spec estava sob teste pelo texto)
- [x] 10.3 Conferir, após o sync, que nenhum cenário se perdeu além dos removidos de propósito
