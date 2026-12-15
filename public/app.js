/**
 * @module public/app
 * @description Interface do navegador (Vanilla JS, sem frameworks): navegação entre
 * as etapas, formulários, assistente BNCC, curadoria de temas, consumo das rotas SSE
 * com logs de progresso e texto em streaming, carregamento de projetos, importação
 * de .docx editados e estimativas de custo. Usa `public/markdown.js` para renderizar
 * o Markdown e `public/orcamento.js` para o painel de orçamento.
 */
// ── Estado global ────────────────────────────────────────────────────────────
const state = {
  currentStep: 0,
  doneSteps: new Set(),
  sites: [],
  bncc: { ativo: false, publico: null, nivel: null, itens: [] },
  estadoAulas: {},
  previewAprovado: null,
  _previewFullText: ''
};

// ── Contador global de tokens ────────────────────────────────────────────────
/**
 * Atualiza o contador de tokens do cabeçalho (sessão e projeto) via `GET /api/tokens`.
 * @returns {Promise<void>}
 */
async function refreshTokenCounter() {
  try {
    const r = await fetch('/api/tokens');
    if (!r.ok) return;
    const data = await r.json();
    const sessao = (data.total || 0).toLocaleString('pt-BR');
    const projetoTotal = data.projeto?.total?.total;
    document.getElementById('tokenCount').textContent =
      projetoTotal ? `${sessao} · projeto: ${projetoTotal.toLocaleString('pt-BR')}` : sessao;
    if (typeof atualizarOrcamento === 'function') atualizarOrcamento(); // saldo e perfil acompanham o gasto
  } catch {
    // contador é apenas informativo — falha de rede não deve incomodar o usuário
  }
}
refreshTokenCounter();

// ── Navegação entre etapas ───────────────────────────────────────────────────
/**
 * Habilita botões de qualidade/PPC/slides/imagens assim que a Etapa 5 estiver
 * concluída — chamada tanto de goStep() (navegação manual) quanto diretamente
 * de markDone(5), para não depender do usuário navegar entre pills para que os
 * botões reflitam o estado real da sessão (ex.: geração ao vivo concluída ou
 * projeto recém-carregado).
 */
function atualizarBotoesDependentesDaEtapa5() {
  if (!state.doneSteps.has(5)) return;
  document.getElementById('btnQualidade').disabled = false;
  document.getElementById('btnPpc').disabled = false;
}

/**
 * Navega para uma etapa: mostra o painel correspondente e atualiza as pills de navegação.
 * @param {number} n - Número da etapa (`data-step` em `index.html`).
 */
function goStep(n) {
  state.currentStep = n;
  document.querySelectorAll('.step-section').forEach(s => s.classList.remove('active'));
  document.getElementById(`step${n}`).classList.add('active');

  document.querySelectorAll('.step-pill').forEach(pill => {
    const step = +pill.dataset.step;
    pill.classList.remove('active');
    if (step === n) pill.classList.add('active');
  });

  atualizarBotoesDependentesDaEtapa5();
  if (STEPS_COM_ESTIMATIVA.has(n)) atualizarEstimativas();
}

/**
 * Etapas da navegação que exibem estimativa de custo. A lista é explícita porque a
 * anterior era `n >= 5`, comparação numérica que pegava a Etapa 2.5 por acidente
 * (25 ≥ 5) e deixava a Etapa 2 de fora — exatamente a que esta change passou a
 * estimar. Step 5 cobre dois elementos (pesquisa por módulo e conteúdo).
 * @type {Set<number>}
 */
const STEPS_COM_ESTIMATIVA = new Set([2, 25, 5, 6]);

// Estimativa de tokens e custo ANTES das etapas pesadas (faixa, não valor exato).
/**
 * Etapas com estimativa na tela: `[etapa da API, id do elemento, rótulo, aviso de
 * zero]`. O quarto item só existe para a etapa cujo zero é informação e não
 * ausência: a curadoria mede o que a pesquisa guardou, e sem pesquisa o lugar
 * certo de dizer isso é onde o custo apareceria.
 * Cada linha é um array de 3 ou 4 posições, nessa ordem.
 * @type {Array<Array<string>>}
 */
const ESTIMATIVAS = [
  ['pesquisa-curso', 'estimativaPesquisaCurso', 'Pesquisa do curso'],
  ['curadoria', 'estimativaCuradoria', 'Curadoria de temas',
    '💡 Curadoria (estimativa): disponível depois da Etapa 2 — a conta sai das consultas que a pesquisa guardar.'],
  ['pesquisa-modulos', 'estimativaPesquisaModulos', 'Pesquisa por módulo'],
  ['conteudo', 'estimativaConteudo', 'Geração do conteúdo'],
  ['revisao', 'estimativaRevisao', 'Revisão de qualidade']
];
/**
 * Busca e exibe a faixa estimada de tokens e custo das etapas que chamam a API
 * (pesquisa do curso, curadoria, pesquisa por módulo, conteúdo e revisão) via
 * `GET /api/estimativa`.
 * @returns {Promise<void>}
 */
async function atualizarEstimativas() {
  for (const [etapa, id, rotulo, avisoZero] of ESTIMATIVAS) {
    const el = document.getElementById(id);
    if (!el) continue;
    try {
      const r = await fetch(`/api/estimativa?etapa=${etapa}`);
      const e = await r.json();
      // Zero unidades com aviso próprio é resposta, não falta de resposta: apagar
      // o texto deixaria a etapa sem explicação nenhuma na tela.
      if (r.ok && !e.unidades && avisoZero) { el.textContent = avisoZero; continue; }
      if (!r.ok || !e.unidades) { el.textContent = ''; continue; }
      const faixa = e.custoUsd
        ? `US$ ${e.custoUsd.minimo.toFixed(2)} a ${e.custoUsd.maximo.toFixed(2)}`
        : 'custo indisponível (modelo sem preço cadastrado)';
      const orcamento = e.saldo?.restanteUsd !== null && e.saldo?.restanteUsd !== undefined
        ? ` · saldo restante US$ ${e.saldo.restanteUsd.toFixed(2)} (perfil ${e.perfil})`
        : (e.orcamentoUsd ? ` · acumulado US$ ${e.custoProjetoUsd.toFixed(2)} de US$ ${e.orcamentoUsd.toFixed(2)}` : '');
      el.textContent = `💲 ${rotulo} (estimativa): ${e.unidades} ${e.unidade}(s) · ~${e.tokens.minimo.toLocaleString('pt-BR')} a ${e.tokens.maximo.toLocaleString('pt-BR')} tokens · ${faixa}${orcamento}`;
    } catch {
      el.textContent = '';
    }
  }
}

document.getElementById('stepsNav').addEventListener('click', e => {
  const pill = e.target.closest('.step-pill');
  if (pill) goStep(+pill.dataset.step);
});

/**
 * Marca uma etapa como concluída e habilita as etapas que dependem dela.
 * @param {number} step
 */
function markDone(step) {
  state.doneSteps.add(step);
  const pill = document.querySelector(`.step-pill[data-step="${step}"]`);
  if (pill) pill.classList.add('done');
  if (step === 5) atualizarBotoesDependentesDaEtapa5();
}

/**
 * Desfaz `markDone`: a etapa deixa de constar como concluída.
 *
 * Nunca houve o inverso de `markDone` porque, até aqui, etapa concluída só
 * acumulava. Carregar um projeto numa página que mostrava outro mantinha as
 * marcas do anterior — e a marca é justamente o que o usuário lê para saber o
 * que o projeto já tem. Espelha `markDone`, inclusive no efeito que a Etapa 5
 * tem sobre os botões que dependem dela.
 * @param {number} step - Número da etapa (a Etapa 2.5 é `25`).
 * @returns {void}
 * @example
 * unmarkDone(25); // o projeto carregado não tem catálogo de temas
 */
function unmarkDone(step) {
  state.doneSteps.delete(step);
  const pill = document.querySelector(`.step-pill[data-step="${step}"]`);
  if (pill) pill.classList.remove('done');
  if (step === 5) atualizarBotoesDependentesDaEtapa5();
}

// Botões que disparam uma geração, agrupados por etapa. Desabilitar só o botão
// principal deixava o "Refazer" acessível no meio de uma geração — e dois
// disparos da mesma etapa escrevem nos mesmos arquivos do projeto. Em
// 09/12/2026 foi assim que o plano de aula saiu com duas divisões misturadas.
const BOTOES_DA_ETAPA = {
  planoAula: ['btnPlanoAula', 'btnPlanoAulaRefazer'],
  conteudo: ['btnConteudo', 'btnConteudoRefazer']
};

/**
 * Habilita ou desabilita, em bloco, os botões que disparam uma etapa geradora.
 *
 * Em bloco porque a trava do servidor (`barrarEtapaEmCurso`) recusa o segundo
 * disparo, e um botão clicável que só produz recusa é um convite ao erro.
 * @param {string[]} ids - Ids do grupo (ver `BOTOES_DA_ETAPA`).
 * @param {boolean} travado - `true` desabilita, `false` reabilita.
 * @returns {void}
 * @example
 * travarBotoes(BOTOES_DA_ETAPA.planoAula, true);
 */
function travarBotoes(ids, travado) {
  for (const id of ids) {
    const botao = document.getElementById(id);
    if (botao) botao.disabled = travado;
  }
}

// ── Log panel helpers ────────────────────────────────────────────────────────
/**
 * Limpa e exibe um painel de log de etapa.
 * @param {string} panelId - `id` do elemento.
 * @returns {HTMLElement} O painel.
 */
function initLog(panelId) {
  const el = document.getElementById(panelId);
  el.innerHTML = '';
  el.classList.add('active');
  return el;
}

/**
 * Remove o spinner de qualquer linha "current" pendente, marcando-a como
 * concluída — usada tanto ao adicionar uma nova linha de log quanto (via
 * clearSpinner) quando o evento SSE "done" chega e a última mensagem de
 * "progress" não foi reconhecida como a finalização (ex.: "Roteiro da aula
 * 1 concluído" não é o literal "Concluído"), o que deixaria o spinner
 * girando para sempre sem isso.
 * @param {HTMLElement} panel
 */
function clearSpinner(panel) {
  panel.querySelectorAll('.log-line.current').forEach(l => {
    l.classList.remove('current');
    const sp = l.querySelector('.spinner');
    if (sp) sp.remove();
    l.classList.add('done-line');
  });
}

/**
 * Acrescenta uma linha ao painel de log.
 * @param {HTMLElement} panel
 * @param {string} msg
 * @param {('current'|'done'|'error'|'warn')} [type='current'] - `current` mostra um spinner.
 */
function addLog(panel, msg, type = 'current') {
  clearSpinner(panel);

  const div = document.createElement('div');
  div.className = `log-line ${type}`;
  if (type === 'current') {
    div.innerHTML = `<span class="spinner"></span>${escHtml(msg)}`;
  } else if (type === 'done-line') {
    div.innerHTML = `✔ ${escHtml(msg)}`;
  } else {
    div.innerHTML = escHtml(msg);
  }
  panel.appendChild(div);
  panel.scrollTop = panel.scrollHeight;
}

/**
 * Registra a conclusão no painel de log.
 * @param {HTMLElement} panel
 * @param {string} [msg='Concluído']
 */
function finishLog(panel, msg = 'Concluído') {
  clearSpinner(panel);
  const div = document.createElement('div');
  div.className = 'log-line done-line';
  div.innerHTML = `✔ ${escHtml(msg)}`;
  panel.appendChild(div);
}

/**
 * Registra um erro no painel de log.
 * @param {HTMLElement} panel
 * @param {string} msg
 */
function errLog(panel, msg) {
  const div = document.createElement('div');
  div.className = 'log-line err';
  // `.log-line` colapsa quebras de linha. Recusas longas (a da recarga
  // automática tem três parágrafos) viram um bloco corrido sem isto.
  if (msg.includes('\n')) div.classList.add('multilinha');
  div.textContent = `✖ ${msg}`;
  panel.appendChild(div);
}

/**
 * Registra um aviso no painel de log.
 * @param {HTMLElement} panel
 * @param {string} msg
 */
function warnLog(panel, msg) {
  const div = document.createElement('div');
  div.className = 'log-line warn';
  div.textContent = `⚠ ${msg}`;
  panel.appendChild(div);
  panel.scrollTop = panel.scrollHeight;
}

// ── Reconexão SSE ────────────────────────────────────────────────────────────
/** Máximo de quedas CONSECUTIVAS antes de desistir e devolver o controle ao usuário. */
const MAX_RECONEXOES = 5;

/**
 * Espera antes da próxima tentativa de reconexão: 2 s dobrando a cada tentativa,
 * com teto de 30 s. Cinco tentativas cobrem cerca de um minuto de indisponibilidade,
 * o bastante para um restart do servidor.
 * @param {number} tentativa - 1 para a primeira tentativa.
 * @returns {number} Espera em milissegundos.
 * @example
 * calcularEsperaReconexao(1); // => 2000
 * calcularEsperaReconexao(9); // => 30000 (teto)
 */
function calcularEsperaReconexao(tentativa) {
  const n = Math.max(1, Number(tentativa) || 1);
  return Math.min(30_000, 2_000 * 2 ** (n - 1));
}

/**
 * Normaliza os parâmetros de `executarConteudo` para uma retomada após queda.
 *
 * Repetir os parâmetros originais quebraria a retomada de dois jeitos: `refazer`
 * zera `estadoAulas` no servidor e recomeçaria o curso do zero (a intenção de refazer
 * já foi cumprida na primeira conexão), e uma lista de aulas alvo faz o servidor
 * ignorar `aulaJaCompleta`, devolvendo à fila as que já ficaram prontas.
 *
 * Quando a lista alvo inteira já ficou pronta, devolve `null` — e não `{}`, que para o
 * servidor significa "gere tudo que não está completo" e colocaria na fila aulas que o
 * usuário nunca pediu nesta rodada.
 * @param {{aulas: (number[]|undefined), refazer: (boolean|undefined)}} [original={}] - Parâmetros da chamada que caiu.
 * @param {Object<string, {estado: string}>} [estadoAulas={}] - Estado por aula (chave `"07"`), como em `state.estadoAulas`.
 * @returns {?{aulas: (number[]|undefined), refazer: (boolean|undefined)}} Parâmetros da retomada, ou `null` se não restou nada a gerar.
 * @example
 * parametrosDaRetomada({ refazer: true }, estado);        // => {}
 * parametrosDaRetomada({ aulas: [3, 7] }, { '03': { estado: 'completa' } }); // => { aulas: [7] }
 * parametrosDaRetomada({ aulas: [3] }, { '03': { estado: 'completa' } });    // => null
 */
function parametrosDaRetomada(original = {}, estadoAulas = {}) {
  const pronta = (n) => ['completa', 'curta'].includes(estadoAulas?.[String(n).padStart(2, '0')]?.estado);
  if (original.aulas?.length) {
    const pendentes = original.aulas.filter(n => !pronta(n));
    return pendentes.length ? { aulas: pendentes } : null;
  }
  return {};
}

// ── Renderiza markdown básico ────────────────────────────────────────────────
/**
 * Escapa os caracteres especiais de HTML, **incluindo aspas**: o valor é
 * interpolado tanto em texto quanto dentro de atributos delimitados por aspas
 * duplas, e boa parte do que passa aqui (ids do catálogo de temas, URLs e
 * títulos de fontes, títulos de aula) é escolhida pelo modelo a partir de
 * resultados de busca na web — conteúdo não confiável.
 *
 * Sem escapar a aspa, um valor como `a" onerror="x` fecha o atributo e
 * introduz um handler de evento na mesma origem que guarda o cookie de sessão.
 * Equivalente a `esc` (`public/markdown.js`) e `orcEsc` (`public/orcamento.js`):
 * os três escapam os mesmos cinco caracteres e tratam `null`/`undefined` do
 * mesmo jeito. Quem garante isso é `tests/unit/esc-html.test.js`, que recorta
 * as três funções dos arquivos e as executa — até 2026-12-08 ele só procurava
 * entidades no texto do arquivo, e por isso ficou verde com os três diferentes.
 * @param {*} s - Qualquer valor; `null`/`undefined` viram string vazia.
 * @returns {string} HTML seguro para interpolar em texto ou em atributo.
 * @example
 * escHtml('a" onerror="x');  // => 'a&quot; onerror=&quot;x'
 */
function escHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Devolve a URL apenas se ela usar esquema http/https; caso contrário, `#`.
 *
 * Existe porque `escHtml` não protege `href`: escapar aspas não impede um
 * `javascript:` de virar link clicável na mesma origem que guarda o cookie de
 * sessão. O renderizador de Markdown do projeto já faz essa restrição
 * (`public/markdown.js`, as regex de link e de URL solta); os dois sinks que
 * montam o painel de fontes tinham ficado de fora.
 *
 * Exploração realista hoje é baixa — o único produtor é o `url_citation` da
 * Responses API, e o resto exigiria o usuário editar à mão o próprio
 * `scr/pesquisa.json`. A restrição vai no SINK e não no ingest porque assim ela
 * também alcança os `pesquisa.json` já gravados em disco.
 * @param {*} u - URL vinda de uma fonte de pesquisa.
 * @returns {string} A URL, ou `'#'` se o esquema não for http/https.
 * @example
 * urlSegura('https://exemplo.com');  // => 'https://exemplo.com'
 * urlSegura('javascript:alert(1)');  // => '#'
 */
function urlSegura(u) {
  return /^https?:\/\//i.test(String(u ?? '')) ? String(u) : '#';
}

/**
 * Custo real da etapa (tokens e USD, calculados no servidor a partir do usage)
 * e, com o Langfuse ligado, o link do trace — enviados no evento `done`.
 * @param {HTMLElement} panel
 * @param {Object} msg - Evento `done` com `tokens`, `custoUsd` e `traceUrl`.
 */
function mostrarCustoEtapa(panel, msg) {
  if (!panel || !msg || !msg.traceId || typeof msg.custoUsd === 'undefined') return;
  const custo = msg.custoUsd === null ? 'custo indisponível (modelo sem preço cadastrado)' : `US$ ${msg.custoUsd.toFixed(4)}`;
  const div = document.createElement('div');
  div.className = 'log-line';
  div.appendChild(document.createTextNode(`💲 Custo desta etapa: ${custo} · ${(msg.tokens || 0).toLocaleString('pt-BR')} tokens`));
  if (/^https?:\/\//.test(msg.traceUrl || '')) {
    div.appendChild(document.createTextNode(' · '));
    const a = document.createElement('a');
    a.href = msg.traceUrl;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'ver trace no Langfuse';
    div.appendChild(a);
  }
  panel.appendChild(div);
  panel.scrollTop = panel.scrollHeight;
  atualizarEstimativas();
}

// ── SSE streaming genérico ───────────────────────────────────────────────────
/**
 * Abre um `EventSource` para uma rota SSE e trata os eventos padrão: `progress` e
 * `warning` no log, `token` no resultado (Markdown renderizado), `site` nas fontes,
 * `done` e `error` nos callbacks. Eventos da governança de custo são repassados
 * ao painel de orçamento.
 * @param {string} url - Rota SSE (ex.: `/api/plano-ensino`).
 * @param {Object} opcoes
 * @param {HTMLElement} opcoes.logPanel - Painel de log da etapa.
 * @param {string} opcoes.resultEl - `id` do elemento que recebe o texto.
 * @param {function(Object): void} [opcoes.onSite] - Fonte citada.
 * @param {function(Object): void} [opcoes.onDone] - Conclusão (evento `done`).
 * @param {function(Object): void} [opcoes.onError] - Erro.
 * @param {function(): void} [opcoes.onRetomar] - Reexecuta a etapa depois de o usuário
 *   decidir sobre uma pausa de orçamento ou um disparo do disjuntor. Sem ele, a etapa
 *   precisa ser acionada de novo manualmente.
 * @param {function(number): void} [opcoes.aoReconectar] - Refaz a chamada depois de uma
 *   queda de conexão, recebendo o número da tentativa. Sem ele, a queda vira erro
 *   definitivo. Passar isto não exige que o servidor retome de onde parou: basta que
 *   repetir a chamada seja seguro (a prévia, por exemplo, refaz a aula inteira).
 * @param {string} [opcoes.dicaReconexaoEsgotada] - O que dizer quando as tentativas
 *   acabam. O padrão aponta para "↻ Retomar geração", que só existe na Etapa 5.
 * @param {number} [opcoes.tentativaAtual=0] - Quedas consecutivas já ocorridas, propagado
 *   pela própria reconexão. Zera ao primeiro evento recebido, para que uma geração longa
 *   com quedas espaçadas não esgote o teto.
 * @returns {EventSource}
 */
function streamSSE(url, { logPanel, resultEl, onSite, onDone, onError, onDivergencia, onAulasNaoCabem, onRetomar, aoReconectar,
  tentativaAtual = 0,
  dicaReconexaoEsgotada = 'Confira se o servidor está no ar e use "↻ Retomar geração" para continuar de onde parou.' }) {
  const resultArea = document.getElementById(resultEl);
  resultArea.innerHTML = '';
  resultArea.classList.add('active');

  let fullText = '';
  let rafHandle = null;
  let decisaoPendente = null; // pausa por orçamento / disjuntor: a decisão abre depois do evento de erro
  let quedas = tentativaAtual;
  let encerrado = false; // done/error: a queda posterior do stream não é falha de conexão

  // Agrupa (coalesce) qualquer quantidade de eventos 'token' chegados entre
  // frames em uma única atualização de DOM, evitando custo O(n²) ao
  // re-renderizar o texto acumulado inteiro a cada delta recebido do servidor.
  function scheduleRender() {
    if (rafHandle !== null) return;
    rafHandle = requestAnimationFrame(() => {
      rafHandle = null;
      resultArea.innerHTML = renderMarkdown(fullText);
      resultArea.scrollTop = resultArea.scrollHeight;
    });
  }

  function cancelScheduledRender() {
    if (rafHandle !== null) {
      cancelAnimationFrame(rafHandle);
      rafHandle = null;
    }
  }

  const es = new EventSource(url);

  es.onmessage = e => {
    const msg = JSON.parse(e.data);
    // A conexão entregou dados: a sequência de falhas consecutivas termina aqui.
    quedas = 0;

    if (msg.type === 'progress') {
      if (msg.message === 'Concluído') {
        finishLog(logPanel, msg.message);
      } else {
        addLog(logPanel, msg.message);
      }
    } else if (msg.type === 'site' && onSite) {
      onSite(msg);
    } else if (msg.type === 'token') {
      fullText += msg.text;
      scheduleRender();
    } else if (msg.type === 'done') {
      encerrado = true;
      cancelScheduledRender();
      clearSpinner(logPanel);
      mostrarCustoEtapa(logPanel, msg);
      fullText = msg.fullText;
      resultArea.innerHTML = renderMarkdown(fullText);
      resultArea.scrollTop = resultArea.scrollHeight;
      es.close();
      refreshTokenCounter();
      if (onDone) onDone(fullText, msg);
    } else if (msg.type === 'aulas_nao_cabem') {
      // Nem erro nem conclusão: a divisão do curso não fecha a carga horária e a
      // decisão é do usuário. A etapa parou ANTES de gerar qualquer plano, então
      // nada foi gasto no laço — e nada foi gravado para ser aproveitado depois.
      encerrado = true;
      cancelScheduledRender();
      clearSpinner(logPanel);
      warnLog(logPanel, msg.message || 'A divisão do curso não fecha a carga horária.');
      es.close();
      refreshTokenCounter();
      if (onAulasNaoCabem) onAulasNaoCabem(msg);
    } else if (msg.type === 'divergencia') {
      // A etapa parou ANTES de gastar as buscas: nome ou público-alvo descrevem
      // assunto diverso dos objetivos. Não é erro nem conclusão — é decisão do
      // usuário, e o stream fecha aqui (sem reconexão automática).
      encerrado = true;
      cancelScheduledRender();
      clearSpinner(logPanel);
      warnLog(logPanel, msg.message || 'Os campos de identificação não descrevem o assunto dos objetivos.');
      es.close();
      refreshTokenCounter();
      if (onDivergencia) onDivergencia(msg);
    } else if (msg.type === 'warning') {
      warnLog(logPanel, msg.text);
    } else if (['alerta_orcamento', 'perfil_alterado', 'pausado_orcamento', 'disjuntor'].includes(msg.type)) {
      const decidir = tratarEventoOrcamento(msg, logPanel);
      if (decidir) decisaoPendente = decidir;
    } else if (msg.type === 'error') {
      encerrado = true;
      cancelScheduledRender();
      clearSpinner(logPanel);
      errLog(logPanel, msg.message);
      es.close();
      refreshTokenCounter();
      // O servidor recusou por não haver projeto na sessão: reconstrói a sessão
      // a partir do disco — e, não dando, acende a faixa de aviso, senão a
      // recusa some no log e o usuário tenta de novo em vão. A etapa já falhou
      // quando este evento chega: não há stream vivo para a recarga atrapalhar.
      if (msg.semProjeto) avisarSessaoPerdida();
      if (onError) onError(msg.message, msg);
      if (decisaoPendente) {
        const decidir = decisaoPendente;
        decisaoPendente = null;
        // A decisão devolve `true` quando o usuário liberou a continuação: nesse caso a
        // etapa recomeça sozinha, em vez de pedir que ele ache o botão de novo.
        decidir().then(seguir => { if (seguir && onRetomar) onRetomar(); });
      }
    }
  };

  es.onerror = () => {
    if (encerrado) return; // `done`/`error` já fecharam o stream: isto é só o fim do socket
    cancelScheduledRender();
    clearSpinner(logPanel); // sem isto a última linha de progresso gira para sempre
    es.close();
    refreshTokenCounter();

    // Disjuntor ou pausa de orçamento: o servidor avisou e derrubou a conexão em
    // seguida. Quem manda é a decisão do usuário, não a reconexão automática.
    if (decisaoPendente) {
      const decidir = decisaoPendente;
      decisaoPendente = null;
      if (onError) onError('Erro de conexão');
      decidir().then(seguir => { if (seguir && onRetomar) onRetomar(); });
      return;
    }

    if (!aoReconectar || quedas >= MAX_RECONEXOES) {
      errLog(logPanel, aoReconectar
        ? `Conexão perdida ${MAX_RECONEXOES} vezes seguidas. ${dicaReconexaoEsgotada}`
        : 'Erro de conexão com o servidor.');
      if (onError) onError('Erro de conexão');
      return;
    }

    const tentativa = quedas + 1;
    const espera = calcularEsperaReconexao(tentativa);
    warnLog(logPanel, `Conexão perdida — retomando em ${Math.round(espera / 1000)}s (tentativa ${tentativa} de ${MAX_RECONEXOES}).`);
    setTimeout(() => aoReconectar(tentativa), espera);
  };

  return es;
}

// ── STEP 0 — Base Pedagógica ─────────────────────────────────────────────────

/**
 * Mostra uma das seções do assistente BNCC (Etapa 0) e esconde as demais.
 * @param {('bnccQ1'|'bnccQ2'|'bnccNivel'|'bnccItensContainer')} id
 */
function showBnccSection(id) {
  ['bnccQ1','bnccQ2','bnccNivel','bnccItensContainer'].forEach(s => {
    document.getElementById(s).style.display = s === id ? 'block' : 'none';
  });
}

// Pergunta 1: alinhar à BNCC?
document.getElementById('btnBnccSim').addEventListener('click', () => {
  state.bncc.ativo = true;
  showBnccSection('bnccQ2');
});

document.getElementById('btnBnccNao').addEventListener('click', async () => {
  await fetch('/api/bncc/pular', { method: 'POST' });
  state.bncc = { ativo: false, publico: null, nivel: null, itens: [] };
  showBnccSection(null);
  markDone(0);
  goStep(1);
});

// Pergunta 2: Ed. Básica ou adultos?
document.getElementById('btnPublicoBasica').addEventListener('click', () => {
  state.bncc.publico = 'basica';
  showBnccSection('bnccNivel');
});

document.getElementById('btnPublicoAdulto').addEventListener('click', async () => {
  state.bncc.publico = 'adulto';
  state.bncc.nivel = 'competencias';
  document.getElementById('bnccItensTitle').textContent = 'Selecione as competências BNCC aplicáveis';
  await carregarItensKBNCC('competencias');
});

// Seletor de nível (EF1, EF2, EM)
document.querySelectorAll('.bncc-nivel-btn').forEach(btn => {
  btn.addEventListener('click', async () => {
    document.querySelectorAll('.bncc-nivel-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    state.bncc.nivel = btn.dataset.nivel;
    const labelMap = { ef1: 'EF1 — Fundamental 1', ef2: 'EF2 — Fundamental 2', em: 'Ensino Médio' };
    document.getElementById('bnccItensTitle').textContent = `Habilidades BNCC — ${labelMap[btn.dataset.nivel]}`;
    await carregarItensKBNCC(btn.dataset.nivel);
  });
});

/**
 * Carrega e lista as competências ou habilidades BNCC de um nível (`GET /api/bncc`).
 * @param {string} nivelOuTipo - `ef1`, `ef2`, `em` ou `competencias`.
 * @returns {Promise<void>}
 */
async function carregarItensKBNCC(nivelOuTipo) {
  const param = nivelOuTipo === 'competencias' ? 'tipo=competencias' : `nivel=${nivelOuTipo}`;
  try {
    const r = await fetch(`/api/bncc?${param}`);
    const data = await r.json();
    const lista = document.getElementById('bnccItensList');
    lista.innerHTML = '';
    (data.itens || []).forEach(item => {
      const label = document.createElement('label');
      label.className = 'bncc-item';
      label.innerHTML =
        `<input type="checkbox" value="${escHtml(item.id)}" data-descricao="${escHtml(item.descricao)}" ` +
        `data-codigo="${escHtml(item.codigo || item.id)}">` +
        `<span><strong>${escHtml(item.codigo || item.titulo || item.id)}</strong> — ${escHtml(item.descricao)}</span>`;
      lista.appendChild(label);
    });
    showBnccSection('bnccItensContainer');
  } catch (err) {
    alert('Erro ao carregar dados BNCC: ' + err.message);
  }
}

// Confirmar seleção BNCC
document.getElementById('btnConfirmarBncc').addEventListener('click', async () => {
  const checks = document.querySelectorAll('#bnccItensList input[type=checkbox]:checked');
  if (!checks.length) {
    alert('Selecione ao menos um item antes de confirmar.');
    return;
  }
  const itens = Array.from(checks).map(c => ({ id: c.value, codigo: c.dataset.codigo, descricao: c.dataset.descricao }));
  state.bncc.itens = itens;

  try {
    await fetch('/api/bncc/selecionar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ publico: state.bncc.publico, nivel: state.bncc.nivel, itens })
    });
    showBnccSection(null);
    markDone(0);
    goStep(1);
  } catch (err) {
    alert('Erro ao salvar seleção BNCC: ' + err.message);
  }
});

document.getElementById('btnPularEtapa0').addEventListener('click', async () => {
  await fetch('/api/bncc/pular', { method: 'POST' });
  goStep(1);
});

// ── STEP 1 — Config ──────────────────────────────────────────────────────────
/**
 * Campos condicionais por modalidade: distribuição híbrida (só híbrido) e
 * carga síncrona por aula (só EaD).
 */
function atualizarCamposModalidade() {
  const m = document.getElementById('modalidade').value;
  document.getElementById('grupoDistribuicaoHibrida').style.display = m === 'híbrido' ? '' : 'none';
  document.getElementById('grupoCargaSincrona').style.display = m === 'EaD' ? '' : 'none';
}
document.getElementById('modalidade').addEventListener('change', atualizarCamposModalidade);

// Escolha de exemplos (Etapa 5): exclusividade das caixas e dica em tempo real.
document.querySelectorAll('.exemplos-escopo').forEach(cb => {
  cb.addEventListener('change', () => sincronizarEscopoExemplos(cb));
});
document.getElementById('exemplosQtd')?.addEventListener('change', () => sincronizarEscopoExemplos());
sincronizarEscopoExemplos();

/**
 * Salva a configuração e encadeia a geração da metodologia — não navega para a
 * Etapa 2 ainda; isso só acontece na confirmação (btnSalvarMetodologia).
 * @param {HTMLButtonElement} triggerBtn - Botão que disparou a ação (desabilitado durante a geração).
 * @returns {Promise<void>}
 */
/**
 * Valida carga horária e duração por aula antes de enviar a configuração.
 * As duas decidem o número de aulas do curso (`carga * 60 / duracao`); vazias ou
 * fora de faixa, o servidor recusa — e, antes desta mudança, aceitava e gerava
 * um curso de uma aula só.
 * @param {string} carga - Horas totais.
 * @param {string} duracao - Minutos por aula.
 * @returns {?string} Mensagem de erro, ou `null` se estiver tudo certo.
 * @example
 * validarCargaDuracao('', '120'); // 'Informe a carga horária total...'
 */
function validarCargaDuracao(carga, duracao) {
  const faixas = [
    { valor: carga, nome: 'carga horária total', unidade: 'horas', min: 1, max: 999 },
    { valor: duracao, nome: 'duração por aula', unidade: 'minutos', min: 15, max: 480 }
  ];
  for (const f of faixas) {
    const texto = String(f.valor ?? '').trim();
    const num = Number(texto);
    if (!texto || !Number.isFinite(num)) {
      return `Informe a ${f.nome} em ${f.unidade} (número entre ${f.min} e ${f.max}).`;
    }
    if (num < f.min || num > f.max) {
      return `A ${f.nome} deve ficar entre ${f.min} e ${f.max} ${f.unidade} (recebido: ${num}).`;
    }
  }
  return null;
}

async function salvarConfigEGerarMetodologia(triggerBtn) {
  const config = {
    nome: document.getElementById('nome').value.trim(),
    publico: document.getElementById('publico').value.trim(),
    carga: document.getElementById('carga').value,
    duracao: document.getElementById('duracao').value,
    nivel: Array.from(document.querySelectorAll('.nivel-check:checked')).map(cb => cb.value).join(','),
    objetivos: document.getElementById('objetivos').value.trim(),
    modalidade: document.getElementById('modalidade').value,
    // Campos condicionais por modalidade — só enviados quando a modalidade os exibe
    distribuicaoHibrida: document.getElementById('modalidade').value === 'híbrido'
      ? document.getElementById('distribuicaoHibrida').value.trim() : '',
    cargaSincronaPorAula: document.getElementById('modalidade').value === 'EaD'
      ? document.getElementById('cargaSincronaPorAula').value.trim() : '',
    proporcaoTeoricoPratico: document.getElementById('proporcaoTeoricoPratico').value.trim(),
    preRequisitos: document.getElementById('preRequisitos').value.trim(),
    pastaProjeto: document.getElementById('pastaProjeto').value.trim()
  };

  if (!document.querySelectorAll('.nivel-check:checked').length) {
    document.getElementById('nivelHint').style.display = '';
    return;
  }
  document.getElementById('nivelHint').style.display = 'none';

  // `required`/`min`/`max` do HTML não valem aqui: a configuração é enviada por
  // `fetch`, e a validação nativa só roda no submit de um <form>. Carga vazia
  // chegava ao servidor como 0 e o curso inteiro virava UMA aula, em silêncio.
  const erroFaixa = validarCargaDuracao(config.carga, config.duracao);
  if (erroFaixa) {
    alert(erroFaixa);
    document.getElementById(erroFaixa.includes('duração') ? 'duracao' : 'carga').focus();
    return;
  }

  const originalLabel = triggerBtn.textContent;
  triggerBtn.disabled = true;
  triggerBtn.textContent = 'Gerando...';

  try {
    const r = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(config)
    });
    if (!r.ok) {
      const data = await r.json().catch(() => ({}));
      throw new Error(data.error || 'Erro ao salvar configuração');
    }

    // A configuração foi aceita: daqui em diante o navegador sabe voltar a este
    // projeto se o servidor reiniciar.
    lembrarPastaProjeto(config.pastaProjeto);
    // Estes campos acabaram de ir para o disco; os das Etapas 2–4 não foram, e
    // por isso continuam protegidos de uma restauração automática.
    esquecerCamposEditados(CAMPOS_CONFIG_RESTAURAVEIS);

    const rMet = await fetch('/api/metodologia');
    if (!rMet.ok) {
      const err = await rMet.json().catch(() => ({}));
      throw new Error(err.error || 'Erro ao gerar metodologia');
    }
    const data = await rMet.json();
    document.getElementById('metodologiaResult').innerHTML = renderMarkdown(data.metodologia || '');
    document.getElementById('metodologiaResultCard').style.display = 'block';
    refreshTokenCounter();
  } catch (err) {
    alert('Erro: ' + err.message);
  } finally {
    triggerBtn.disabled = false;
    triggerBtn.textContent = originalLabel;
  }
}

document.getElementById('configForm').addEventListener('submit', async e => {
  e.preventDefault();
  await salvarConfigEGerarMetodologia(document.getElementById('btnGerarMetodologia'));
});

document.getElementById('btnRegenerarMetodologia').addEventListener('click', async () => {
  await salvarConfigEGerarMetodologia(document.getElementById('btnRegenerarMetodologia'));
});

document.getElementById('btnSalvarMetodologia').addEventListener('click', async () => {
  const btn = document.getElementById('btnSalvarMetodologia');
  const originalLabel = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Salvando...';
  try {
    const r = await fetch('/api/metodologia/confirmar', { method: 'POST' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ao confirmar metodologia');
    refreshTokenCounter();
    markDone(1);
    goStep(2);
  } catch (err) {
    alert('Erro: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = originalLabel;
  }
});

// ── STEP 2 — Pesquisa ────────────────────────────────────────────────────────
/**
 * Etapa 2 — executa a pesquisa web geral (`/api/search`) e exibe as fontes citadas.
 * @param {Object} [opcoes]
 * @param {boolean} [opcoes.semBusca=false] - Usa a pesquisa sem web (só por decisão do usuário,
 *   após falha da busca; o resultado fica rotulado).
 * @param {boolean} [opcoes.confirmarDivergencia=false] - O usuário viu o aviso de que nome ou
 *   público-alvo descrevem outro assunto e mandou pesquisar assim mesmo.
 */
async function executarPesquisa({ semBusca = false, confirmarDivergencia = false } = {}) {
  // A confirmação de saldo vem ANTES de mexer na tela: abrir o painel de log e
  // só depois perguntar deixaria a etapa com cara de iniciada se o usuário
  // cancelasse. A pesquisa sem web também passa aqui — ela gasta menos, mas gasta.
  if (!(await confirmarEstimativa('pesquisa-curso'))) return;
  const topicos = encodeURIComponent(document.getElementById('topicos').value.trim());
  const limite = document.getElementById('limite').value || 3;

  state.sites = [];
  document.getElementById('searchResultCard').style.display = 'block';
  document.getElementById('sitesContainer').style.display = 'none';
  document.getElementById('sitesList').innerHTML = '';
  document.getElementById('searchActions').style.display = 'none';
  document.getElementById('searchFalhaAcoes')?.remove();
  document.getElementById('searchDivergencia')?.remove();

  const logPanel = initLog('logSearch');
  document.getElementById('btnSearch').disabled = true;

  const url = `/api/search?topicos=${topicos}&limite=${limite}${semBusca ? '&semBusca=1' : ''}` +
    `${confirmarDivergencia ? '&confirmarDivergencia=1' : ''}`;

  streamSSE(url, {
    logPanel,
    resultEl: 'resultSearch',
    onSite(site) {
      state.sites.push(site);
      const container = document.getElementById('sitesContainer');
      const list = document.getElementById('sitesList');
      container.style.display = 'block';

      const item = document.createElement('div');
      item.className = 'site-item';
      // Sem favicon de terceiro: a versão anterior buscava o ícone em
      // google.com/s2/favicons, uma requisição por fonte, o que mandava ao
      // Google a sequência de domínios pesquisados — ou seja, o tema do curso em
      // elaboração. Numa ferramenta local-first isso não se paga por um ícone de
      // 16px. Era a única requisição a terceiro que a interface fazia, e é por
      // isso que a CSP pôde fechar `img-src` em `'self' data:`.
      item.innerHTML =
        `<a href="${escHtml(urlSegura(site.url))}" target="_blank" rel="noopener">${escHtml(site.title || site.url)}</a>`;
      list.appendChild(item);
    },
    onDone() {
      document.getElementById('searchActions').style.display = 'flex';
      document.getElementById('btnSearch').disabled = false;
      markDone(2);
    },
    onDivergencia(msg) {
      document.getElementById('btnSearch').disabled = false;
      const itens = (msg.campos || []).map(c => {
        const rotulo = c.campo === 'nome' ? 'Nome do curso' : 'Público-alvo';
        return `<li><strong>${escHtml(rotulo)}:</strong> "${escHtml(c.texto)}" — ${escHtml(c.motivo)}</li>`;
      }).join('');
      const painel = document.createElement('div');
      painel.id = 'searchDivergencia';
      painel.style.cssText = 'padding:10px;background:#fff3cd;border:1px solid #ffc107;' +
        'border-radius:4px;margin-top:8px;font-size:0.9rem';
      painel.innerHTML =
        '<p style="margin:0 0 6px"><strong>⚠️ Nenhuma busca foi feita ainda.</strong> ' +
        'Os campos de identificação do curso não descrevem o assunto dos objetivos.</p>' +
        (msg.assunto ? `<p style="margin:0 0 6px">Pelos objetivos, o curso trata de: <em>${escHtml(msg.assunto)}</em>.</p>` : '') +
        `<ul style="margin:0 0 8px;padding-left:18px">${itens}</ul>` +
        '<p style="margin:0 0 8px">A pesquisa usa os objetivos como assunto. Corrija os campos na ' +
        'Etapa 1 se estiverem errados — eles aparecem nos documentos gerados.</p>' +
        '<div class="btn-row" style="justify-content:flex-start">' +
          '<button class="btn btn-secondary" id="btnDivergenciaConfirmar">✅ Pesquisar assim mesmo</button>' +
          '<button class="btn btn-secondary" id="btnDivergenciaCorrigir">✏️ Corrigir na Etapa 1</button>' +
        '</div>';
      document.getElementById('logSearch').after(painel);
      document.getElementById('btnDivergenciaConfirmar')
        .addEventListener('click', () => executarPesquisa({ confirmarDivergencia: true }));
      document.getElementById('btnDivergenciaCorrigir').addEventListener('click', () => {
        document.getElementById('step1')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        document.getElementById('nome')?.focus();
      });
    },
    onError(_mensagem, msg) {
      document.getElementById('btnSearch').disabled = false;
      addLog(logPanel, '💡 Tente novamente ou avance para a Etapa 3 — a pesquisa pode ser pulada.');
      // Nada foi gravado: oferece decisão explícita entre repetir a busca e
      // continuar sem pesquisa web (texto do modelo, gravado com selo).
      if (msg?.semPesquisaDisponivel) {
        const acoes = document.createElement('div');
        acoes.id = 'searchFalhaAcoes';
        acoes.className = 'btn-row';
        acoes.style.justifyContent = 'flex-start';
        acoes.innerHTML =
          '<button class="btn btn-secondary" id="btnPesquisaTentarNovamente">🔁 Tentar novamente</button>' +
          '<button class="btn btn-secondary" id="btnPesquisaSemWeb">⚠️ Continuar sem pesquisa web</button>';
        document.getElementById('logSearch').after(acoes);
        document.getElementById('btnPesquisaTentarNovamente').addEventListener('click', () => executarPesquisa());
        document.getElementById('btnPesquisaSemWeb').addEventListener('click', () => executarPesquisa({ semBusca: true }));
      }
    }
  });
}

document.getElementById('btnSearch').addEventListener('click', () => executarPesquisa());

// ── STEP 2.5 — Curadoria de Temas ────────────────────────────────────────────
let catalogoLocal = {}; // id → { selecionado, nivel }

// Conjunto de ids selecionados na última confirmação bem-sucedida da curadoria,
// ou `null` enquanto nada foi confirmado nesta sessão. Serve para saber se o
// plano de ensino em disco ainda corresponde à seleção — ver `confirmarTemas`.
let temasConfirmados = null;

/**
 * Ids dos temas marcados no estado local da curadoria.
 * @returns {Set<string>} Conjunto de ids selecionados.
 */
function idsSelecionadosDaCuradoria() {
  return new Set(Object.entries(catalogoLocal).filter(([, v]) => v.selecionado).map(([id]) => id));
}

/**
 * Devolve o botão de confirmar temas ao estado habilitado e limpa o erro pendente
 * da curadoria.
 *
 * Chamado a cada alteração da seleção — checkbox, nível ou tema complementar
 * acrescentado. O botão nasce desabilitado no HTML e `confirmarTemas` o desabilita
 * enquanto o POST está em voo; sem esta liberação, quem voltasse à Etapa 2.5 para
 * ajustar os temas — o caminho que o painel da Etapa 4 indica quando a divisão não
 * fecha a carga horária — ficaria sem como confirmar a nova seleção, e só sairia
 * dali refazendo a consolidação, que é pesquisa web paga.
 * @returns {void}
 */
function liberarConfirmacaoDeTemas() {
  const botao = document.getElementById('btnConfirmarTemas');
  if (botao) botao.disabled = false;
  const alerta = document.getElementById('alertaCuradoria');
  if (alerta) alerta.style.display = 'none';
}

/**
 * Níveis marcados no filtro da curadoria de temas.
 * @returns {string[]}
 */
function getNiveisSelecionados() {
  return ['basico', 'intermediario', 'avancado']
    .filter(n => {
      const id = 'nivel' + n.charAt(0).toUpperCase() + n.slice(1);
      return document.getElementById(id)?.checked;
    });
}

/**
 * extração SSE — ao concluir, encadeia consolidação automaticamente
 * @param {HTMLElement} logPanel
 * @param {HTMLButtonElement} btnGerar
 */
function executarExtracao(logPanel, btnGerar) {
  const es = new EventSource('/api/curadoria/extrair');
  es.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'progress') {
      addLog(logPanel, msg.message);
    } else if (msg.type === 'done') {
      addLog(logPanel, `Extração concluída — ${msg.totalTopicos || 0} tópico(s). Gerando catálogo...`);
      es.close();
      refreshTokenCounter();
      executarConsolidacao(getNiveisSelecionados(), logPanel, btnGerar);
    } else if (msg.type === 'error') {
      errLog(logPanel, msg.message);
      es.close();
      btnGerar.disabled = false;
    }
  };
  es.onerror = () => {
    errLog(logPanel, 'Erro de conexão ao extrair tópicos.');
    es.close();
    btnGerar.disabled = false;
  };
}

/**
 * consolidação SSE; renderiza tabela ao done
 * @param {string[]} niveis
 * @param {HTMLElement} logPanel
 * @param {HTMLButtonElement} btnAtivo
 */
function executarConsolidacao(niveis, logPanel, btnAtivo) {
  const niveisQuery = encodeURIComponent((niveis && niveis.length ? niveis : ['basico']).join(','));
  const es = new EventSource(`/api/curadoria/consolidar?niveis=${niveisQuery}`);
  es.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'progress') {
      addLog(logPanel, msg.message);
    } else if (msg.type === 'done') {
      finishLog(logPanel, `Catálogo gerado com ${msg.totalTemas || 0} tema(s).`);
      es.close();
      if (btnAtivo) btnAtivo.disabled = false;
      document.getElementById('btnRegenerarCatalogo').style.display = '';
      refreshTokenCounter();
      if (msg.catalogo?.temas) renderizarCatalogo(msg.catalogo);
    } else if (msg.type === 'error') {
      errLog(logPanel, msg.message);
      es.close();
      if (btnAtivo) btnAtivo.disabled = false;
    }
  };
  es.onerror = () => {
    errLog(logPanel, 'Erro de conexão ao consolidar catálogo.');
    es.close();
    if (btnAtivo) btnAtivo.disabled = false;
  };
}

/**
 * task 10.3 — renderiza tabela de temas com checkboxes e dropdowns de nível
 * @param {{temas: Object[]}} catalogo - Catálogo consolidado.
 */
/**
 * Selo de procedência por valor de `origem` do catálogo. A origem mais forte que um
 * tema pode ter — ter sido declarado nos objetivos do curso — não tinha selo: o
 * rótulo só distinguia `complementar`, e um tema dos objetivos aparecia como
 * "pesquisa", escondendo do usuário a informação mais útil para decidir.
 * @type {Object<string, string>}
 */
const SELO_ORIGEM = {
  objetivo: '🎯 objetivo',
  complementar: '🔍 complementar',
  pesquisa: '📄 pesquisa'
};

/**
 * Apaga da tela o catálogo de temas da Etapa 2.5 e a seleção que o acompanha.
 *
 * Chamada ao carregar um projeto que não tem catálogo em disco. Sem ela, o
 * catálogo do projeto anterior continuava visível e clicável sobre uma sessão
 * que já era de outro projeto: em 10/12/2026 foi assim que um pedido de tema
 * complementar saiu contra um catálogo inexistente, e a recusa do servidor
 * chegou à tela como "Erro de conexão ao pesquisar tema.".
 *
 * Limpa também `temasConfirmados`, a referência de "o que foi confirmado antes":
 * mantida de um projeto para outro, ela faria a primeira confirmação do projeto
 * novo acusar que o plano de ensino envelheceu, comparando conjuntos de cursos
 * diferentes.
 * @returns {void}
 * @example
 * if (!data.catalogoTemas?.temas?.length) limparCatalogoDaTela();
 */
function limparCatalogoDaTela() {
  catalogoLocal = {};
  temasConfirmados = null;
  const tbody = document.getElementById('tbodyCatalogo');
  if (tbody) tbody.innerHTML = '';
  const card = document.getElementById('catalogoCard');
  if (card) card.style.display = 'none';
  const regenerar = document.getElementById('btnRegenerarCatalogo');
  if (regenerar) regenerar.style.display = 'none';
  const aviso = document.getElementById('avisoTemasMudaram');
  if (aviso) aviso.style.display = 'none';
  unmarkDone(25);
}

function renderizarCatalogo(catalogo) {
  catalogoLocal = {};
  (catalogo.temas || []).forEach(t => {
    catalogoLocal[t.id] = { selecionado: !!t.selecionado, nivel: t.nivel || 'basico' };
  });

  const tbody = document.getElementById('tbodyCatalogo');
  tbody.innerHTML = '';

  (catalogo.temas || []).forEach(t => {
    const tr = document.createElement('tr');
    tr.dataset.id = t.id;
    tr.dataset.selecionado = t.selecionado ? '1' : '0';
    tr.dataset.origem = t.origem || 'pesquisa';
    const freqPct = Math.round((t.frequencia || 0) * 100);
    const origemLabel = SELO_ORIGEM[t.origem] || SELO_ORIGEM.pesquisa;
    tr.innerHTML =
      `<td style="padding:6px 8px;text-align:center">` +
        `<input type="checkbox" data-id="${escHtml(t.id)}" ${t.selecionado ? 'checked' : ''} class="curadoria-check" />` +
      `</td>` +
      `<td style="padding:6px 8px">${escHtml(t.tema)}</td>` +
      `<td style="padding:6px 8px">` +
        `<select data-id="${escHtml(t.id)}" class="curadoria-nivel" style="font-size:0.85rem;padding:2px 4px">` +
          `<option value="basico" ${t.nivel === 'basico' ? 'selected' : ''}>Básico</option>` +
          `<option value="intermediario" ${t.nivel === 'intermediario' ? 'selected' : ''}>Intermediário</option>` +
          `<option value="avancado" ${t.nivel === 'avancado' ? 'selected' : ''}>Avançado</option>` +
        `</select>` +
      `</td>` +
      `<td style="padding:6px 8px;text-align:center">${freqPct}%</td>` +
      `<td style="padding:6px 8px;text-align:center">${(t.fontes || []).length}</td>` +
      `<td style="padding:6px 8px;font-size:0.8rem;color:#666">${origemLabel}</td>`;
    tbody.appendChild(tr);
  });

  document.getElementById('catalogoCard').style.display = 'block';
  document.getElementById('btnConfirmarTemas').disabled = false;
  // O catálogo em disco já carrega as decisões confirmadas antes, inclusive em
  // projeto restaurado: tratar essa seleção como a última confirmada evita avisar
  // que o plano de ensino envelheceu quando nada mudou.
  temasConfirmados = idsSelecionadosDaCuradoria();
  filtrarCatalogo('todos');
}

// task 10.4 — alerta inline para temas de alta cobertura ao desmarcar
document.getElementById('tbodyCatalogo').addEventListener('change', e => {
  const cb = e.target.closest('.curadoria-check');
  if (!cb) return;
  const id = cb.dataset.id;
  catalogoLocal[id].selecionado = cb.checked;
  cb.closest('tr').dataset.selecionado = cb.checked ? '1' : '0';
  liberarConfirmacaoDeTemas();

  if (!cb.checked && cb.closest('tr').dataset.origem === 'objetivo') {
    // A procedência mais forte que um tema pode ter: foi o usuário que declarou
    // esse assunto nos objetivos do curso.
    const alerta = document.getElementById('alertaCobertura');
    alerta.style.display = 'block';
    alerta.textContent = '⚠️ Este tema foi declarado nos objetivos do curso. ' +
      'Descartá-lo tira do curso um assunto que você mesmo pediu.';
  } else if (!cb.checked) {
    // busca frequência da linha na tabela (4ª célula, text = "N%")
    const cells = cb.closest('tr').querySelectorAll('td');
    const freqText = cells[3]?.textContent || '0%';
    const freq = parseInt(freqText) / 100;
    if (freq >= 0.5) {
      const alerta = document.getElementById('alertaCobertura');
      alerta.style.display = 'block';
      alerta.textContent = `⚠️ O tema desativado cobre ${Math.round(freq * 100)}% das consultas da pesquisa.`;
    }
  } else {
    // verificar se ainda há algum tema de alta frequência desmarcado
    const tds = document.querySelectorAll('#tbodyCatalogo tr[data-selecionado="0"] td:nth-child(4)');
    const temAlta = Array.from(tds).some(td => parseInt(td.textContent) >= 50);
    if (!temAlta) document.getElementById('alertaCobertura').style.display = 'none';
  }
});

// task 10.5 — dropdown de nível → atualiza estado local
document.getElementById('tbodyCatalogo').addEventListener('change', e => {
  const sel = e.target.closest('.curadoria-nivel');
  if (!sel) return;
  // O nível entra no payload e governa a profundidade do conteúdo: trocar o nível
  // sem confirmar perde a decisão igual a deixar um checkbox sem confirmar.
  catalogoLocal[sel.dataset.id].nivel = sel.value;
  liberarConfirmacaoDeTemas();
});

/**
 * task 10.6 — filtros de seleção
 * @param {string} filtro
 */
function filtrarCatalogo(filtro) {
  document.querySelectorAll('.filter-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.filtro === filtro);
  });
  document.querySelectorAll('#tbodyCatalogo tr').forEach(tr => {
    const sel = tr.dataset.selecionado === '1';
    if (filtro === 'todos') tr.style.display = '';
    else if (filtro === 'sugeridos') tr.style.display = sel ? '' : 'none';
    else if (filtro === 'descartados') tr.style.display = !sel ? '' : 'none';
  });
}

document.getElementById('catalogoCard').addEventListener('click', e => {
  const btn = e.target.closest('.filter-btn');
  if (btn) filtrarCatalogo(btn.dataset.filtro);
});

/**
 * task 10.7 — confirmar temas: valida, POST, habilita Etapa 3
 * @returns {Promise<void>}
 */
async function confirmarTemas() {
  const temas = Object.entries(catalogoLocal).map(([id, v]) => ({ id, selecionado: v.selecionado, nivel: v.nivel }));
  if (!temas.some(t => t.selecionado)) {
    document.getElementById('alertaCuradoria').style.display = 'block';
    document.getElementById('alertaCuradoria').textContent = 'Selecione ao menos um tema antes de confirmar.';
    return;
  }
  document.getElementById('alertaCuradoria').style.display = 'none';
  const btn = document.getElementById('btnConfirmarTemas');
  btn.disabled = true;
  try {
    const r = await fetch('/api/curadoria/confirmar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ temas })
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ao confirmar');
    avisarSePlanoDeEnsinoEnvelheceu(idsSelecionadosDaCuradoria());
    markDone(25);
    goStep(3);
  } catch (err) {
    document.getElementById('alertaCuradoria').style.display = 'block';
    document.getElementById('alertaCuradoria').textContent = 'Erro: ' + err.message;
  } finally {
    // A trava vale pela janela do POST, não depois dele. Soltar aqui, e não só no
    // `catch`, é o que permite voltar à Etapa 2.5, mexer na seleção e confirmar de
    // novo sem refazer a consolidação.
    btn.disabled = false;
  }
}

/**
 * Avisa na Etapa 3 que o plano de ensino ficou velho, quando a seleção de temas
 * confirmada agora difere da última confirmada.
 *
 * Compara conjuntos, não quantidades: trocar um tema por outro mantém o total e
 * muda o curso. O aviso vai para a Etapa 3 porque `confirmarTemas` navega para
 * lá em seguida — na Etapa 2.5 ele sairia de vista no mesmo instante — e porque
 * é ali que fica o botão que resolve. Na primeira confirmação da sessão não há
 * referência anterior nem plano de ensino a invalidar, e nada é dito.
 * @param {Set<string>} agora - Ids selecionados nesta confirmação.
 * @returns {void}
 * @example
 * avisarSePlanoDeEnsinoEnvelheceu(new Set(['T01', 'T04']));
 */
function avisarSePlanoDeEnsinoEnvelheceu(agora) {
  const aviso = document.getElementById('avisoTemasMudaram');
  const antes = temasConfirmados;
  temasConfirmados = agora;
  if (!aviso) return;
  if (!antes) { aviso.style.display = 'none'; return; }
  const mudou = antes.size !== agora.size || [...agora].some(id => !antes.has(id));
  if (!mudou) { aviso.style.display = 'none'; return; }
  aviso.style.display = 'block';
  aviso.textContent = '⚠️ A seleção de temas mudou. O plano de ensino abaixo ainda reflete a ' +
    'seleção anterior — regere-o antes de voltar à Etapa 4, senão a divisão em aulas ' +
    'vai ignorar a mudança.';
}

/** Quanto tempo a linha de um tema fica realçada (casa com `.tema-realcado`). */
const REALCE_TEMA_MS = 2400;

/**
 * Rola até a linha de um tema do catálogo e a realça por alguns segundos.
 *
 * Existe para a recusa por tema duplicado: o servidor devolve o tema inteiro no
 * evento `error` com `status: 409`, mas a tela só dizia "já existe" — e achar,
 * numa tabela de dezenas de linhas, o tema que se acabou de pedir ficava com o
 * usuário. O `id` para achá-la sempre chegou no evento; faltava usá-lo.
 *
 * A linha pode não existir (tela desatualizada em relação ao catálogo em disco):
 * nesse caso não faz nada, porque perder o realce é melhor que trocar a mensagem
 * útil por um erro de script.
 * @param {?string} id - `id` do tema no catálogo, como vem em `msg.tema.id`.
 * @returns {boolean} `true` se a linha foi encontrada e realçada.
 * @example
 * realcarTema('t07'); // rola até a linha do tema t07 e a destaca
 */
function realcarTema(id) {
  if (!id) return false;
  const tr = document.querySelector(`#tbodyCatalogo tr[data-id="${CSS.escape(id)}"]`);
  if (!tr) return false;
  tr.scrollIntoView({ block: 'center', behavior: 'smooth' });
  tr.classList.remove('tema-realcado');
  // Reinicia a animação: sem o reflow, pedir dois duplicados seguidos não a
  // dispara de novo na mesma linha.
  void tr.offsetWidth;
  tr.classList.add('tema-realcado');
  setTimeout(() => tr.classList.remove('tema-realcado'), REALCE_TEMA_MS);
  return true;
}

/**
 * task 10.8 — adicionar tema complementar via pesquisa SSE
 * @returns {Promise<void>}
 */
async function adicionarTemaComplementar() {
  const input = document.getElementById('inputNovoTema');
  const nome = input.value.trim();
  if (!nome) return;

  const statusEl = document.getElementById('statusTemaComplementar');
  const logEl = document.getElementById('logTemaComplementar');
  logEl.style.display = 'block';
  const logPanel = initLog('logTemaComplementar');
  statusEl.textContent = '';
  document.getElementById('btnAdicionarTema').disabled = true;

  const es = new EventSource(`/api/curadoria/pesquisa-complementar?tema=${encodeURIComponent(nome)}`);
  es.onmessage = e => {
    const msg = JSON.parse(e.data);
    if (msg.type === 'progress') {
      addLog(logPanel, msg.message);
    } else if (msg.type === 'done') {
      finishLog(logPanel, `Tema "${escHtml(msg.tema?.tema || nome)}" adicionado.`);
      es.close();
      input.value = '';
      document.getElementById('btnAdicionarTema').disabled = false;
      refreshTokenCounter();
      // adicionar nova linha na tabela sem re-renderizar tudo
      if (msg.tema) {
        const t = msg.tema;
        catalogoLocal[t.id] = { selecionado: !!t.selecionado, nivel: t.nivel || 'basico' };
        // A linha entra direto na tabela, sem passar pelos handlers de `change`.
        liberarConfirmacaoDeTemas();
        const tbody = document.getElementById('tbodyCatalogo');
        const tr = document.createElement('tr');
        tr.dataset.id = t.id;
        tr.dataset.selecionado = t.selecionado ? '1' : '0';
        const freqPct = Math.round((t.frequencia || 0) * 100);
        tr.innerHTML =
          `<td style="padding:6px 8px;text-align:center">` +
            `<input type="checkbox" data-id="${escHtml(t.id)}" ${t.selecionado ? 'checked' : ''} class="curadoria-check" />` +
          `</td>` +
          `<td style="padding:6px 8px">${escHtml(t.tema)}</td>` +
          `<td style="padding:6px 8px">` +
            `<select data-id="${escHtml(t.id)}" class="curadoria-nivel" style="font-size:0.85rem;padding:2px 4px">` +
              `<option value="basico" ${t.nivel === 'basico' ? 'selected' : ''}>Básico</option>` +
              `<option value="intermediario" ${t.nivel === 'intermediario' ? 'selected' : ''}>Intermediário</option>` +
              `<option value="avancado" ${t.nivel === 'avancado' ? 'selected' : ''}>Avançado</option>` +
            `</select>` +
          `</td>` +
          `<td style="padding:6px 8px;text-align:center">${freqPct}%</td>` +
          `<td style="padding:6px 8px;text-align:center">${(t.fontes || []).length}</td>` +
          `<td style="padding:6px 8px;font-size:0.8rem;color:#666">🔍 complementar</td>`;
        tbody.appendChild(tr);
      }
    } else if (msg.type === 'error') {
      if (msg.status === 409) {
        statusEl.textContent = '⚠️ Tema já existe no catálogo.';
        finishLog(logPanel, 'Tema duplicado — já consta no catálogo.');
        realcarTema(msg.tema?.id);
      } else {
        errLog(logPanel, msg.message);
      }
      es.close();
      document.getElementById('btnAdicionarTema').disabled = false;
    }
  };
  es.onerror = () => {
    errLog(logPanel, 'Erro de conexão ao pesquisar tema.');
    es.close();
    document.getElementById('btnAdicionarTema').disabled = false;
  };
}

document.getElementById('btnGerarCatalogo').addEventListener('click', async () => {
  // Mesma ordem da Etapa 2: perguntar antes de acender o log e travar os botões.
  if (!(await confirmarEstimativa('curadoria'))) return;
  const btn = document.getElementById('btnGerarCatalogo');
  const logEl = document.getElementById('logCuradoria');
  logEl.style.display = 'block';
  const logPanel = initLog('logCuradoria');
  btn.disabled = true;
  document.getElementById('btnRegenerarCatalogo').disabled = true;
  executarExtracao(logPanel, btn);
});

document.getElementById('btnRegenerarCatalogo').addEventListener('click', async () => {
  if (!(await confirmarEstimativa('curadoria'))) return;
  const btn = document.getElementById('btnRegenerarCatalogo');
  const logEl = document.getElementById('logCuradoria');
  logEl.style.display = 'block';
  const logPanel = initLog('logCuradoria');
  btn.disabled = true;
  executarConsolidacao(getNiveisSelecionados(), logPanel, btn);
});

document.getElementById('btnConfirmarTemas').addEventListener('click', confirmarTemas);
document.getElementById('btnAdicionarTema').addEventListener('click', adicionarTemaComplementar);

// ── STEP 3 — Plano de ensino ─────────────────────────────────────────────────
document.getElementById('btnPlanoEnsino').addEventListener('click', () => {
  const ajustes = encodeURIComponent(document.getElementById('ajustesEnsino').value.trim());

  document.getElementById('ensinoResultCard').style.display = 'block';
  document.getElementById('ensinoActions').style.display = 'none';

  const logPanel = initLog('logEnsino');
  document.getElementById('btnPlanoEnsino').disabled = true;

  streamSSE(`/api/plano-ensino?ajustes=${ajustes}`, {
    logPanel,
    resultEl: 'resultEnsino',
    onDone() {
      document.getElementById('ensinoActions').style.display = 'flex';
      document.getElementById('btnPlanoEnsino').disabled = false;
      markDone(3);
    },
    onError() {
      document.getElementById('btnPlanoEnsino').disabled = false;
    }
  });
});

// ── STEP 4 — Plano de aula ───────────────────────────────────────────────────
/**
 * Retomável: se uma geração anterior foi interrompida, o servidor reaproveita as aulas já
 * prontas; "Refazer do zero" (?refazer=1) ignora esse progresso.
 * @param {Object} [opcoes]
 * @param {boolean} [opcoes.refazer=false]
 */
function executarPlanoAula({ refazer = false } = {}) {
  const observacoes = encodeURIComponent(document.getElementById('observacoesAula').value.trim());

  document.getElementById('aulaResultCard').style.display = 'block';
  document.getElementById('aulaActions').style.display = 'none';

  const logPanel = initLog('logAula');
  document.getElementById('aulaNaoCabem')?.remove();
  travarBotoes(BOTOES_DA_ETAPA.planoAula, true);

  streamSSE(`/api/plano-aula?observacoes=${observacoes}${refazer ? '&refazer=1' : ''}`, {
    logPanel,
    resultEl: 'resultAula',
    onDone() {
      document.getElementById('aulaActions').style.display = 'flex';
      travarBotoes(BOTOES_DA_ETAPA.planoAula, false);
      markDone(4);
    },
    onError() {
      travarBotoes(BOTOES_DA_ETAPA.planoAula, false);
    },
    onAulasNaoCabem: mostrarPainelAulasNaoCabem
  });
}

/**
 * Painel de decisão quando a divisão do curso não fecha a carga horária.
 *
 * A Etapa 4 NÃO é marcada como concluída: nada foi gerado, e marcar daria à
 * tela a aparência de um curso pronto. Os botões voltam a ficar habilitados
 * porque refazer é uma das saídas legítimas.
 * @param {Object} msg - Evento `aulas_nao_cabem`, com `obtido` e `esperado`
 *   (números de aulas) e, quando há catálogo, `temasAprovados`.
 * @returns {void}
 */
function mostrarPainelAulasNaoCabem(msg) {
  travarBotoes(BOTOES_DA_ETAPA.planoAula, false);

  // O sinal da divergência decide o conselho. Sobrando aulas, o plano de ensino
  // cobre mais do que cabe e o caminho é retirar tema; faltando aulas, ele cobre
  // menos do que o curso contratou e o caminho é acrescentar. Mandar "retirar" nos
  // dois casos — como esta tela fazia — aconselha o oposto em metade deles.
  const diferenca = msg.obtido - msg.esperado;
  const sobram = diferenca > 0;
  const quantas = Math.abs(diferenca);
  const plural = quantas === 1 ? 'aula' : 'aulas';
  const painel = document.createElement('div');
  painel.id = 'aulaNaoCabem';
  painel.style.cssText = 'padding:10px;background:#fff3cd;border:1px solid #ffc107;' +
    'border-radius:4px;margin-top:8px;font-size:0.9rem';
  painel.innerHTML =
    '<p style="margin:0 0 6px"><strong>⚠️ Nenhum plano de aula foi gerado.</strong> ' +
    `A IA dividiu o curso em <strong>${msg.obtido} aulas</strong>, mas a carga horária ` +
    `comporta <strong>${msg.esperado}</strong>` +
    (quantas > 0
      ? (sobram
        ? ` — ${quantas} ${plural} a mais do que cabe.`
        : ` — ${quantas} ${plural} a menos do que o curso contratou.`)
      : '.') + '</p>' +
    (msg.temasAprovados !== undefined
      ? `<p style="margin:0 0 6px">A curadoria aprovou <strong>${msg.temasAprovados} tema(s)</strong>, e cada ` +
        'um precisa aparecer em algum módulo do plano de ensino. ' +
        (sobram
          ? 'Quando são temas demais para as aulas disponíveis, refazer a divisão não resolve: o ' +
            'excesso já vem do plano de ensino.'
          : 'Quando os temas aprovados cobrem menos do que a carga horária comporta, a divisão sai ' +
            'curta por falta de conteúdo, não por erro de cálculo.') + '</p>'
      : '<p style="margin:0 0 6px">A divisão vem do plano de ensino: ' +
        (sobram
          ? 'se ele cobre mais do que cabe nas aulas disponíveis, refazer a divisão não resolve.'
          : 'se ele cobre menos do que a carga horária comporta, refazer a divisão não cria conteúdo.') +
        '</p>') +
    '<p style="margin:0 0 8px">Para o curso fechar, ' +
    (sobram ? 'retire um tema na Etapa 2.5' : 'acrescente um tema na Etapa 2.5') +
    ' e <strong>regere o plano de ensino (Etapa 3)</strong> antes de voltar aqui. ' +
    'Nada foi gasto com os planos de aula.</p>' +
    '<div class="btn-row" style="justify-content:flex-start">' +
      '<button class="btn btn-secondary" id="btnAulasAjustarTemas">✏️ Ajustar temas na Etapa 2.5</button>' +
      '<button class="btn btn-ghost" id="btnAulasTentarDeNovo">↻ Tentar dividir de novo</button>' +
    '</div>';
  document.getElementById('logAula').after(painel);

  document.getElementById('btnAulasAjustarTemas').addEventListener('click', () => {
    goStep(25); // a Etapa 2.5 é a seção `step25` (ver `data-step="25"` na navegação)
    document.getElementById('step25')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  document.getElementById('btnAulasTentarDeNovo')
    .addEventListener('click', () => executarPlanoAula({ refazer: true }));
}

document.getElementById('btnPlanoAula').addEventListener('click', () => executarPlanoAula());
document.getElementById('btnPlanoAulaRefazer').addEventListener('click', () => executarPlanoAula({ refazer: true }));

// ── STEP 5 — Conteúdo ────────────────────────────────────────────────────────
// ── STEP 5 — Pesquisa por módulo (antes do conteúdo) ─────────────────────────
// A Etapa 5 exige a pesquisa por módulo concluída ou a escolha explícita de gerar
// sem pesquisa por módulo (o servidor recusa /api/conteudo enquanto estiver pendente).
const ROTULO_PESQUISA_MODULOS = {
  ok: '✅ Pesquisa por módulo concluída',
  pulada: '⚠️ Sem pesquisa por módulo (escolha explícita) — o conteúdo não citará fontes',
  legado: 'Projeto anterior à pesquisa por módulo — o conteúdo é gerado como antes',
  pendente: '⏳ Pendente — pesquise por módulo ou escolha gerar sem pesquisa'
};

/**
 * Mostra o status da pesquisa por módulo (`GET /api/pesquisa-modulos/status`), que a
 * Etapa 5 exige (ou a escolha explícita de pular).
 * @returns {Promise<void>}
 */
async function atualizarStatusPesquisaModulos() {
  const el = document.getElementById('pesquisaModulosStatus');
  if (!el) return;
  try {
    const r = await fetch('/api/pesquisa-modulos/status');
    const data = await r.json();
    el.textContent = ROTULO_PESQUISA_MODULOS[data.status] || '';
    document.getElementById('btnPesquisaModulosPular').style.display = data.status === 'pulada' ? 'none' : '';
  } catch {
    el.textContent = '';
  }
}

document.getElementById('btnPesquisaModulos').addEventListener('click', async () => {
  if (!(await confirmarEstimativa('pesquisa-modulos'))) return;
  const logPanel = initLog('logPesquisaModulos');
  const sites = document.getElementById('pesquisaModulosSites');
  sites.innerHTML = '';
  sites.style.display = 'none';
  const btn = document.getElementById('btnPesquisaModulos');
  btn.disabled = true;
  document.getElementById('resultConteudo').innerHTML = '';

  streamSSE('/api/pesquisa-modulos', {
    logPanel,
    resultEl: 'resultConteudo',
    onSite(site) {
      sites.style.display = 'block';
      const item = document.createElement('div');
      item.className = 'site-item';
      const a = document.createElement('a');
      // Propriedade, não atributo: `escHtml` nem se aplicaria aqui. O que protege
      // é a restrição de esquema.
      a.href = urlSegura(site.url);
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = site.title || site.url;
      item.appendChild(a);
      sites.appendChild(item);
    },
    onDone() {
      btn.disabled = false;
      document.getElementById('conteudoResultCard').style.display = 'block';
      atualizarStatusPesquisaModulos();
    },
    onError(_msg, extra) {
      btn.disabled = false;
      if (extra?.semPesquisaDisponivel) {
        addLog(logPanel, '💡 Tente novamente (módulos já pesquisados são reaproveitados) ou escolha "Gerar sem pesquisa por módulo".');
      }
      atualizarStatusPesquisaModulos();
    }
  });
});

document.getElementById('btnPesquisaModulosPular').addEventListener('click', async () => {
  if (!confirm('Gerar o conteúdo SEM pesquisa por módulo? As aulas não citarão fontes nem referências.')) return;
  try {
    const r = await fetch('/api/pesquisa-modulos/pular', { method: 'POST' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ao registrar a escolha');
  } catch (err) {
    alert('Erro: ' + err.message);
  }
  atualizarStatusPesquisaModulos();
});

document.querySelector('.step-pill[data-step="5"]')?.addEventListener('click', atualizarStatusPesquisaModulos);

// Estado de completude por aula: completa, curta (abaixo da meta de palavras,
// não bloqueia) ou incompleta (resposta cortada — bloqueia a Etapa 6 até a aula
// ser regenerada).
const ROTULO_ESTADO_AULA = {
  completa: { icone: '✅', texto: 'completa', cor: '#15803d' },
  curta: { icone: '⚠️', texto: 'curta', cor: '#b45309' },
  incompleta: { icone: '⛔', texto: 'incompleta', cor: '#b91c1c' }
};

/**
 * Exibe ou oculta o banner "Retomar geração" conforme há aulas completas em disco
 * mas a geração não está ativa e ainda não foi concluída nesta sessão.
 */
function atualizarBannerRetomar() {
  const banner = document.getElementById('bannerRetomarGeracao');
  if (!banner) return;
  const temAulas = Object.values(state.estadoAulas || {}).some(e => ['completa', 'curta'].includes(e.estado));
  const gerando = document.getElementById('btnConteudo')?.disabled;
  const concluido = document.getElementById('bannerDone')?.classList.contains('active');
  banner.style.display = (temAulas && !gerando && !concluido) ? '' : 'none';
}

/**
 * Lê em `GET /api/aulas` o estado de completude que o servidor tem em disco e o grava
 * em `state.estadoAulas`. Necessário porque uma queda de conexão não emite `done`: sem
 * isso o cliente não sabe quantas aulas ficaram prontas.
 * @returns {Promise<Object<string, {estado: string}>>} O estado conhecido (o anterior, se a busca falhar).
 */
async function buscarEstadoAulas() {
  try {
    const r = await fetch('/api/aulas');
    const data = await r.json();
    // A rota passou a denunciar a sessão sem projeto. Reagir AQUI é o que faz a
    // recuperação acontecer durante o uso: `verificarSessao` só roda quando a
    // janela ganha foco, e um reinício no meio do trabalho não tira o foco de
    // ninguém — foi assim que o reinício de 09/12/2026 passou despercebido.
    if (data?.semProjeto) {
      await avisarSessaoPerdida();
      // A resposta veio de uma sessão vazia: aproveitar o `estadoAulas` dela
      // apagaria o que a restauração acabou de trazer do disco.
      return state.estadoAulas || {};
    }
    if (data?.estadoAulas && Object.keys(data.estadoAulas).length) state.estadoAulas = data.estadoAulas;
  } catch { /* servidor fora do ar: segue com o que o cliente já sabe */ }
  return state.estadoAulas || {};
}

/**
 * Busca o estado por aula no servidor e atualiza os selos e o banner de retomada.
 * Usado quando a geração termina sem `done` (queda de conexão ou erro definitivo),
 * para o usuário ver o progresso real e o caminho de retomada.
 * @returns {Promise<void>}
 */
async function sincronizarEstadoAulas() {
  renderEstadosAulas(await buscarEstadoAulas());
  atualizarBannerRetomar();
}

/**
 * Inicia a geração retomando a partir das aulas pendentes (pula as já completas).
 */
function retomarGeracao() {
  document.getElementById('bannerRetomarGeracao').style.display = 'none';
  executarConteudo({});
}

/**
 * Mostra o estado de cada aula (completa, curta ou incompleta) e oferece refazer as incompletas.
 * @param {Object<string, {estado: string}>} estadoAulas
 * @param {number[]} [incompletas]
 */
function renderEstadosAulas(estadoAulas, incompletas) {
  if (estadoAulas) state.estadoAulas = estadoAulas;
  const box = document.getElementById('conteudoEstados');
  const numeros = Object.keys(estadoAulas || {}).sort();
  if (!numeros.length) { box.style.display = 'none'; return; }
  box.style.display = 'block';
  box.innerHTML = numeros.map(n => {
    const e = estadoAulas[n];
    const r = ROTULO_ESTADO_AULA[e.estado] || ROTULO_ESTADO_AULA.completa;
    const palavras = e.palavras ? ` · ${e.palavras.toLocaleString('pt-BR')} palavras` : '';
    return `<span style="display:inline-block;margin:0 6px 6px 0;padding:3px 10px;border-radius:6px;font-size:.8rem;` +
      `background:#f5f5f7;color:${r.cor}">${r.icone} Aula ${parseInt(n, 10)}: ${r.texto}${palavras}</span>`;
  }).join('');
  if (incompletas?.length) {
    box.insertAdjacentHTML('beforeend',
      `<div class="field-hint" style="color:#b91c1c;margin:4px 0">Aula(s) ${incompletas.join(', ')} cortada(s) por limite de tokens ` +
      `— o texto parcial ficou em aulaNN_conteudo.partial.txt. Regenere para avançar.</div>` +
      `<button class="btn btn-secondary btn-sm" id="btnRegenerarIncompletas">↻ Regenerar aula(s) incompleta(s)</button>`);
    document.getElementById('btnRegenerarIncompletas').addEventListener('click', () => executarConteudo({ aulas: incompletas }));
  }
  atualizarBannerRetomar();
}

/**
 * Escolha de exemplos feita na Etapa 5: escopo (`objetivo` ou `aula`) e quantidade.
 * As caixas de escopo são de escolha única — ver `sincronizarEscopoExemplos`.
 * @returns {{exemplosEscopo: string, exemplosQtd: number}}
 */
function lerExemplos() {
  const marcada = document.querySelector('.exemplos-escopo:checked');
  return {
    exemplosEscopo: marcada ? marcada.value : 'objetivo',
    exemplosQtd: Number(document.getElementById('exemplosQtd')?.value ?? 1)
  };
}

/**
 * Mantém as caixas de escopo mutuamente exclusivas e aplica a escolha ao `<select>`.
 *
 * São caixas, e não botões de rádio, porque é o que o formulário já usa para o
 * nível do curso (`.nivel-check`) — a exclusividade é imposta aqui.
 * @param {HTMLInputElement} [marcada] - A caixa que o usuário acabou de clicar.
 * @returns {void}
 */
function sincronizarEscopoExemplos(marcada) {
  const caixas = [...document.querySelectorAll('.exemplos-escopo')];
  if (marcada) {
    // Desmarcar a única marcada não pode deixar nenhuma: o escopo é obrigatório.
    if (!marcada.checked) { marcada.checked = true; return; }
    caixas.forEach(cb => { if (cb !== marcada) cb.checked = false; });
  } else if (!caixas.some(cb => cb.checked) && caixas[0]) {
    caixas[0].checked = true;
  }
  const qtd = Number(document.getElementById('exemplosQtd')?.value ?? 1);
  const escopo = (caixas.find(cb => cb.checked) || {}).value || 'objetivo';
  const hint = document.getElementById('exemplosHint');
  if (hint) {
    hint.textContent = qtd === 0
      ? 'Sem artefatos numerados — a subseção de exemplos segue em prosa, como antes.'
      : escopo === 'aula'
      ? `${qtd} artefato(s) na aula inteira; o sistema escolhe em qual seção cada um entra.`
      : `${qtd} artefato(s) em CADA objetivo de aprendizagem.`;
  }
}

/**
 * Repõe nas caixas e no seletor a escolha de exemplos gravada no projeto.
 *
 * A escolha vive em `config` mas é da Etapa 5: sem isto o controle mostraria o
 * padrão do HTML enquanto o servidor geraria com outra coisa. A chamada final a
 * `sincronizarEscopoExemplos()` é obrigatória — é ela que garante a exclusividade
 * das caixas e atualiza a dica; sem ela o instrutor confirmaria a Etapa 5 vendo
 * uma escolha e receberia material dimensionado por outra.
 * @param {Object} c - Bloco `config` do projeto carregado.
 * @returns {void}
 */
function restaurarExemplos(c) {
  if (c?.exemplosEscopo) {
    document.querySelectorAll('.exemplos-escopo').forEach(cb => { cb.checked = cb.value === c.exemplosEscopo; });
  }
  if (c?.exemplosQtd != null) {
    const sel = document.getElementById('exemplosQtd');
    if (sel) sel.value = String(c.exemplosQtd);
  }
  sincronizarEscopoExemplos();
}

/**
 * Corpo do `POST /api/orientacoes`: as orientações ao instrutor e a escolha de
 * exemplos da Etapa 5, que são da mesma tela e do mesmo momento.
 *
 * Existe como função nomeada para ser testável sem subir a prévia inteira — o
 * risco que ela cobre é a escolha de exemplos deixar de acompanhar o envio.
 * @returns {{orientacoes: string, exemplosEscopo: string, exemplosQtd: number}}
 */
function corpoDasOrientacoes() {
  return {
    orientacoes: (document.getElementById('orientacoes')?.value || '').trim(),
    ...lerExemplos()
  };
}

/**
 * Indica se a prévia aprovada **não representa** o que será gerado agora: nunca
 * houve aprovação, ou os ajustes da Etapa 5 mudaram desde ela.
 *
 * Desde que "Gerar conteúdo de todas as aulas" passou a gerar direto, isto não
 * bloqueia mais nada — vira uma linha de aviso no log da etapa.
 *
 * A escolha de exemplos entra na comparação pelo mesmo motivo das orientações:
 * mudar de 1 para 3 artefatos muda o material tanto quanto mudar o tom, e a
 * prévia aprovada deixa de representar o que será gerado.
 * @returns {boolean}
 */
function precisaPreview() {
  if (Object.keys(state.estadoAulas || {}).length > 0) return false;
  if (!state.previewAprovado) return true;
  const orientacoesAtuais = (document.getElementById('orientacoes')?.value || '').trim();
  const ex = lerExemplos();
  return state.previewAprovado.orientacoes !== orientacoesAtuais
    || state.previewAprovado.exemplosEscopo !== ex.exemplosEscopo
    || state.previewAprovado.exemplosQtd !== ex.exemplosQtd;
}

/**
 * Gera a prévia de uma aula para aprovação do instrutor. Antes, grava as orientações
 * do instrutor no servidor (`POST /api/orientacoes`).
 *
 * Se a conexão cair, a prévia é refeita sozinha (até `MAX_RECONEXOES` quedas
 * seguidas) — do início, porque nada dela é gravado no projeto.
 * @param {number} [aulaIdx=0] - Índice 0-based da aula usada na prévia.
 * @param {Object} [opcoes]
 * @param {number} [opcoes.tentativa=0] - Quedas consecutivas já ocorridas. Acima de
 *   zero indica reconexão automática: o log continua e o orçamento não é reconfirmado.
 * @returns {Promise<void>}
 */
async function executarPreview(aulaIdx = 0, { tentativa = 0 } = {}) {
  try {
    await fetch('/api/orientacoes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(corpoDasOrientacoes())
    });
  } catch { /* falha silenciosa — preview tenta mesmo assim */ }
  document.getElementById('previewCard').style.display = '';
  document.getElementById('previewAcoes').style.display = 'none';
  travarBotoes(BOTOES_DA_ETAPA.conteudo, true);
  // Reconexão não repete a confirmação de orçamento: o usuário já autorizou esta
  // prévia, e perguntar de novo a cada queda transformaria a retomada em entrevista.
  if (!tentativa) {
    document.getElementById('resultPreview').innerHTML = '';
    if (!(await confirmarEstimativa('conteudo'))) {
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
      return;
    }
  }
  const logPanel = tentativa ? document.getElementById('logPreview') : initLog('logPreview');
  if (tentativa) addLog(logPanel, '↻ Reconectando ao servidor — a prévia recomeça do início (ela não grava nada para retomar).');
  streamSSE(`/api/conteudo?preview=1&aulaIdx=${aulaIdx}`, {
    logPanel,
    resultEl: 'resultPreview',
    tentativaAtual: tentativa,
    // A prévia não persiste nada: reconectar refaz a mesma aula do zero. Vale a
    // pena mesmo assim — uma queda de conexão (um restart do servidor, por
    // exemplo) matava a etapa inteira e obrigava a reabrir o modal e escolher a
    // aula de novo. Servidor fora do ar falha sem custo: não há chamada ao modelo.
    aoReconectar: (n) => executarPreview(aulaIdx, { tentativa: n }),
    dicaReconexaoEsgotada: 'Confira se o servidor está no ar e peça a prévia de novo.',
    onRetomar: () => executarPreview(aulaIdx), // mesma aula: não reabre o modal de seleção
    onDone(_texto, msg) {
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
      state._previewFullText = msg?.fullText || '';
      // "Aprovar e Gerar Todas as Aulas" se desabilita ao ser clicado, como trava
      // contra duplo clique. A trava tem de ser levantada aqui: sem isto, quem
      // aprovou uma prévia e depois pediu outra (ou voltou à etapa) recebia o
      // botão de aprovação já morto, sem nada na tela explicando por quê — e só
      // recarregar a página devolvia a etapa.
      document.getElementById('btnAprovarPreview').disabled = false;
      document.getElementById('previewAcoes').style.display = '';
    },
    onError() {
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
    }
  });
}

/**
 * `EventSource` ativo da Etapa 5. Serve de trava: dois streams concorrentes
 * escreveriam no mesmo painel de log e gerariam as mesmas aulas duas vezes.
 * @type {?EventSource}
 */
let streamConteudoAtivo = null;

/**
 * Etapa 5 — gera o conteúdo das aulas (`/api/conteudo`), retomável; confirma antes
 * se a estimativa passar do saldo do orçamento. Se a conexão cair, a chamada é
 * refeita sozinha com os parâmetros normalizados por `parametrosDaRetomada`, até
 * `MAX_RECONEXOES` quedas consecutivas.
 * @param {Object} [opcoes]
 * @param {?number[]} [opcoes.aulas=null] - Só estas aulas (1-based); `null` = todas.
 * @param {boolean} [opcoes.refazer=false] - Ignora as aulas já completas.
 * @param {number} [opcoes.tentativa=0] - Quedas consecutivas já ocorridas. Acima de
 *   zero indica reconexão automática: a confirmação de orçamento não é repetida,
 *   porque o usuário já autorizou esta geração.
 * @returns {Promise<void>}
 */
async function executarConteudo({ aulas = null, refazer = false, tentativa = 0 } = {}) {
  if (streamConteudoAtivo) return; // já há uma geração em andamento
  if (!tentativa && !(await confirmarEstimativa('conteudo'))) return;
  document.getElementById('bannerRetomarGeracao').style.display = 'none';
  document.getElementById('conteudoResultCard').style.display = 'block';
  document.getElementById('conteudoActions').style.display = 'none';
  document.getElementById('conteudoEstados').style.display = 'none';
  document.getElementById('bannerDone').classList.remove('active');

  // Reconexão continua o mesmo log: limpá-lo apagaria o histórico da geração e o
  // próprio aviso da queda, dando a impressão de que tudo recomeçou do zero.
  const logPanel = tentativa ? document.getElementById('logConteudo') : initLog('logConteudo');
  if (tentativa) addLog(logPanel, '↻ Reconectando ao servidor e retomando de onde parou...');
  // A prévia deixou de ser obrigatória, mas quem mudou as orientações depois de
  // aprová-la merece saber que o exemplo aprovado não representa mais o que vai
  // ser gerado — aviso, não bloqueio.
  else if (precisaPreview()) {
    addLog(logPanel, state.previewAprovado
      ? '💡 As orientações mudaram desde a prévia aprovada — o conteúdo seguirá as orientações atuais.'
      : '💡 Gerando sem prévia aprovada. Use "Pré-visualizar Estilo das Aulas" se quiser conferir o estilo numa aula antes.');
  }
  travarBotoes(BOTOES_DA_ETAPA.conteudo, true);

  const query = aulas?.length ? `?aulas=${aulas.join(',')}` : (refazer ? '?refazer=1' : '');
  // A retomada nunca repete `refazer` nem a lista original: ver `parametrosDaRetomada`.
  const retomar = async (n = 0) => {
    streamConteudoAtivo = null;
    // Com lista alvo o servidor não pula as prontas sozinho: a lista precisa do estado atual.
    if (aulas?.length) await buscarEstadoAulas();
    const parametros = parametrosDaRetomada({ aulas, refazer }, state.estadoAulas);
    if (!parametros) {
      // Todas as aulas desta rodada já ficaram prontas: reconectar aqui pediria uma
      // geração sem alvo, que varreria o curso inteiro e geraria aulas não solicitadas.
      addLog(logPanel, 'As aulas desta rodada já estão prontas — nada a retomar.', 'done');
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
      sincronizarEstadoAulas();
      return;
    }
    executarConteudo({ ...parametros, tentativa: n });
  };
  streamConteudoAtivo = streamSSE(`/api/conteudo${query}`, {
    logPanel,
    resultEl: 'resultConteudo',
    tentativaAtual: tentativa,
    onRetomar: () => retomar(), // o servidor pula as aulas já completas
    aoReconectar: retomar,
    onDone(_texto, msg) {
      streamConteudoAtivo = null;
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
      renderEstadosAulas(msg?.estadoAulas, msg?.incompletas);
      const total = Object.keys(msg?.estadoAulas || {}).length;
      if (!msg?.preview && total > 0) {
        const estados = Object.values(msg.estadoAulas);
        const nCompletas   = estados.filter(e => e.estado === 'completa').length;
        const nCurtas      = estados.filter(e => e.estado === 'curta').length;
        const nIncompletas = estados.filter(e => e.estado === 'incompleta').length;
        const linhas = [`📊 Geração concluída: ${total} aula(s).`];
        if (nCompletas)   linhas.push(`  • ${nCompletas} completa(s)`);
        if (nCurtas)      linhas.push(`  • ${nCurtas} curta(s) — abaixo da meta de palavras`);
        if (nIncompletas) linhas.push(`  • ${nIncompletas} incompleta(s) — truncada(s) por limite de tokens`);
        addLog(logPanel, linhas.join('\n'));
      }
      if (msg?.puladas?.length && msg.puladas.length === total) {
        addLog(logPanel, '💡 Todas as aulas já estavam completas e foram mantidas. Use "Refazer tudo" para regenerar.');
      }
      if (msg?.incompletas?.length) { atualizarBannerRetomar(); return; } // Etapa 5 bloqueada até regenerar
      document.getElementById('conteudoActions').style.display = 'flex';
      document.getElementById('bannerDone').classList.add('active');
      markDone(5);
      atualizarBannerRetomar();
    },
    onError() {
      streamConteudoAtivo = null;
      travarBotoes(BOTOES_DA_ETAPA.conteudo, false);
      // Sem isto o banner fica escondido desde o início da geração e o usuário
      // perde o caminho de retomada justamente quando mais precisa dele. O estado
      // vem do servidor porque a queda não chega a emitir `done`.
      sincronizarEstadoAulas();
    }
  });
}

/**
 * Abre o modal de escolha da aula a simular na prévia, com a lista de `GET /api/aulas`.
 * Com exatamente uma aula, segue direto para ela.
 *
 * Lista vazia tem TRÊS causas, e elas pedem conselhos opostos: sessão sem projeto
 * (recarregue o projeto), falha de comunicação (o servidor não respondeu) e plano
 * de aulas ausente (conclua a Etapa 4). Até 09/12/2026 as três davam a mesma
 * mensagem, a da Etapa 4 — e um reinício do servidor 54 segundos depois de a
 * Etapa 4 concluir com 20 aulas mandou o usuário refazer uma etapa paga que
 * tinha dado certo e cujo resultado estava íntegro em disco.
 * @param {function(number): void} onSelect - Recebe o índice 0-based da aula escolhida.
 * @returns {Promise<void>}
 * @example
 * abrirModalSelecionarAula((idx) => executarPreview(idx));
 */
async function abrirModalSelecionarAula(onSelect) {
  let aulas = [];
  let semProjeto = false;
  let falhaDeComunicacao = false;
  try {
    const r = await fetch('/api/aulas');
    // `!r.ok` também é falha de comunicação: sem isto, um 500 virava "conclua a
    // Etapa 4", que é o diagnóstico errado e o conselho mais caro da tela.
    if (!r.ok) falhaDeComunicacao = true;
    const data = await r.json();
    aulas = data.aulas || [];
    semProjeto = !!data.semProjeto;
  } catch { falhaDeComunicacao = true; }

  // Sessão perdida: a página reconstrói o projeto sozinha. Dando certo, a lista
  // existe e a escolha da aula segue sem o usuário ter de fazer nada.
  if (semProjeto && await avisarSessaoPerdida()) {
    try {
      const r = await fetch('/api/aulas');
      if (!r.ok) falhaDeComunicacao = true;
      const data = await r.json();
      aulas = data.aulas || [];
      semProjeto = !!data.semProjeto;
    } catch { falhaDeComunicacao = true; }
  }

  // Lista vazia é falha, não "uma aula": seguir com o índice 0 geraria a aula 1 sem
  // o usuário ter escolhido nada e sem nenhum aviso na tela.
  if (!aulas.length) {
    if (semProjeto) {
      alert('O servidor reiniciou ou a sessão expirou, e não foi possível recarregar o projeto sozinho. '
        + 'Nada se perdeu: o projeto continua em disco. Carregue o projeto de novo — o aviso no topo da página faz isso — '
        + 'e siga de onde parou, sem refazer nenhuma etapa.');
    } else if (falhaDeComunicacao) {
      alert('Não foi possível falar com o servidor para obter a lista de aulas. '
        + 'Verifique se ele continua rodando e tente de novo.');
    } else {
      alert('O projeto ainda não tem um plano de aulas. Conclua a Etapa 4 (plano de aula) e tente de novo.');
    }
    return;
  }
  if (aulas.length === 1) {
    onSelect(0);
    return;
  }

  const modal = document.getElementById('modalSelecionarAula');
  const lista = document.getElementById('listaAulasPreview');
  lista.innerHTML = '';
  aulas.forEach(({ idx, titulo }) => {
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.cssText = 'text-align:left;justify-content:flex-start;padding:10px 14px;border:1px solid #e0e0e6;border-radius:8px';
    btn.textContent = `Aula ${idx + 1} — ${titulo}`;
    btn.addEventListener('click', () => {
      modal.style.display = 'none';
      onSelect(idx);
    });
    lista.appendChild(btn);
  });
  modal.style.display = 'flex';
}

document.getElementById('btnCancelarModalAula').addEventListener('click', () => {
  document.getElementById('modalSelecionarAula').style.display = 'none';
});

document.getElementById('btnPrevisualizar').addEventListener('click', () => {
  abrirModalSelecionarAula((idx) => executarPreview(idx));
});
// "Gerar conteúdo de todas as aulas" gera todas as aulas, em sequência, a partir
// da primeira. Antes ele desviava para o modal de escolha da aula-modelo enquanto
// nenhuma aula existisse: com qualquer falha no meio (um disparo do disjuntor,
// por exemplo) nenhuma aula ficava pronta, e o botão devolvia ao mesmo modal —
// um ciclo sem saída. A pré-visualização continua disponível no botão ao lado,
// como escolha de quem quer conferir o estilo antes de gastar com o curso todo.
document.getElementById('btnConteudo').addEventListener('click', () => executarConteudo());
document.getElementById('btnConteudoRefazer').addEventListener('click', () => {
  if (confirm('Refazer o conteúdo de TODAS as aulas, inclusive as já completas?')) executarConteudo({ refazer: true });
});

document.getElementById('btnAprovarPreview').addEventListener('click', async () => {
  document.getElementById('btnAprovarPreview').disabled = true;
  try {
    await fetch('/api/conteudo/preview/aprovar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ textoPreview: state._previewFullText })
    });
  } catch { /* aprovação persiste localmente mesmo se a gravação falhar */ }
  state.previewAprovado = { orientacoes: (document.getElementById('orientacoes')?.value || '').trim(), ...lerExemplos() };
  document.getElementById('previewCard').style.display = 'none';
  const temAulasCompletas = Object.values(state.estadoAulas || {}).some(e => ['completa', 'curta'].includes(e.estado));
  executarConteudo(temAulasCompletas ? { refazer: true } : {});
});

document.getElementById('btnNovoExemplo').addEventListener('click', () => {
  state._previewFullText = '';
  abrirModalSelecionarAula((idx) => executarPreview(idx));
});

document.getElementById('btnPularPreview').addEventListener('click', () => {
  state.previewAprovado = { orientacoes: '', ...lerExemplos() }; // bypass; não persiste no servidor
  document.getElementById('previewCard').style.display = 'none';
  executarConteudo();
});

// ── STEP 6 — Revisão de Qualidade e Aplicar Melhorias ───────────────────────
document.getElementById('btnRevisaoQualidade').addEventListener('click', async () => {
  if (!state.doneSteps.has(5)) {
    alert('Conclua a Etapa 5 (Conteúdo) antes de gerar a revisão de qualidade.');
    return;
  }
  if (!(await confirmarEstimativa('revisao'))) return;

  document.getElementById('revisaoQualidadeResultCard').style.display = 'block';
  document.getElementById('revisaoQualidadeActions').style.display = 'none';
  document.getElementById('btnRevisaoQualidade').disabled = true;

  const logPanel = initLog('logRevisaoQualidade');

  streamSSE('/api/revisao-qualidade', {
    logPanel,
    resultEl: 'resultRevisaoQualidade',
    onDone() {
      document.getElementById('revisaoQualidadeActions').style.display = 'flex';
      document.getElementById('btnRevisaoQualidade').disabled = false;
      markDone(6);
    },
    onError() {
      document.getElementById('btnRevisaoQualidade').disabled = false;
    }
  });
});

document.getElementById('btnBaixarRevisao').addEventListener('click', () => {
  exportDocx('revisao-qualidade');
});

/**
 * Botão "↺ Gerar Nova Revisão" (card de melhorias aplicadas): rola até o
 * card de revisão de qualidade e dispara uma nova geração, que já reflete o
 * conteúdo pós-melhorias em sess.conteudoPorAula — fecha o ciclo iterativo
 * de revisão sem exigir que o usuário navegue manualmente.
 */
function gerarNovaRevisao() {
  // A exibição do card (display:block) acontece de forma síncrona logo no
  // início do handler de clique — por isso o click() vem antes do scroll.
  document.getElementById('btnRevisaoQualidade').click();
  document.getElementById('revisaoQualidadeResultCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

document.getElementById('btnUploadMelhorias').addEventListener('click', async () => {
  const fileInput = document.getElementById('arquivoMelhorias');
  const btn = document.getElementById('btnUploadMelhorias');
  const resumoEl = document.getElementById('resumoMelhorias');
  const aplicarBtn = document.getElementById('btnAplicarMelhorias');

  if (!fileInput.files || !fileInput.files[0]) {
    alert('Selecione um arquivo .docx antes de carregar.');
    return;
  }

  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Carregando...';
  resumoEl.style.display = 'none';
  aplicarBtn.disabled = true;

  try {
    const formData = new FormData();
    formData.append('arquivo', fileInput.files[0]);

    const r = await fetch('/api/aplicar-melhorias', { method: 'POST', body: formData });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ao processar o arquivo');

    const total = data.aulas?.length || 0;
    const comObs = data.totalComObservacoes || 0;

    // Modo estruturado: contagem real de melhorias por aula; legado: aviso.
    let detalhe = '';
    if (data.modoLegado) {
      detalhe = `<span style="color:#b45309">⚠️ Seção "Melhorias a serem Aplicadas" não encontrada — usando modo legado (Observações do Revisor).</span><br>`;
    } else {
      const porAula = (data.aulas || [])
        .map((a, i) => (a.melhorias?.length ? `Aula ${i + 1}: <strong>${a.melhorias.length}</strong> melhoria(s)` : null))
        .filter(Boolean);
      detalhe = `<span style="color:#166534">✔ Lendo exclusivamente a seção "Melhorias a serem Aplicadas" — o restante do documento é contexto apenas.</span><br>`;
      detalhe += porAula.length
        ? `${porAula.join(' · ')} — total: <strong>${data.totalMelhorias || 0}</strong><br>`
        : `<span style="color:#555">Nenhuma melhoria listada na seção estruturada.</span><br>`;
      (data.avisosParser || []).forEach(a => { detalhe += `<span style="color:#b45309">⚠️ ${escHtml(a)}</span><br>`; });
    }

    resumoEl.innerHTML =
      `<strong>✔ Arquivo processado!</strong> ` +
      `${total} aula(s) identificada(s), ` +
      `<strong>${comObs}</strong> com melhorias indicadas.<br>` +
      detalhe +
      `<span style="color:#555">Clique em "Aplicar Melhorias" para iniciar o processamento.</span>`;
    resumoEl.style.display = 'block';

    const bannerDup = document.getElementById('bannerDuplicata');
    bannerDup.style.display = 'none';
    const bannerConv = document.getElementById('bannerConvergencia');
    bannerConv.style.display = 'none';

    if (data.aviso === 'possivel_duplicata') {
      const pct = Math.round((data.similaridadeObservacoes || 0) * 100);
      const dtUpload = data.dataUltimoUpload
        ? new Date(data.dataUltimoUpload).toLocaleString('pt-BR')
        : 'data desconhecida';
      bannerDup.innerHTML =
        `⚠️ <strong>Possível duplicata detectada.</strong> Este documento é ` +
        `<strong>${pct}% similar</strong> ao último carregado (${escHtml(dtUpload)}). ` +
        `Você pode estar aplicando as mesmas melhorias duas vezes.<br>` +
        `<div style="margin-top:8px;display:flex;gap:8px">` +
          `<button class="btn btn-ghost btn-sm" id="btnCancelarDuplicata">Cancelar</button>` +
          `<button class="btn btn-primary btn-sm" id="btnConfirmarDuplicata">Aplicar mesmo assim</button>` +
        `</div>`;
      bannerDup.style.display = 'block';
      document.getElementById('btnCancelarDuplicata').onclick = () => {
        bannerDup.style.display = 'none';
        resumoEl.style.display = 'none';
      };
      document.getElementById('btnConfirmarDuplicata').onclick = () => {
        bannerDup.style.display = 'none';
        aplicarBtn.disabled = false;
      };
    } else if (data.avisoConvergencia) {
      // Early stopping: o ciclo anterior elevou pouco o score médio das aulas
      // — mesmo padrão visual/fluxo do aviso de duplicata acima.
      const conv = data.avisoConvergencia;
      const porAulaTxt = (conv.porAula || [])
        .filter(a => a.scoreOriginal !== null)
        .map(a => `Aula ${a.aula}: ${a.scoreOriginal.toFixed(2)}→${a.scoreCandidato.toFixed(2)}`)
        .join('; ');
      bannerConv.innerHTML =
        `⚠️ <strong>O ciclo anterior elevou o score médio em apenas +${conv.ganhoMedio.toFixed(2)}.</strong> ` +
        (porAulaTxt ? `(${escHtml(porAulaTxt)})<br>` : '<br>') +
        `O conteúdo parece ter convergido — novas melhorias tendem a ganho marginal. Aplicar mesmo assim?<br>` +
        `<div style="margin-top:8px;display:flex;gap:8px">` +
          `<button class="btn btn-ghost btn-sm" id="btnCancelarConvergencia">Cancelar</button>` +
          `<button class="btn btn-primary btn-sm" id="btnConfirmarConvergencia">Aplicar mesmo assim</button>` +
        `</div>`;
      bannerConv.style.display = 'block';
      document.getElementById('btnCancelarConvergencia').onclick = () => {
        bannerConv.style.display = 'none';
        resumoEl.style.display = 'none';
      };
      document.getElementById('btnConfirmarConvergencia').onclick = () => {
        bannerConv.style.display = 'none';
        aplicarBtn.disabled = false;
      };
    } else {
      aplicarBtn.disabled = false;
    }
  } catch (err) {
    alert('Erro ao carregar arquivo: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

document.getElementById('btnAplicarMelhorias').addEventListener('click', () => {
  document.getElementById('melhoriaResultCard').style.display = 'block';
  document.getElementById('melhoriaActions').style.display = 'none';
  document.getElementById('bannerFinalizado').style.display = 'none';
  document.getElementById('btnAplicarMelhorias').disabled = true;

  const logPanel = initLog('logMelhoria');

  streamSSE('/api/aplicar-melhorias/confirmar', {
    logPanel,
    resultEl: 'resultMelhoria',
    // `onError` já reabilitou o botão quando a retomada roda; o clique refaz a etapa
    // inteira, inclusive os resets de tela deste mesmo handler.
    onRetomar: () => document.getElementById('btnAplicarMelhorias').click(),
    onDone(_texto, msg) {
      document.getElementById('melhoriaActions').style.display = 'flex';
      document.getElementById('btnAplicarMelhorias').disabled = false;
      // Plano de aula realinhado pelo ciclo: reflete na tela e no badge
      if (msg?.planoAula) {
        const el = document.getElementById('resultAula');
        if (el) el.innerHTML = renderMarkdown(msg.planoAula);
        atualizarBadgeOrigem('plano_de_aula', 'ia', new Date().toISOString());
      }
    },
    onError() {
      document.getElementById('btnAplicarMelhorias').disabled = false;
    }
  });
});

document.getElementById('btnFinalizarConteudo').addEventListener('click', async () => {
  const btn = document.getElementById('btnFinalizarConteudo');
  const original = btn.textContent;
  btn.disabled = true;
  btn.textContent = 'Gerando...';

  try {
    const r = await fetch('/api/finalizar-conteudo', { method: 'POST' });
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || 'Erro ao finalizar conteúdo');
    document.getElementById('bannerFinalizado').innerHTML =
      `✅ Conteúdo finalizado! Arquivo salvo em: <strong>${escHtml(data.path)}</strong>`;
    document.getElementById('bannerFinalizado').style.display = 'block';
  } catch (err) {
    alert('Erro ao finalizar: ' + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
});

// ── STEP 7 — Agente de Qualidade ─────────────────────────────────────────────
document.getElementById('btnQualidade').addEventListener('click', () => {
  if (!state.doneSteps.has(5)) {
    alert('Conclua as Etapas 1–5 antes de gerar o Relatório de Qualidade.');
    return;
  }

  document.getElementById('qualidadeResultCard').style.display = 'block';
  document.getElementById('qualidadeActions').style.display = 'none';
  document.getElementById('btnQualidade').disabled = true;

  const logPanel = initLog('logQualidade');
  addLog(logPanel, 'Iniciando análise pedagógica...');

  streamSSE('/api/qualidade', {
    logPanel,
    resultEl: 'resultQualidade',
    onDone() {
      document.getElementById('qualidadeActions').style.display = 'flex';
      document.getElementById('btnQualidade').disabled = false;
    },
    onError() {
      document.getElementById('btnQualidade').disabled = false;
    }
  });
});

// ── STEP 7 — PPC ─────────────────────────────────────────────────────────────
document.getElementById('btnPpc').addEventListener('click', () => {
  if (!state.doneSteps.has(5)) {
    alert('Conclua as Etapas 1–5 antes de gerar o PPC.');
    return;
  }

  document.getElementById('ppcResultCard').style.display = 'block';
  document.getElementById('ppcActions').style.display = 'none';
  document.getElementById('btnPpc').disabled = true;

  const logPanel = initLog('logPpc');
  addLog(logPanel, 'Iniciando geração do PPC...');

  streamSSE('/api/ppc', {
    logPanel,
    resultEl: 'resultPpc',
    onDone() {
      document.getElementById('ppcActions').style.display = 'flex';
      document.getElementById('btnPpc').disabled = false;
    },
    onError() {
      document.getElementById('btnPpc').disabled = false;
    }
  });
});

// ── Abrir projeto existente por pasta ──────────────────────────────────────────
const STAGE_TO_STEP = {
  ementa: 1, pesquisa: 2, plano_de_ensino: 3, plano_de_aula: 4, conteudo: 5
};

/**
 * Abre o seletor nativo de pasta do Windows (via servidor) e devolve o caminho
 * escolhido, ou null se o usuário cancelou ou o seletor falhou.
 * @returns {Promise<?string>}
 */
async function escolherPasta() {
  try {
    const r = await fetch('/api/escolher-pasta');
    const data = await r.json();
    if (!r.ok) {
      alert(data.error || 'Não foi possível abrir o seletor de pasta. Digite o caminho manualmente.');
      return null;
    }
    return data.pasta || null;
  } catch (err) {
    alert('Não foi possível abrir o seletor de pasta. Digite o caminho manualmente.');
    return null;
  }
}

document.getElementById('btnSelecionarPastaProjeto').addEventListener('click', async () => {
  const pasta = await escolherPasta();
  if (pasta) await carregarProjetoPorPasta(pasta);
});

document.getElementById('btnProcurarPastaProjeto').addEventListener('click', async () => {
  const pasta = await escolherPasta();
  if (pasta) document.getElementById('pastaProjeto').value = pasta;
});

/**
 * Carrega um projeto existente (`POST /api/carregar-projeto`) e restaura o estado da tela.
 *
 * As duas opções servem à restauração automática da sessão perdida. A carga
 * manual — que é troca de projeto, não recuperação — usa os padrões e continua
 * repondo tudo e alertando quando falha.
 * @param {string} pasta - Pasta do projeto.
 * @param {Object} [opcoes]
 * @param {boolean} [opcoes.silencioso=false] - Falha sem `alert`, apenas devolvendo `false`.
 * @param {boolean} [opcoes.preservarCamposEditados=false] - Não sobrescreve os campos editados desde a última sincronia com o disco.
 * @returns {Promise<boolean>} `true` se o projeto foi carregado.
 * @example
 * await carregarProjetoPorPasta(pasta);
 * @example
 * await carregarProjetoPorPasta(pasta, { silencioso: true, preservarCamposEditados: true });
 */
async function carregarProjetoPorPasta(pasta, { silencioso = false, preservarCamposEditados = false } = {}) {
  try {
    const r = await fetch('/api/carregar-projeto', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pasta })
    });
    const data = await r.json();
    if (!r.ok) {
      if (!silencioso) alert(data.error || 'Erro ao carregar projeto');
      return false;
    }
    lembrarPastaProjeto(pasta);
    // A sessão voltou a ter projeto: o aviso perdeu o objeto.
    mostrarAvisoSessao(false);

    // Cards com os arquivos reais encontrados na pasta selecionada
    const container = document.getElementById('arquivosProjetoCarregado');
    if (data.arquivos?.length) {
      container.innerHTML = data.arquivos.map(a =>
        `<span style="background:#ede9fb;color:#4A3B8C;border-radius:6px;padding:4px 10px;font-size:.8rem">${escHtml(a.rotulo)}</span>`
      ).join('');
    } else {
      container.innerHTML = '';
    }

    // Marca etapas concluídas com base nos stages carregados
    const stageStepMap = { ementa: 1, pesquisa: 2, catalogo_temas: 25, plano_de_ensino: 3, plano_de_aula: 4, conteudo: 5 };
    let maxStep = 0;
    for (const stage of data.etapasCarregadas) {
      const step = stageStepMap[stage];
      if (step) { markDone(step); if (step > maxStep) maxStep = step; }
      if (stage.startsWith('aula') && stage.endsWith('_conteudo')) { markDone(5); maxStep = Math.max(maxStep, 5); }
    }
    if (data.stages) {
      Object.entries(data.stages).forEach(([stage, info]) => atualizarBadgeOrigem(stage, info.fonte, info.geradoEm));
    }

    // Repopula campos do formulário da Etapa 1
    if (data.config) {
      const c = data.config;
      CAMPOS_CONFIG_RESTAURAVEIS.forEach(id => {
        if (!deveReporCampo(id, preservarCamposEditados)) return;
        const el = document.getElementById(id);
        if (el && c[id] != null) el.value = c[id];
      });
      if (c.nivel) {
        const selecionados = c.nivel.split(',').map(n => n.trim());
        document.querySelectorAll('.nivel-check').forEach(cb => {
          cb.checked = selecionados.includes(cb.value);
        });
      }
      atualizarCamposModalidade();
      restaurarExemplos(c);
    }

    // Restaura metodologia no painel da Etapa 0
    if (data.metodologia) {
      const el = document.getElementById('metodologiaResult');
      el.innerHTML = renderMarkdown(data.metodologia);
      el.style.display = 'block';
      document.getElementById('metodologiaActions').style.display = 'block';
    }

    // Repopula campos de texto livre das Etapas 2–4
    if (data.inputs) {
      const inp = data.inputs;
      CAMPOS_INPUT_RESTAURAVEIS.forEach(id => {
        if (inp[id] == null) return;
        if (!deveReporCampo(id, preservarCamposEditados)) return;
        const el = document.getElementById(id);
        if (el) el.value = inp[id];
      });
    }

    const banner = document.getElementById('bannerProjetoCarregado');
    banner.style.display = 'block';
    banner.textContent = `✅ Projeto "${data.nome}" carregado — ${data.etapasCarregadas.length} etapas restauradas.`;
    if (data.camposFaltantes?.length)
      banner.textContent += ` Campos a reinserir: ${data.camposFaltantes.join(', ')}.`;
    if (data.aviso)
      banner.textContent += ` ⚠️ ${data.aviso}.`;

    // Só agora a sessão tem config.nome/pastaProjeto — GET /api/tokens passa a
    // conseguir localizar e devolver o histórico persistido (scr/token_usage.json).
    refreshTokenCounter();
    verificarSessao(); // o projeto voltou para a sessão: apaga o aviso, se estava aceso

    // Restaura catálogo de curadoria (Etapa 2.5) se presente no projeto
    if (data.catalogoTemas?.temas?.length) {
      // restaura checkboxes de níveis se gravados
      if (data.catalogoTemas.niveis_selecionados?.length) {
        ['basico', 'intermediario', 'avancado'].forEach(n => {
          const el = document.getElementById('nivel' + n.charAt(0).toUpperCase() + n.slice(1));
          if (el) el.checked = data.catalogoTemas.niveis_selecionados.includes(n);
        });
        document.getElementById('btnRegenerarCatalogo').style.display = '';
      }
      renderizarCatalogo(data.catalogoTemas);
      markDone(25);
      if (maxStep < 25 && data.etapasCarregadas.includes('plano_de_ensino')) maxStep = Math.max(maxStep, 3);
    } else {
      // O projeto carregado não tem catálogo: o que estiver na tela é de outro
      // projeto e precisa sair, senão o usuário age sobre um catálogo que a
      // sessão não tem.
      limparCatalogoDaTela();
    }

    // Restaura estado do preview para não exigir prévia desnecessária após reload
    if (data.previewAprovado) state.previewAprovado = data.previewAprovado;
    if (data.estadoAulas) state.estadoAulas = data.estadoAulas;
    atualizarBannerRetomar();

    if (maxStep > 0) setTimeout(() => goStep(maxStep), 800);

    // Tela e disco voltaram a concordar — menos nos campos que esta carga
    // deliberadamente não tocou, que seguem divergindo e seguem protegidos.
    if (!preservarCamposEditados) esquecerCamposEditados();
    return true;
  } catch (err) {
    if (!silencioso) alert('Erro ao carregar projeto: ' + err.message);
    return false;
  }
}

// ── Badge de origem ───────────────────────────────────────────────────────────
const STAGE_BADGE_MAP = {
  metodologia: 'origemMetodologia',
  pesquisa: 'origemEtapa2',
  plano_de_ensino: 'origemEtapa3',
  plano_de_aula: 'origemEtapa4',
  conteudo: 'origemEtapa5',
};

// Elemento de resultado de cada etapa fixa (re-render após importação).
// aulaNN_conteudo fica de fora: resultConteudo agrega todas as aulas e seria
// clobberado por um texto de aula única — a versão importada é persistida e
// aparece ao recarregar o projeto.
const STAGE_RESULT_MAP = {
  metodologia: 'metodologiaResult',
  pesquisa: 'resultSearch',
  plano_de_ensino: 'resultEnsino',
  plano_de_aula: 'resultAula',
  revisao_qualidade: 'resultRevisaoQualidade',
};

/**
 * Atualiza o selo de origem de uma etapa (gerado pela IA ou importado/editado pelo usuário).
 * @param {string} stage - Nome da etapa.
 * @param {('ia'|'usuario')} fonte
 * @param {string} [data] - Data da última alteração.
 */
function atualizarBadgeOrigem(stage, fonte, data) {
  const badgeId = STAGE_BADGE_MAP[stage];
  if (!badgeId) return;
  const el = document.getElementById(badgeId);
  if (!el) return;
  if (fonte === 'usuario') {
    const d = data ? new Date(data).toLocaleDateString('pt-BR') : '';
    el.className = 'badge-origem badge-usuario';
    el.textContent = `✏️ Versão do usuário${d ? ' · ' + d : ''}`;
  } else {
    el.className = 'badge-origem badge-ia';
    el.textContent = '🤖 Gerado pela IA';
  }
}

// ── Importar .docx editado ────────────────────────────────────────────────────
let _importarTextoBuffer = '';
let _importarStageBuffer = '';

/**
 * Abre o modal de importação de um .docx editado.
 * @param {string} [stageHint] - Etapa sugerida.
 */
function abrirImportar(stageHint) {
  _importarTextoBuffer = '';
  _importarStageBuffer = stageHint || '';
  document.getElementById('importarDeteccao').style.display = 'none';
  document.getElementById('importarSeletor').style.display = 'none';
  document.getElementById('btnConfirmarImportar').disabled = true;
  document.getElementById('importarFileInput').value = '';
  const modal = document.getElementById('modalImportar');
  modal.style.display = 'flex';
}

/**
 * Fecha o modal de importação.
 */
function fecharModalImportar() {
  document.getElementById('modalImportar').style.display = 'none';
}

document.getElementById('importarFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const form = new FormData();
  form.append('arquivo', file);
  const detDiv = document.getElementById('importarDeteccao');
  const selDiv = document.getElementById('importarSeletor');
  const btnConf = document.getElementById('btnConfirmarImportar');
  detDiv.style.display = 'none';
  selDiv.style.display = 'none';
  btnConf.disabled = true;
  try {
    const r = await fetch('/api/importar', { method: 'POST', body: form });
    const data = await r.json();
    if (!r.ok) { alert(data.error || 'Erro ao processar arquivo'); return; }
    _importarTextoBuffer = data.texto || '';
    if (data.detectadoPor === 'ambiguo') {
      selDiv.style.display = 'block';
      const sel = document.getElementById('importarStageSeletor');
      sel.innerHTML = (data.candidatos || []).map(c => `<option value="${escHtml(c.stage)}">${escHtml(c.titulo)}</option>`).join('');
      // Hint da etapa de origem do clique pré-seleciona (usuário pode trocar)
      const hint = _importarStageBuffer;
      if (hint && (data.candidatos || []).some(c => c.stage === hint)) {
        sel.value = hint;
        btnConf.disabled = false;
      } else {
        _importarStageBuffer = '';
      }
      sel.onchange = () => { _importarStageBuffer = sel.value; btnConf.disabled = !_importarStageBuffer; };
    } else {
      _importarStageBuffer = data.stagioDetectado;
      detDiv.style.display = 'block';
      detDiv.textContent = `Detectado: ${data.titulo} (${data.chars} caracteres) — via ${data.detectadoPor}`;
      btnConf.disabled = false;
    }
  } catch (err) {
    alert('Erro: ' + err.message);
  }
});

document.getElementById('btnConfirmarImportar').addEventListener('click', async () => {
  if (!_importarStageBuffer || !_importarTextoBuffer) return;

  // Aviso se stage já tem versão do usuário (regressão consciente)
  const badgeId = STAGE_BADGE_MAP[_importarStageBuffer];
  if (badgeId) {
    const el = document.getElementById(badgeId);
    if (el?.classList.contains('badge-usuario')) {
      if (!confirm('Este artefato já tem uma versão importada por você. Substituir pela nova versão?')) return;
    }
  }

  try {
    const r = await fetch('/api/importar/confirmar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ stage: _importarStageBuffer, texto: _importarTextoBuffer })
    });
    const data = await r.json();
    if (!r.ok) { alert(data.error || 'Erro ao confirmar'); return; }
    atualizarBadgeOrigem(_importarStageBuffer, 'usuario', new Date().toISOString());
    // Reflete o texto importado no resultado exibido da etapa
    const resultId = STAGE_RESULT_MAP[_importarStageBuffer];
    const resultEl = resultId && document.getElementById(resultId);
    if (resultEl) resultEl.innerHTML = renderMarkdown(_importarTextoBuffer);
    fecharModalImportar();
    alert(`Artefato "${_importarStageBuffer}" atualizado com sua versão.`);
  } catch (err) {
    alert('Erro: ' + err.message);
  }
});

// ── Copiar e exportar ────────────────────────────────────────────────────────
// Estas duas sumiram por engano no commit 6a2470d (remoção de Slides/Roteiros/
// Vídeo), enquanto os 16 botões que as chamam e a rota POST /api/export/:step
// continuaram. Restauradas na forma que tinham antes daquele commit.

/**
 * Copia para a área de transferência o texto exibido em um elemento de resultado.
 * @param {string} elId - Id do elemento cujo texto será copiado.
 * @returns {void}
 */
function copyResult(elId) {
  const el = document.getElementById(elId);
  const text = el.innerText || el.textContent;
  navigator.clipboard.writeText(text).then(() => {
    alert('Copiado para a área de transferência!');
  }).catch(() => {
    alert('Não foi possível copiar automaticamente. Selecione o texto manualmente.');
  });
}

/**
 * Exporta uma etapa como `.docx` pela rota `POST /api/export/:step`.
 *
 * O servidor grava o arquivo na pasta do projeto e devolve o caminho; não há
 * download pelo navegador (ver change arquivada `fix-export-step-no-download`).
 * @param {string} step - Etapa a exportar (`ementa`, `pesquisa`, `conteudo`…).
 * @returns {Promise<void>}
 */
async function exportDocx(step) {
  const body = step === 'pesquisa' ? { sites: state.sites } : {};
  try {
    const r = await fetch(`/api/export/${step}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!r.ok) {
      const err = await r.json();
      alert('Erro ao exportar: ' + (err.error || r.statusText));
      return;
    }

    const data = await r.json();
    if (data.saved) {
      alert(`Arquivo salvo em:\n${data.path}`);
    }
  } catch (err) {
    alert('Erro ao exportar: ' + err.message);
  }
}

// ── Sessão do servidor ───────────────────────────────────────────────────────

const CHAVE_PASTA = 'geradorConteudo.pastaProjeto';

/**
 * Guarda no navegador a pasta do projeto aberto, para que uma sessão perdida
 * possa ser refeita em um clique.
 *
 * No NAVEGADOR, e não no servidor: um ponteiro para "último projeto aberto"
 * gravado em disco seria um caminho pessoal em arquivo do servidor, e reataria
 * sessões que o usuário talvez não quisesse reatar. Aqui o caminho fica na
 * máquina de quem o digitou e some com a limpeza do navegador.
 * @param {string} pasta
 * @returns {void}
 * @example
 * lembrarPastaProjeto('D:/cursos/meu-curso');
 */
function lembrarPastaProjeto(pasta) {
  // `localStorage` lança em janela privada e com cookies de terceiros bloqueados:
  // lembrar a pasta é conforto, nunca motivo para derrubar o fluxo.
  try { if (pasta) localStorage.setItem(CHAVE_PASTA, pasta); } catch { /* sem armazenamento */ }
}

/**
 * A pasta do último projeto aberto neste navegador, ou `''`.
 * @returns {string}
 */
function pastaProjetoLembrada() {
  try { return localStorage.getItem(CHAVE_PASTA) || ''; } catch { return ''; }
}

/**
 * Ids dos campos da Etapa 1 que `carregarProjetoPorPasta` repõe a partir de
 * `data.config`.
 * @type {string[]}
 */
const CAMPOS_CONFIG_RESTAURAVEIS = [
  'nome', 'publico', 'carga', 'duracao', 'objetivos', 'modalidade',
  'distribuicaoHibrida', 'cargaSincronaPorAula', 'proporcaoTeoricoPratico',
  'preRequisitos', 'orientacoes', 'pastaProjeto'
];

/**
 * Ids dos campos de texto livre das Etapas 2–4 que `carregarProjetoPorPasta`
 * repõe a partir de `data.inputs`.
 * @type {string[]}
 */
const CAMPOS_INPUT_RESTAURAVEIS = ['topicos', 'limite', 'ajustesEnsino', 'observacoesAula'];

/**
 * Campos editados desde a última vez em que a tela e o disco concordaram.
 *
 * A restauração automática da sessão repõe os campos com o que está em disco.
 * Sem este registro ela apagaria, em silêncio, o texto que o usuário acabou de
 * digitar — e é exatamente por isso que a recuperação exigia um clique.
 * @type {Set<string>}
 */
const camposEditados = new Set();

// Um listener só, delegado: os campos já existem no HTML, mas um listener por
// campo precisaria ser religado se algum passar a ser criado dinamicamente.
document.addEventListener('input', e => {
  const id = e.target?.id;
  if (!id) return;
  if (CAMPOS_CONFIG_RESTAURAVEIS.includes(id) || CAMPOS_INPUT_RESTAURAVEIS.includes(id)) camposEditados.add(id);
});

/**
 * Esquece edições pendentes: estes campos voltaram a valer o que está em disco.
 * @param {string[]} [ids] - Campos a esquecer. Sem argumento, esquece todos.
 * @returns {void}
 * @example
 * esquecerCamposEditados(CAMPOS_CONFIG_RESTAURAVEIS); // a Etapa 1 acabou de ser salva
 */
function esquecerCamposEditados(ids) {
  if (!ids) { camposEditados.clear(); return; }
  ids.forEach(id => camposEditados.delete(id));
}

/**
 * Um campo deve receber o valor do disco nesta carga?
 *
 * Só a restauração automática preserva: a carga manual é troca de projeto, e
 * manter nela o que foi digitado para o projeto anterior seria pior do que
 * sobrescrever.
 * @param {string} id - Id do campo.
 * @param {boolean} preservarCamposEditados - Se a carga preserva o que o usuário digitou.
 * @returns {boolean} `true` se o valor do disco deve ser escrito no campo.
 * @example
 * if (deveReporCampo('topicos', true)) el.value = inp.topicos;
 */
function deveReporCampo(id, preservarCamposEditados) {
  return !(preservarCamposEditados && camposEditados.has(id));
}

/**
 * Mostra ou esconde o aviso de sessão sem projeto, com a ação de recarregar
 * quando o navegador sabe de que pasta se trata.
 *
 * Sem a pasta, o botão some e sobra o texto de orientação — que continua certo.
 * Oferecer um botão que não tem para onde ir seria pior que não oferecer nenhum.
 * @param {boolean} visivel
 */
function mostrarAvisoSessao(visivel) {
  const el = document.getElementById('bannerSessaoPerdida');
  if (el) el.style.display = visivel ? '' : 'none';
  const acao = document.getElementById('acaoRecarregarProjeto');
  if (acao) acao.style.display = visivel && pastaProjetoLembrada() ? '' : 'none';
}

// Restauração em curso, para que dois detectores simultâneos não carreguem o
// projeto duas vezes.
let restauracaoEmCurso = null;
// Uma falha não se destrava sozinha. `verificarSessao` roda a cada foco e a
// cada mudança de visibilidade: sem esta trava, uma pasta renomeada viraria uma
// requisição por alternância de janela, para sempre. O botão do aviso é que
// destrava — ele é o pedido explícito de nova tentativa.
let restauracaoFalhou = false;

/**
 * Diz na tela que a sessão voltou sozinha.
 *
 * Restaurar em silêncio seria pior que o clique que isso substitui: o usuário
 * veria a tela mudar sem motivo aparente e poderia concluir que perdeu
 * trabalho.
 * @returns {void}
 */
function anunciarSessaoRestaurada() {
  const banner = document.getElementById('bannerProjetoCarregado');
  if (!banner) return;
  banner.style.display = 'block';
  banner.textContent = '🔄 O servidor havia reiniciado e estava sem o projeto. Ele foi recarregado do disco — '
    + 'nada foi regerado, nenhuma etapa precisa ser refeita e o que você digitou continua na tela.';
}

/**
 * Reage à perda de sessão: reconstrói o projeto sozinho quando dá, e só acende
 * o aviso quando não dá.
 *
 * O aviso vermelho pedia um clique para fazer o que a página já sabia fazer: a
 * pasta está guardada no navegador, o projeto inteiro está em disco e recarregar
 * não custa nenhuma chamada paga. O clique só existia porque a recarga
 * sobrescreve os campos da tela — por isso a restauração automática preserva o
 * que o usuário digitou.
 * @returns {Promise<boolean>} `true` se a sessão foi reconstruída.
 * @example
 * if (data?.semProjeto) await avisarSessaoPerdida();
 */
async function avisarSessaoPerdida() {
  const pasta = pastaProjetoLembrada();
  if (!pasta || restauracaoFalhou) { mostrarAvisoSessao(true); return false; }
  if (restauracaoEmCurso) return restauracaoEmCurso;

  restauracaoEmCurso = (async () => {
    const ok = await carregarProjetoPorPasta(pasta, { silencioso: true, preservarCamposEditados: true });
    if (ok) anunciarSessaoRestaurada();
    else { restauracaoFalhou = true; mostrarAvisoSessao(true); }
    return ok;
  })();
  try {
    return await restauracaoEmCurso;
  } finally {
    restauracaoEmCurso = null;
  }
}

/**
 * Reconstrói a sessão a partir da pasta que o navegador guardou, sem refazer
 * nenhuma etapa paga: o projeto inteiro já está em disco.
 * @returns {Promise<void>}
 */
async function recarregarProjetoLembrado() {
  const pasta = pastaProjetoLembrada();
  if (!pasta) return;
  // O clique é o pedido explícito de nova tentativa: solta a trava que uma
  // falha anterior deixou.
  restauracaoFalhou = false;
  await carregarProjetoPorPasta(pasta);
}

/**
 * Pergunta ao servidor se a sessão ainda tem projeto (`GET /api/sessao`) e avisa
 * na tela quando não tem.
 *
 * A sessão do servidor vive só em memória: reiniciá-lo a esvazia, mas o cookie
 * sobrevive e a página continua exibindo o formulário preenchido. Sem esta
 * verificação, clicar em qualquer etapa gerava um curso inventado pelo modelo —
 * com nome e duração que o usuário nunca digitou — numa pasta genérica da
 * aplicação.
 *
 * Havendo pasta guardada, a sessão é reconstruída aqui mesmo: o valor devolvido
 * é a verdade DEPOIS da tentativa, não antes dela.
 * @returns {Promise<boolean>} `true` se há projeto na sessão.
 * @example
 * if (!(await verificarSessao())) return; // o aviso já está na tela
 */
async function verificarSessao() {
  try {
    const r = await fetch('/api/sessao');
    const data = await r.json();
    // Só é perda de sessão se a TELA mostra um projeto: numa aba recém-aberta,
    // sem nada preenchido, "não configurado" é o estado normal da Etapa 1.
    const telaComProjeto = !!(document.getElementById('nome')?.value || '').trim();
    if (data.configurado || !telaComProjeto) {
      mostrarAvisoSessao(false);
      return !!data.configurado;
    }
    return await avisarSessaoPerdida();
  } catch {
    return true; // falha de rede não é diagnóstico de sessão
  }
}

window.addEventListener('focus', () => { verificarSessao(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarSessao(); });

// ── Despachante de ações do HTML ─────────────────────────────────────────────

/**
 * Mapa de ações disparáveis por `data-acao` no HTML.
 *
 * Substitui os 30 atributos `onclick=` inline, que obrigariam a CSP a liberar
 * `script-src 'unsafe-inline'` — o que anularia a própria CSP. O argumento vem de
 * `data-arg`; `goStep` converte para número porque as pills da barra de etapas
 * comparam com `===` contra `+pill.dataset.step`, e a string quebraria o realce
 * em silêncio.
 * @type {Object<string, Function>}
 */
const ACOES = {
  exportDocx, abrirImportar, copyResult, retomarGeracao,
  gerarNovaRevisao, fecharModalImportar, recarregarProjetoLembrado,
  goStep: (arg) => goStep(Number(arg))
};

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-acao]');
  if (!el) return;
  const acao = ACOES[el.dataset.acao];
  if (acao) acao(el.dataset.arg);
});
