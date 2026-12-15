## Purpose

Gerar um relatório de revisão de qualidade (Etapa 5★) sobre o conteúdo já
produzido na Etapa 5, avaliando cada aula por aderência aos artefatos do
curso, adequação ao público/nível/modalidade, sobreposição entre aulas e nota
de qualidade — servindo de insumo estruturado para o ciclo de aplicação de
melhorias.

## Requirements

### Requirement: Geração do relatório de revisão de qualidade
O sistema SHALL gerar um relatório de revisão de qualidade para o conteúdo da Etapa 5, analisando cada aula individualmente contra os artefatos do curso (ementa, plano de ensino, plano de aula) e, quando BNCC ativo, contra as competências/habilidades selecionadas. O sistema SHALL restaurar automaticamente `sess.conteudoPorAula` a partir do disco antes de validar a pré-condição, caso a sessão em memória esteja vazia. O relatório SHALL incluir para cada aula uma seção "Adequação à Faixa Etária e Perfil de Público" que avalia se linguagem, complexidade, exemplos e abordagem didática são adequados ao `config.publico` informado, com justificativa pedagógica explícita e sugestões de ajuste quando inadequações forem identificadas. O relatório SHALL ser entregue via SSE streaming e persistido em disco. A recusa
por pré-condição não satisfeita SHALL chegar como evento `error` em resposta 200,
e SHALL NOT ser status 4xx (ver `sse-error-contract`).

#### Scenario: Geração com sessão populada normalmente
- **WHEN** o usuário aciona `GET /api/revisao-qualidade` com `sess.conteudoPorAula` já preenchido
- **THEN** o sistema usa os dados da sessão diretamente e inicia o streaming
- **THEN** o comportamento é idêntico ao fluxo normal sem perda de sessão

#### Scenario: Geração com sessão vazia recuperada do disco
- **WHEN** o usuário aciona `GET /api/revisao-qualidade` e `sess.conteudoPorAula` está vazio (ex: após restart do servidor)
- **THEN** o sistema chama `restoreConteudoPorAula(sess)` antes de validar a pré-condição
- **THEN** se o projeto for encontrado em disco, a sessão é restaurada e o streaming inicia normalmente
- **THEN** nenhuma mensagem de erro é exibida ao usuário

#### Scenario: Pré-condição não satisfeita mesmo após tentativa de restauração
- **WHEN** `restoreConteudoPorAula(sess)` não encontra dados em disco (projeto não existe ou não foi gerado até a Etapa 5)
- **THEN** a resposta é 200 com um evento `error` e a mensagem "Conclua a Etapa 5 antes de gerar a revisão de qualidade."

#### Scenario: Geração com BNCC inativo
- **WHEN** o usuário aciona `GET /api/revisao-qualidade` com sessão que tem `bncc.ativo === false`
- **THEN** o sistema gera um relatório por aula cobrindo: compatibilidade com plano de aula, plano de ensino e ementa; adequação à faixa etária e perfil de público; sobreposições Jaccard; deficiências e sugestões
- **THEN** a seção "Alinhamento BNCC" é omitida do relatório

#### Scenario: Geração com BNCC ativo
- **WHEN** o usuário aciona `GET /api/revisao-qualidade` com sessão que tem `bncc.ativo === true` e itens selecionados
- **THEN** o relatório inclui para cada aula uma seção "Alinhamento BNCC" que avalia quais competências/habilidades selecionadas são contempladas, quais estão ausentes e quais são apenas parcialmente abordadas
- **THEN** a seção "Adequação à Faixa Etária e Perfil de Público" também está presente

#### Scenario: Adequação à faixa etária — linguagem e complexidade adequadas
- **WHEN** o conteúdo da aula usa linguagem e nível de complexidade compatíveis com `config.publico`
- **THEN** a seção "Adequação à Faixa Etária e Perfil de Público" confirma a adequação com justificativa pedagógica

#### Scenario: Adequação à faixa etária — inadequação detectada
- **WHEN** o conteúdo usa vocabulário excessivamente técnico para o público-alvo, ou exemplos fora do contexto da faixa etária
- **THEN** a seção aponta as inadequações específicas com justificativa pedagógica
- **THEN** a seção propõe ajustes concretos (reformulação de termos, troca de exemplos, mudança de abordagem)

#### Scenario: Público não informado
- **WHEN** `config.publico` está vazio ou não foi preenchido
- **THEN** a seção "Adequação à Faixa Etária e Perfil de Público" indica que não foi possível avaliar por ausência de informação sobre o público-alvo
- **THEN** recomenda que o campo seja preenchido na Etapa 1 para que a análise seja realizada

### Requirement: Detecção de sobreposição Jaccard no relatório
O sistema SHALL calcular a similaridade Jaccard entre o conteúdo de cada aula e o conteúdo das demais aulas. Para pares com similaridade ≥ 55%, o relatório SHALL indicar explicitamente quais aulas se sobrepõem e o trecho aproximado de sobreposição. A detecção SHALL ser apenas informativa — nenhuma regeneração automática ocorre.

#### Scenario: Sobreposição detectada
- **WHEN** duas aulas têm similaridade Jaccard ≥ 55%
- **THEN** o relatório de ambas as aulas inclui uma nota "Sobreposição detectada com Aula N (similaridade: XX%)"
- **THEN** nenhuma ação automática é tomada

#### Scenario: Sem sobreposição
- **WHEN** nenhum par de aulas tem similaridade Jaccard ≥ 55%
- **THEN** a seção "Sobreposições Detectadas" de cada aula exibe "Nenhuma sobreposição significativa detectada"

---

### Requirement: Espaço para observações do revisor humano
O relatório SHALL incluir em cada seção de aula um campo explícito "Observações do Revisor" destinado às anotações humanas. O campo SHALL estar presente no `.docx` gerado como um parágrafo em branco com rótulo visível, permitindo que o revisor escreva diretamente no arquivo antes de devolvê-lo ao sistema.

#### Scenario: Campo presente no .docx
- **WHEN** o `.docx` de revisão é gerado
- **THEN** cada seção de aula contém o heading "Observações do Revisor" seguido de uma linha em branco

---

### Requirement: Exportação do relatório como .docx editável
O sistema SHALL exportar o relatório de revisão de qualidade como arquivo `.docx` editável, estruturado por aula com headings em níveis 1, 2 e 3, compatível com Microsoft Word e LibreOffice Writer. O arquivo SHALL ser disponibilizado para download imediato ao final do streaming.

#### Scenario: Download do .docx após geração
- **WHEN** o stream da Etapa 5★ conclui com evento `done`
- **THEN** o frontend exibe botão "Baixar Revisão (.docx)"
- **THEN** `POST /api/export/revisao-qualidade` gera e entrega o arquivo para download

#### Scenario: Persistência em disco
- **WHEN** o stream da Etapa 5★ conclui
- **THEN** `revisao_qualidade.txt` é gravado em `courseScrDir(sess)` (`/scr` dentro de `pastaProjeto`) e `revisao_qualidade.docx` em `courseRootDir(sess)` (raiz de `pastaProjeto`) — `saídas/{curso-slug}/` só é usada como fallback legado quando `pastaProjeto` não está definida (ver capability `project-folder`)
- **THEN** `sess.revisaoQualidade` é populado com o texto completo

---

### Requirement: Nota de qualidade por aula
O relatório de revisão de qualidade SHALL incluir, para cada aula, uma nota de qualidade de 0 a 1 (0 = qualidade baixíssima, 1 = qualidade total), calculada pela fórmula de score da capability `quality-scoring` (`Score = 0.7 × RubricaLLM + 0.3 × Determinístico`). A seção "Nota de Qualidade" do prompt SHALL pedir à IA os 5 critérios da rubrica (Aderência ao Plano de Aula, Aderência ao Plano de Ensino e Ementa, Adequação a Nível/Público/Modalidade, Qualidade Didática, Clareza e Estrutura), cada um em escala 0–10, numa linha parseável por critério, em vez de uma nota holística autoatribuída. O servidor SHALL calcular a nota final combinando a rubrica extraída com os componentes determinísticos da aula.

#### Scenario: Nota calculada a partir dos 5 critérios
- **WHEN** a análise de uma aula retorna as 5 linhas de critério no formato esperado (`Critério: N/10`)
- **THEN** o sistema extrai os 5 valores, calcula `RubricaLLM` (média ponderada) e `Determinístico`, e compõe a nota final pela fórmula de `quality-scoring`

#### Scenario: Fallback para nota holística quando a rubrica não é reconhecida
- **WHEN** a análise de uma aula não contém as 5 linhas de critério no formato esperado, mas contém uma linha "Nota: X.XX"
- **THEN** o sistema usa esse valor diretamente como nota daquela aula (sem componente determinístico), preservando o comportamento anterior a esta mudança

#### Scenario: Falha total de formatação não interrompe o relatório
- **WHEN** a análise de uma aula não contém nem os 5 critérios nem uma linha de nota holística
- **THEN** o sistema atribui "N/A" à nota daquela aula na lista-resumo
- **THEN** a geração do relatório continua normalmente para as demais aulas

#### Scenario: Nota fora da faixa é limitada
- **WHEN** qualquer componente do cálculo produz um valor fora do intervalo [0, 1]
- **THEN** o sistema limita (clamp) o valor ao intervalo [0, 1] antes de exibi-lo

---

### Requirement: Lista-resumo de notas na última página do relatório
O sistema SHALL anexar, como a última seção do relatório de revisão de qualidade, uma lista com o número, título e nota de cada aula, ordenada em ordem crescente pelo número da aula. Essa seção SHALL ser a última adicionada ao conteúdo do relatório, garantindo que ocupe a(s) página(s) final(is) do arquivo `.docx` gerado.

#### Scenario: Lista ordenada por aula
- **WHEN** o relatório de revisão de qualidade é gerado para um curso com N aulas
- **THEN** a seção final "Notas de Qualidade por Aula" lista as N aulas em ordem crescente de número, no formato "Aula X: Título — Nota: 0.XX"

#### Scenario: Seção final sempre na última página
- **WHEN** o relatório é exportado como `.docx`
- **THEN** a lista de notas está posicionada após uma quebra de página, tornando-a a seção final do documento

#### Scenario: Pré-visualização ao vivo não exibe marcadores técnicos
- **WHEN** o relatório é exibido ao vivo no navegador durante o streaming
- **THEN** nenhum marcador técnico de quebra de página aparece como texto visível na tela

---

### Requirement: Revisão de qualidade avalia adequação à modalidade
A `revisaoQualidadeSkill` SHALL receber a modalidade do curso e incluir no relatório uma avaliação de adequação do conteúdo à modalidade declarada; a `aplicarMelhoriasSkill` SHALL receber a modalidade para que as melhorias aplicadas a preservem.

#### Scenario: Relatório aponta desvio de modalidade
- **WHEN** o relatório de revisão é gerado para um curso EaD cujo conteúdo propõe dinâmicas exclusivamente presenciais
- **THEN** o relatório sinaliza a inadequação à modalidade na seção correspondente, com recomendação de ajuste

#### Scenario: Melhorias preservam a modalidade
- **WHEN** o usuário aplica melhorias sugeridas pela revisão em um curso EaD
- **THEN** o conteúdo melhorado mantém atividades e recursos compatíveis com EaD (o prompt de `aplicarMelhoriasSkill` contém a modalidade)

---

### Requirement: Revisão de qualidade avalia adequação ao nível declarado
A `revisaoQualidadeSkill` SHALL incluir no relatório uma seção obrigatória "Adequação ao Nível Declarado", avaliando se profundidade, vocabulário e complexidade do conteúdo correspondem ao nível configurado (`config.nivel`), ao lado da avaliação de faixa etária/perfil de público já existente. A `aplicarMelhoriasSkill` SHALL injetar as diretrizes de nível para que as melhorias preservem o nível.

#### Scenario: Relatório aponta desvio de nível
- **WHEN** o relatório de revisão é gerado para um curso `Básico` cujo conteúdo usa vocabulário técnico sem definição e assume pré-requisitos
- **THEN** o relatório sinaliza a inadequação na seção "Adequação ao Nível Declarado", com recomendação de ajuste

#### Scenario: Melhorias preservam o nível
- **WHEN** o usuário aplica melhorias sugeridas pela revisão em um curso `Avançado`
- **THEN** o conteúdo melhorado mantém a profundidade e o vocabulário do nível avançado (o prompt de `aplicarMelhoriasSkill` contém as diretrizes de nível)

---

### Requirement: Relatório inclui seção estruturada "Melhorias a serem Aplicadas"
O relatório de revisão de qualidade SHALL terminar com a seção consolidada `## Melhorias a serem Aplicadas`, precedida da instrução fixa ao revisor ("Edite apenas os itens abaixo — uma melhoria por linha. O sistema aplicará exclusivamente o que estiver nesta seção."). Para cada aula, a seção SHALL conter a linha `Aula NN` seguida de uma melhoria por linha (pré-preenchidas a partir do resumo emitido pela revisão), com linha em branco entre aulas. A `revisaoQualidadeSkill` SHALL emitir, ao final da revisão de cada aula, a subseção `### Resumo de Melhorias Propostas` com bullets curtos (uma melhoria por bullet, sem prosa), da qual o servidor extrai os itens da seção consolidada. O resumo SHALL ser derivado prioritariamente do(s) 1-2 critério(s) com menor nota na rubrica da própria aula (nivelamento), com cada melhoria prefixada pelo critério-alvo entre colchetes (ex.: `[Adequação a Nível/Público/Modalidade] ...`); quando todos os 5 critérios estiverem com nota ≥ 9, o resumo SHALL declarar "Nenhuma". A tag `[Critério]` é orientativa: uma melhoria sem tag (inclusive adicionada manualmente pelo revisor) permanece válida e aplicável, e nenhum filtro por critério é imposto na aplicação.

#### Scenario: Seção consolidada pré-preenchida
- **WHEN** o relatório de revisão é gerado para um curso de 3 aulas
- **THEN** o documento termina com `## Melhorias a serem Aplicadas` contendo os blocos `Aula 01`, `Aula 02` e `Aula 03`, cada um com as melhorias propostas pela revisão, uma por linha

#### Scenario: Instrução ao revisor presente
- **WHEN** o relatório é exportado como .docx
- **THEN** o parágrafo de instrução aparece imediatamente antes da seção consolidada

#### Scenario: Aula sem resumo emitido pelo modelo
- **WHEN** a revisão de uma aula não contém a subseção `### Resumo de Melhorias Propostas`
- **THEN** o bloco `Aula NN` aparece na seção consolidada sem itens (o revisor pode preenchê-lo manualmente) e a geração não falha

#### Scenario: Melhorias derivadas dos critérios mais baixos
- **WHEN** a rubrica de uma aula tem notas 8/9/7/8/8 nos 5 critérios
- **THEN** o prompt instrui que as melhorias do resumo sejam derivadas prioritariamente do(s) critério(s) de menor nota (no exemplo, "Adequação a Nível/Público/Modalidade" com 7/10), cada uma prefixada com o critério-alvo entre colchetes

#### Scenario: Critérios nivelados em nota alta declaram convergência
- **WHEN** todos os 5 critérios de uma aula estão com nota ≥ 9
- **THEN** o resumo declara "Nenhuma", reforçando o sinal de convergência antes do aviso de early stopping

#### Scenario: Melhoria sem tag continua válida
- **WHEN** um item da seção estruturada não começa com `[Critério]` (ex.: melhoria adicionada manualmente pelo revisor)
- **THEN** o item é parseado e aplicado normalmente — a tag é orientativa, nunca obrigatória

---

### Requirement: Linha de foco sugerido por aula no relatório de revisão
Quando a rubrica de 5 critérios de uma aula for parseada com sucesso, o relatório de revisão SHALL incluir, na análise daquela aula, uma linha "Foco sugerido desta rodada: <critério de menor nota> (N/10)", calculada mecanicamente pelo servidor a partir da rubrica extraída — independente de o modelo ter respeitado o direcionamento no resumo de melhorias.

#### Scenario: Foco calculado a partir da rubrica parseada
- **WHEN** a rubrica de uma aula é extraída com sucesso e o critério de menor nota é "Adequação a Nível/Público/Modalidade" com 7/10
- **THEN** a análise da aula no relatório inclui a linha "Foco sugerido desta rodada: Adequação a Nível/Público/Modalidade (7/10)"

#### Scenario: Rubrica não parseável omite a linha sem erro
- **WHEN** a análise de uma aula não contém as 5 linhas de critério no formato esperado (fallback para nota holística ou N/A)
- **THEN** a linha de foco não é incluída para aquela aula e a geração do relatório continua normalmente

---

### Requirement: Estabilidade do stream SSE para cursos longos
O stream SSE de `GET /api/revisao-qualidade` SHALL manter a conexão ativa durante toda a geração, independentemente do número de aulas ou da duração de cada chamada LLM. O sistema SHALL enviar um heartbeat periódico (`: ping`) a cada 15 segundos para evitar que proxies encerrem a conexão por timeout. `sseHeaders` SHALL configurar o socket com TCP keepalive e Nagle desativado, e SHALL incluir o header `X-Accel-Buffering: no` para prevenir buffering de proxy. `send()` SHALL chamar `res.flush()` imediatamente após `res.write()` para garantir que cada evento chegue ao browser sem aguardar buffer cheio. Para aulas grandes processadas via map-reduce, o sistema SHALL emitir um evento `progress` antes de cada chamada de seção, mantendo atividade na wire durante o processamento silencioso.

#### Scenario: Heartbeat mantém conexão em curso longo
- **WHEN** `GET /api/revisao-qualidade` é iniciado para um curso com 15 aulas
- **THEN** o servidor envia `: ping` a cada 15 segundos enquanto o stream estiver ativo
- **THEN** o heartbeat é cancelado (`clearInterval`) quando o stream encerra, com sucesso ou com erro

#### Scenario: Eventos chegam imediatamente ao browser
- **WHEN** `send(res, { type: 'progress', ... })` é chamado
- **THEN** `res.flush()` é invocado logo após, forçando o envio antes de qualquer buffer de compressão ou de proxy

#### Scenario: Progress durante map-reduce de aula grande
- **WHEN** uma aula é grande demais para uma única chamada e é processada em N seções sequenciais
- **THEN** o cliente recebe um evento `progress` antes de cada chamada de seção, ex: "Aula 12: avaliando seção 2 de 3…"
- **THEN** nenhuma seção é processada em silêncio total na wire

#### Scenario: Headers de conexão persistente enviados
- **WHEN** qualquer rota SSE chama `sseHeaders(res)`
- **THEN** o header `X-Accel-Buffering: no` está presente na resposta
- **THEN** `res.socket.setKeepAlive(true)` e `res.socket.setNoDelay(true)` são configurados quando o socket está disponível
