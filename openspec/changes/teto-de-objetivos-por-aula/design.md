# Design

## Dois limites, naturezas diferentes

| | `MAX_OBJETIVOS_POR_AULA` | `MAX_SECOES_ABSOLUTO` |
|---|---|---|
| Natureza | decisão pedagógica e de custo | guarda de sanidade do parse |
| Configurável | sim | **não** |
| Padrão | 12 | 20 |
| Conta | seções de `tipo === 'conteudo'` | seções brutas do JSON |

Separá-los importa porque respondem a perguntas diferentes. "Quantos objetivos
cabem numa aula" é julgamento de quem monta o curso; "50 seções é resposta
válida do modelo" não é — é lixo de parse, e deixar isso configurável permitiria
desligar a única defesa contra uma resposta degenerada.

A guarda absoluta fica **acima** do teto configurável e é aplicada sobre o array
bruto, antes de processar seção por seção.

## Por que contar objetivos e não seções

`tipoDaSecao` já classifica cada seção em `conteudo | sintese | sinótico`.
Síntese e quadro sinótico são estruturais: o parse os acrescenta ou reposiciona
mecanicamente, e eles pesam metade da meta justamente por consolidarem em vez de
ensinar. Não são objetivos de aprendizagem.

Contar seções seria uma falha por dois: uma aula com 12 objetivos legítimos,
mais sinótico e síntese, soma 14 e seria recusada por um limite de 12. O teste
`'12 objetivos mais sinótico e síntese passam no limite de 12'` existe para punir
exatamente essa confusão.

## Como o motivo da recusa sai de um módulo puro

`conteudo-secoes.js` promete no `@module` não ter I/O nem estado. Para a
retentativa ser guiada, quem chama precisa saber **por que** o roteiro foi
recusado e **quantos** objetivos vieram.

Alternativas descartadas:

- **Mudar o retorno para `{plano, motivo}`** — quebraria os pontos de chamada que
  testam `if (!plano)`.
- **Guardar o último motivo no módulo** (`parseRoteiroAula.ultimo`) — estado
  global num módulo que promete ser puro.

Escolhido: um callback opcional `aoRejeitar(motivo)`, chamado de forma síncrona.
O módulo continua sem estado e sem I/O; quem recebe o aviso decide o que fazer
com ele. O retorno segue sendo `null`.

## A retentativa guiada

Só o excesso de objetivos é corrigível por instrução — o modelo sabe agrupar.
JSON malformado não é: repetir "seu JSON estava inválido" não torna a segunda
resposta mais provável de ser válida. Por isso `correcao` só é passada quando
`motivo === 'objetivos-demais'`.

O texto manda **agrupar, não descartar**. Um teto que faz o modelo jogar
objetivos fora troca um problema de tamanho por um de cobertura curricular.

## O que este parâmetro não resolve

**Não evita truncamento.** A invariante do orçamento é por chamada e cada seção é
uma chamada: `orcamentoDeSaida(6000) = 13.500 ≤ 16.000` vale igual com 2 ou com
12 objetivos.

**Não reduz objetivos pedagogicamente.** `numAulas` é fixado antes, pela carga
horária, então apertar o teto não cria uma aula nova — o modelo agrupa objetivos
em outros mais grossos. É restrição de empacotamento, não de currículo.

**Não é contado na Etapa 3.** `aula.objetivos` é texto livre ("objetivos
separados por ;"). Contá-lo ali seria parsear texto livre do instrutor, o que a
spec `content-generation` proíbe. O lugar certo é o roteiro, onde os objetivos já
viraram estrutura.
