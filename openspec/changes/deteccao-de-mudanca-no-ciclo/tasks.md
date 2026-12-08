> Passo a passo detalhado: `plans/017-similaridade-texto-truncada.md`.
> Este arquivo é o checklist.

## 0. Pré-condição

- [ ] 0.1 **Confirmar que a change `suite-no-modo-de-producao` foi concluída e
      arquivada.** Se não foi, **PARAR e reportar** — sem ela o teste da tarefa
      3.2 pode passar por acidente

## 1. A função

- [ ] 1.1 `server.js` — `textSimilarity` ganha parâmetro de limite de palavras,
      com padrão 120 (nenhum chamador muda por omissão). JSDoc em português
      explicando por que o padrão existe e quando não usá-lo
- [ ] 1.2 Anotar, junto da constante, que a calibração empírica registrada em
      comentário (0,431 para reescrita genuína; 0,7–1,0 para corrupção) foi
      medida com a amostra truncada e precisa ser relida

## 2. Os chamadores

- [ ] 2.1 Chamadores do ciclo de melhorias passam a comparar o texto completo
- [ ] 2.2 O uso de detecção de aulas duplicadas entre si **permanece truncado**
- [ ] 2.3 Conferir cada chamador restante e registrar no relatório qual decisão
      foi tomada para cada um

## 3. Testes

- [ ] 3.1 Unitário: texto com introdução idêntica e corpo totalmente reescrito
      mede alta similaridade com limite 120 e baixa com texto completo
- [ ] 3.2 Integração da Etapa 6, nos dois sentidos:
      aula genuinamente pouco alterada **continua** avisando;
      aula reescrita com introdução intacta **deixa** de avisar
- [ ] 3.3 Verificar que 3.2 pega o bug: revertendo a tarefa 2.1, o segundo caso
      volta a falhar

## 4. Fechamento

- [ ] 4.1 `npm run lint:docs && npm run docs && npm test` verdes
- [ ] 4.2 `plans/README.md` — atualizar a linha do plano 017
- [ ] 4.3 Delta sincronizado e change arquivada
