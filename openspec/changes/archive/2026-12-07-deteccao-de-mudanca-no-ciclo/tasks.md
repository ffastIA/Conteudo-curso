> Passo a passo detalhado: `plans/017-similaridade-texto-truncada.md`.
> Este arquivo é o checklist.

## 0. Pré-condição

- [x] 0.1 **Confirmar que a change `suite-no-modo-de-producao` foi concluída e
      arquivada.** Se não foi, **PARAR e reportar** — sem ela o teste da tarefa
      3.2 pode passar por acidente

## 1. A função

- [x] 1.1 `server.js` — `textSimilarity` ganha parâmetro de limite de palavras,
      com padrão 120 (nenhum chamador muda por omissão). JSDoc em português
      explicando por que o padrão existe e quando não usá-lo
- [x] 1.2 Anotar, junto da constante, que a calibração empírica registrada em
      comentário (0,431 para reescrita genuína; 0,7–1,0 para corrupção) foi
      medida com a amostra truncada e precisa ser relida

## 2. Os chamadores

- [x] 2.1 Chamadores do ciclo de melhorias passam a comparar o texto completo
- [x] 2.2 O uso de detecção de aulas duplicadas entre si **permanece truncado**
- [x] 2.3 Conferir cada chamador restante e registrar no relatório qual decisão
      foi tomada para cada um

## 3. Testes

- [x] 3.1 Unitário: texto com introdução idêntica e corpo totalmente reescrito
      mede alta similaridade com limite 120 e baixa com texto completo
- [x] 3.2 Integração da Etapa 6, nos dois sentidos:
      aula genuinamente pouco alterada **continua** avisando;
      aula reescrita com introdução intacta **deixa** de avisar
- [x] 3.3 Verificar que 3.2 pega o bug: revertendo a tarefa 2.1, o segundo caso
      volta a falhar

## 4. Fechamento

- [x] 4.1 `npm run lint:docs && npm run docs && npm test` verdes
- [x] 4.2 `plans/README.md` — atualizar a linha do plano 017
- [x] 4.3 Delta sincronizado e change arquivada

## Decisão por chamador (tarefa 2.3)

São 6 chamadores de `textSimilarity`. O critério: **antes × depois do MESMO
texto** é detector de mudança e precisa do texto inteiro; **um texto × OUTRO** é
detector de duplicação e fica na amostra, que basta e é mais barata.

| Local | Comparação | Decisão |
|---|---|---|
| `mergeSecoesConteudo` | seção antiga × reescrita (`LIMIAR_SECAO_SUSPEITA`) | **texto completo** |
| sobreposição entre aulas | aula *i* × aula *j* | amostra (uso original) |
| aviso de duplicata no upload | observações novas × anteriores | amostra (é duplicação) |
| gate de score | aula candidata × outras aulas | amostra (uso original) |
| métrica do ciclo | aula antiga × mesclada | **texto completo** |
| realinhamento do plano | plano antigo × realinhado | **texto completo** |

## Notas da execução (2026-12-07)

- **O primeiro teste de integração passava por motivo errado.** Com o upload no
  modo legado, o gate de score descartava a aula antes de a métrica rodar — a
  rota nunca chegava à similaridade. Descoberto porque o teste do sentido
  oposto ("continua avisando") falhava. Trocado para a seção estruturada com
  marcador `[user]`, onde o gate de score é desativado e o juiz não é invocado.
- **Dois testes estruturais foram descartados.** Eles contavam ocorrências de
  `textSimilarity(` no `server.js` e pegavam também os `@example` do JSDoc —
  quebrariam a cada melhoria de comentário. Substituídos por asserções
  ancoradas em cada chamada específica.
- O limiar de 90% **não foi alterado**, de propósito: mexer nele junto com a
  medida tornaria impossível saber qual efeito veio de qual. A calibração
  empírica registrada em comentário (0,431 / 0,931 / 1,000) foi medida com a
  amostra truncada e ganhou nota dizendo que precisa ser relida.
