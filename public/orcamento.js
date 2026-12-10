/**
 * @module public/orcamento
 * @description Orçamento e custo na interface (navegador): painel com saldo, gasto
 * por etapa, perfil, modelos por papel e consumo; decisão do usuário depois de uma
 * pausa por orçamento ou de um disparo do disjuntor; e confirmação quando a
 * estimativa passa do saldo restante. Tudo via HTTP/SSE; a tela não guarda estado
 * além do que `GET /api/orcamento` devolve.
 */
'use strict';

// Orçamento e custo na interface (change governanca-de-custo): painel com saldo, gasto por
// etapa, perfil e alertas; decisão do usuário depois de uma pausa por orçamento ou de um
// disparo do disjuntor; e confirmação quando a estimativa passa do saldo restante.
// Tudo via HTTP/SSE; a tela não guarda estado além do que GET /api/orcamento devolve.

const orcamentoUI = { estado: null, resolver: null };

/**
 * Escapa os cinco caracteres especiais de HTML.
 *
 * Idêntica a `escHtml` (`public/app.js`) e a `esc` (`public/markdown.js`),
 * inclusive no apóstrofo; `tests/unit/esc-html.test.js` executa as três e
 * compara a saída.
 * @param {*} s - Qualquer valor; `null`/`undefined` viram string vazia.
 * @returns {string}
 */
const orcEsc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
/**
 * Formata um valor em US$ (mais casas para valores pequenos); `—` se vazio.
 * @param {?number} n
 * @returns {string}
 */
const orcUsd = (n) => (n === null || n === undefined || !Number.isFinite(Number(n))
  ? '—'
  : 'US$ ' + Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: Math.abs(Number(n)) < 1 ? 4 : 2 }));

const ROTULO_ESCOPO = { projeto: 'do projeto', dia: 'do dia', etapa: 'da etapa' };
const ROTULO_MOTIVO = {
  custo: 'o custo de uma aula passou muito da estimativa',
  erro_repetido: 'o mesmo erro se repetiu várias vezes seguidas',
  sem_ganho: 'o último ciclo de melhoria quase não elevou a nota',
  continuacoes: 'as continuações de um texto cortado chegaram ao limite',
  limite_ciclos: 'o perfil de custo atingiu o máximo de ciclos de melhoria'
};

/**
 * Faz uma requisição JSON à API do servidor.
 * @param {string} rota - Ex.: `/api/orcamento`.
 * @param {RequestInit} [opcoes] - Opções do `fetch`.
 * @returns {Promise<Object>} Corpo da resposta.
 * @throws {Error} Com a mensagem `error` do servidor quando a resposta não é 2xx.
 */
async function orcFetch(rota, opcoes) {
  const r = await fetch(rota, opcoes);
  const corpo = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(corpo.error || `Erro ${r.status}`);
  return corpo;
}

/**
 * Rótulo de cada papel de modelo na tela, na ordem do pipeline.
 * @type {Object<string, string>}
 */
const ROTULOS_PAPEL = {
  pesquisa: 'Pesquisa web',
  divisao: 'Divisão do curso em aulas',
  resumos: 'Resumos, roteiros e planos (demais etapas)',
  redacao: 'Redação do conteúdo',
  avaliacao: 'Avaliação (revisão e score)',
  juiz: 'Juiz final'
};

/**
 * HTML dos seletores de modelo por papel (só modelos permitidos; vazio = padrão do perfil).
 * @param {Object} e - Estado de `GET /api/orcamento`.
 * @returns {string}
 */
function orcSelectModelos(e) {
  const linhas = Object.entries(ROTULOS_PAPEL).map(([papel, rotulo]) => {
    const permitidos = e.modelosDisponiveis?.[papel] || [];
    const escolhido = e.modelosEscolhidos?.[papel] || '';
    const efetivo = e.modelos?.[papel] || '';
    const fixado = e.modelosOrigem?.[papel] === 'usuario';
    const opcoes = [`<option value=""${escolhido ? '' : ' selected'}>Padrão do perfil</option>`]
      .concat(permitidos.map(m => `<option value="${orcEsc(m)}"${m === escolhido ? ' selected' : ''}>${orcEsc(m)}</option>`));
    return `<label>${orcEsc(rotulo)} <select id="orcModelo_${papel}" data-papel="${papel}">${opcoes.join('')}</select>` +
      `<span class="field-hint">em uso: <code>${orcEsc(efetivo)}</code>${fixado ? ' (fixado por você)' : ''}</span></label>`;
  });
  return `<fieldset class="orcamento-modelos"><legend>Modelos da OpenAI (por papel)</legend>${linhas.join('')}</fieldset>`;
}

/**
 * HTML do seletor de perfil de custo.
 * @param {Object} e - Estado de `GET /api/orcamento`.
 * @param {string} id - `id` do elemento `select`.
 * @returns {string}
 */
function orcSelectPerfis(e, id) {
  return `<select id="${id}">${e.perfis.map(p => `<option value="${orcEsc(p.id)}"${p.id === e.perfil.id ? ' selected' : ''}>${orcEsc(p.rotulo)}</option>`).join('')}</select>`;
}

// ── Emblema do cabeçalho e painel ───────────────────────────────────────────
/**
 * Busca o estado do orçamento e o consumo e atualiza o emblema do cabeçalho e o painel.
 * Falhas de rede são ignoradas (o painel é informativo).
 * @returns {Promise<void>}
 */
async function atualizarOrcamento() {
  try {
    orcamentoUI.estado = await orcFetch('/api/orcamento');
    // O consumo (change consumo-de-tokens-com-valor) é complementar: se falhar, o resto do painel segue.
    orcamentoUI.consumo = await orcFetch('/api/consumo').catch(() => null);
    renderValorContador(orcamentoUI.consumo);
    renderEmblemaOrcamento(orcamentoUI.estado);
    renderPainelOrcamento(orcamentoUI.estado);
  } catch {
    // painel é informativo: falha de rede não deve incomodar o usuário
  }
}

// ── Consumo do projeto: tokens por modelo, tarifa da tabela de preços e valor em US$ ──
// Todos os números vêm prontos de GET /api/consumo; a tela só formata.
const orcNum = (n) => Number(n || 0).toLocaleString('pt-BR');
const orcTarifa = (n) => (n === null || n === undefined ? '—' : Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3 }));

// Valor em US$ e, havendo cotação em config/cambio.json, em reais (R$ vem pronto do servidor).
const orcBrl = (n) => (n === null || n === undefined ? '' : Number(n).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }));
const orcValor = (usd, brl) => (brl === null || brl === undefined ? orcUsd(usd) : `${orcUsd(usd)} · ${orcBrl(brl)}`);

/**
 * Mostra o valor em US$ (e R$, se houver cotação) ao lado do contador de tokens do cabeçalho.
 * @param {Object} c - Relatório de `GET /api/consumo`.
 */
function renderValorContador(c) {
  const el = document.getElementById('tokenValor');
  if (!el) return;
  el.textContent = c && c.totalUsd > 0 ? ` · ${orcValor(c.totalUsd, c.totalBrl)}` : '';
}

/**
 * Tabela HTML do consumo quebrado por etapa ou por dia.
 * @param {string} rotuloColuna - Título da primeira coluna.
 * @param {Object<string, Object>} mapa - Consumo por chave.
 * @returns {string}
 */
function orcQuebra(rotuloColuna, mapa) {
  const linhas = Object.entries(mapa || {}).sort(([a], [b]) => a.localeCompare(b));
  if (!linhas.length) return '';
  return `<table class="orcamento-tabela orcamento-consumo"><thead><tr><th>${orcEsc(rotuloColuna)}</th><th>Chamadas</th><th>Entrada (em cache)</th><th>Saída</th><th>Valor</th></tr></thead><tbody>` +
    linhas.map(([chave, v]) => `<tr><td>${orcEsc(chave)}</td><td>${orcNum(v.chamadas)}</td><td>${orcNum(v.tokens?.entrada)} (${orcNum(v.tokens?.entradaEmCache)})</td><td>${orcNum(v.tokens?.saida)}</td><td>${orcValor(v.valorUsd, v.valorBrl)}</td></tr>`).join('') +
    `</tbody></table>`;
}

/**
 * Monta o HTML da seção de consumo do painel: tokens por modelo, tarifa, valor e avisos
 * (consumo parcial, divergência com o gasto registrado, modelos sem preço).
 * @param {?Object} c - Relatório de `GET /api/consumo`.
 * @returns {string} HTML da seção (vazio sem relatório).
 */
function renderConsumo(c) {
  const titulo = '<h3 class="orcamento-subtitulo">Consumo do projeto</h3>';
  if (!c) return '';
  if (!(c.modelos || []).length && !c.parcial) return `${titulo}<p class="field-hint">Ainda não há consumo registrado neste projeto.</p>`;
  const avisos = [];
  if (c.parcial) avisos.push(`Parte do consumo é anterior a esta versão e não tem detalhe de tokens${c.naoDetalhadoUsd > 0 ? ` (gasto registrado sem detalhe: ${orcUsd(c.naoDetalhadoUsd)})` : ''}.`);
  if (c.divergente) avisos.push(`O valor pela tabela atual (${orcUsd(c.totalUsd)}) difere do gasto registrado (${orcUsd(c.registradoUsd)}); a tabela de preços pode ter mudado depois da geração. Os tetos usam o gasto registrado.`);
  if ((c.semPreco || []).length) avisos.push(`Sem preço cadastrado (fora do total): ${c.semPreco.join(', ')}.`);
  const modelos = c.modelos.map(m => `<tr><td><code>${orcEsc(m.modelo)}</code></td><td>${orcNum(m.chamadas)}</td><td>${orcNum(m.tokens.entrada)}</td><td>${orcNum(m.tokens.entradaEmCache)}</td><td>${orcNum(m.tokens.saida)}</td>` +
    `<td>${m.tarifa ? `${orcTarifa(m.tarifa.entrada)} / ${orcTarifa(m.tarifa.entradaEmCache)} / ${orcTarifa(m.tarifa.saida)}` : '—'}</td><td>${orcValor(m.valorUsd, m.valorBrl)}</td></tr>`).join('');
  const busca = c.buscaWeb?.chamadas > 0
    ? `<tr class="orcamento-sub"><td>Busca web</td><td>${orcNum(c.buscaWeb.chamadas)}</td><td colspan="3"></td><td>${orcUsd(c.buscaWeb.tarifaPorChamadaUsd)} por chamada</td><td>${orcValor(c.buscaWeb.valorUsd, c.buscaWeb.valorBrl)}</td></tr>`
    : '';
  return titulo +
    `<table class="orcamento-tabela orcamento-consumo"><thead><tr><th>Modelo</th><th>Chamadas</th><th>Entrada</th><th>Em cache</th><th>Saída</th><th>US$ por 1M (entrada / cache / saída)</th><th>Valor</th></tr></thead><tbody>` +
    modelos + busca +
    `<tr class="orcamento-total"><td>Total</td><td colspan="5"></td><td>${orcValor(c.totalUsd, c.totalBrl)}</td></tr></tbody></table>` +
    orcQuebra('Etapa', c.porEtapa) + orcQuebra('Dia', c.porDia) +
    (avisos.length ? `<ul class="orcamento-avisos">${avisos.map(a => `<li>${orcEsc(a)}</li>`).join('')}</ul>` : '') +
    `<p class="field-hint">Valor = tokens × tarifa de config/precos-modelos.json (vigência ${orcEsc(c.vigenciaPrecos || '—')}), em ${orcEsc(c.moeda)}. Conferência interna; a cobrança real é a da página de uso da OpenAI.${c.cambio ? ` Reais pela cotação de US$ 1 = ${orcBrl(c.cambio.usdBrl)}${c.cambio.data ? ` (${orcEsc(c.cambio.data)})` : ''}, de config/cambio.json.` : ''}</p>`;
}

/**
 * Atualiza o emblema de orçamento do cabeçalho (gasto, saldo, pausa ou disjuntor).
 * @param {Object} e - Estado de `GET /api/orcamento`.
 */
function renderEmblemaOrcamento(e) {
  const el = document.getElementById('orcamentoResumo');
  const btn = document.getElementById('btnOrcamento');
  if (!el || !btn) return;
  const pendente = e.pausa || e.disjuntor;
  const restantes = ['projeto', 'dia'].map(k => e[k]?.restanteUsd).filter(v => v !== null && v !== undefined);
  const restante = restantes.length ? Math.min(...restantes) : null;
  el.textContent = pendente
    ? `${e.perfil.rotulo} · decisão pendente`
    : restante !== null ? `${e.perfil.rotulo} · restam ${orcUsd(restante)}` : `${e.perfil.rotulo} · sem teto`;
  btn.classList.toggle('orcamento-alerta', !!pendente);
}

/**
 * Renderiza o painel de orçamento: tetos por escopo, perfil, modelos e alertas.
 * @param {Object} e - Estado de `GET /api/orcamento`.
 */
function renderPainelOrcamento(e) {
  const corpo = document.getElementById('orcamentoCorpo');
  if (!corpo) return;
  const linha = (rotulo, s) => `<tr><td>${rotulo}</td><td>${orcUsd(s?.tetoUsd)}</td><td>${orcUsd(s?.gastoUsd)}</td><td>${orcUsd(s?.restanteUsd)}</td></tr>`;
  const etapas = Object.entries(e.etapa?.porEtapa || {});
  const avisos = [];
  if (!e.ativo) avisos.push('Nenhum teto configurado: nada é barrado. Defina um teto abaixo ou nas variáveis ORCAMENTO_*.');
  if (!e.tarifaBuscaWebConfigurada) avisos.push('A tarifa da busca web (buscaWebPorChamadaUsd) não está configurada: o custo da pesquisa pode estar subestimado.');
  for (const a of e.avisosModelos || []) avisos.push(a.mensagem);
  corpo.innerHTML =
    `<table class="orcamento-tabela"><thead><tr><th>Escopo</th><th>Teto</th><th>Gasto</th><th>Restante</th></tr></thead><tbody>` +
    linha('Projeto', e.projeto) + linha('Dia (todos os projetos)', e.dia) +
    `<tr><td>Por etapa</td><td>${orcUsd(e.etapa?.tetoUsd)}</td><td colspan="2">${etapas.length ? '' : '—'}</td></tr>` +
    etapas.map(([nome, v]) => `<tr class="orcamento-sub"><td>↳ ${orcEsc(nome)}</td><td></td><td>${orcUsd(v.gastoUsd)}</td><td>${orcUsd(v.restanteUsd)}</td></tr>`).join('') +
    `</tbody></table>` +
    (avisos.length ? `<ul class="orcamento-avisos">${avisos.map(a => `<li>${orcEsc(a)}</li>`).join('')}</ul>` : '') +
    renderConsumo(orcamentoUI.consumo) +
    (e.perfil?.modeloPesquisa ? `<p class="field-hint">Modelo de pesquisa neste perfil: <code>${orcEsc(e.perfil.modeloPesquisa)}</code></p>` : '') +
    `<div class="orcamento-form">
       <label>Perfil de custo ${orcSelectPerfis(e, 'orcPerfil')}</label>
       ${orcSelectModelos(e)}
       <label>Teto do projeto (US$) <input id="orcTetoProjeto" type="number" min="0" step="0.01" value="${orcEsc(e.projeto?.tetoUsd ?? '')}" /></label>
       <label>Teto do dia (US$) <input id="orcTetoDia" type="number" min="0" step="0.01" value="${orcEsc(e.dia?.tetoUsd ?? '')}" /></label>
       <label>Teto por etapa (US$) <input id="orcTetoEtapa" type="number" min="0" step="0.01" value="${orcEsc(e.etapa?.tetoUsd ?? '')}" /></label>
       <button class="btn btn-primary btn-sm" id="btnSalvarOrcamento" type="button">Salvar</button>
       <span id="orcamentoSalvoMsg" class="field-hint"></span>
     </div>
     <p class="field-hint">Alerta em ${orcEsc(e.alertaPct)}% do teto · margem de reserva ${orcEsc(e.margemPct)}% · degradação automática ${e.degradacaoAutomatica ? 'ligada' : 'desligada'}. Estimativas são faixas, não valores exatos.</p>`;
  document.getElementById('btnSalvarOrcamento').addEventListener('click', salvarOrcamento);
}

/**
 * Envia os tetos, o perfil e os modelos escolhidos no painel (`POST /api/orcamento`).
 * @returns {Promise<void>}
 */
async function salvarOrcamento() {
  const num = (id) => {
    const v = document.getElementById(id).value.trim();
    return v === '' ? null : Number(v);
  };
  const msg = document.getElementById('orcamentoSalvoMsg');
  try {
    const e = orcamentoUI.estado;
    const corpo = { tetos: { projeto: num('orcTetoProjeto'), dia: num('orcTetoDia'), etapa: num('orcTetoEtapa') } };
    const perfil = document.getElementById('orcPerfil').value;
    if (perfil !== e.perfil.id) corpo.perfil = perfil;
    const modelos = {};
    for (const papel of Object.keys(ROTULOS_PAPEL)) {
      const el = document.getElementById(`orcModelo_${papel}`);
      if (!el) continue;
      const novo = el.value || null;
      if (novo !== (e.modelosEscolhidos?.[papel] || null)) modelos[papel] = novo;
    }
    if (Object.keys(modelos).length) corpo.modelos = modelos;
    const resposta = await orcFetch('/api/orcamento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    await atualizarOrcamento();
    document.getElementById('orcamentoSalvoMsg').textContent = ['Salvo.', ...(resposta.avisos || [])].join(' ');
  } catch (err) {
    if (msg) msg.textContent = err.message;
  }
}

/**
 * Abre o painel de orçamento e atualiza os dados.
 */
function abrirPainelOrcamento() {
  document.getElementById('orcamentoOverlay').style.display = 'flex';
  atualizarOrcamento();
}

/**
 * Fecha o painel de orçamento (resolve uma decisão pendente como "não seguir").
 */
function fecharPainelOrcamento() {
  document.getElementById('orcamentoOverlay').style.display = 'none';
  document.getElementById('orcamentoDecisao').style.display = 'none';
  const r = orcamentoUI.resolver;
  orcamentoUI.resolver = null;
  if (r) r(false);
}

/**
 * Mostra o bloco de decisão no painel.
 * @param {Object} decisao
 * @param {string} decisao.titulo
 * @param {string} decisao.mensagem
 * @param {string} decisao.controles - HTML dos botões de decisão.
 * @param {string} [decisao.detalhes=''] - HTML do resumo da situação, entre a mensagem e os botões.
 * @returns {Promise<boolean>} `true` para seguir, `false` para não seguir.
 */
function mostrarDecisaoOrcamento({ titulo, mensagem, controles, detalhes = '' }) {
  const caixa = document.getElementById('orcamentoDecisao');
  caixa.innerHTML = `<h3>${orcEsc(titulo)}</h3><p>${orcEsc(mensagem)}</p>${detalhes}<div class="orcamento-decisao-acoes">${controles}</div><p id="orcamentoDecisaoMsg" class="field-hint"></p>`;
  caixa.style.display = 'block';
  document.getElementById('orcamentoOverlay').style.display = 'flex';
  return new Promise(resolver => { orcamentoUI.resolver = resolver; });
}

/**
 * Resolve a decisão pendente e atualiza o painel.
 * @param {boolean} valor - Resultado da decisão.
 * @param {string} [mensagem] - Mensagem exibida no painel.
 */
function concluirDecisao(valor, mensagem) {
  const r = orcamentoUI.resolver;
  orcamentoUI.resolver = null;
  const msg = document.getElementById('orcamentoDecisaoMsg');
  if (msg && mensagem) msg.textContent = mensagem;
  atualizarOrcamento();
  if (r) r(valor);
}

/**
 * Envia a decisão ao servidor (`POST /api/orcamento`) e conclui a decisão pendente.
 * @param {Object} corpo - Ex.: `{ decisao: 'aumentar-limite', ... }`.
 * @param {string} mensagemOk - Mensagem de sucesso.
 * @param {boolean} [valor=true] - Resultado da decisão em caso de sucesso.
 * @returns {Promise<void>}
 */
async function enviarDecisao(corpo, mensagemOk, valor = true) {
  try {
    await orcFetch('/api/orcamento', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo) });
    concluirDecisao(valor, mensagemOk);
  } catch (err) {
    const msg = document.getElementById('orcamentoDecisaoMsg');
    if (msg) msg.textContent = err.message;
  }
}

/**
 * Pergunta ao usuário o que fazer depois de uma pausa por orçamento (aumentar o teto,
 * trocar de perfil ou parar).
 * @param {Object} info - Evento SSE `pausado_orcamento`.
 * @param {?HTMLElement} [logPanel=null] - Painel de log da etapa, onde o resultado da decisão é registrado.
 * @returns {Promise<boolean>} `true` para retomar a etapa.
 */
async function decidirPausaOrcamento(info, logPanel = null) {
  await atualizarOrcamento();
  const e = orcamentoUI.estado;
  const escopo = info.escopo;
  const sugestao = Math.ceil((Number(info.tetoUsd) || 1) * 2 * 100) / 100;
  const promessa = mostrarDecisaoOrcamento({
    titulo: 'Geração pausada por orçamento',
    mensagem: `O gasto ${ROTULO_ESCOPO[escopo] || escopo} é ${orcUsd(info.gastoUsd)} e a próxima chamada custaria ~${orcUsd(info.estimativaProximaUsd)}, acima do teto de ${orcUsd(info.tetoUsd)}. O que já foi gerado está salvo; depois de decidir, execute a etapa de novo para continuar de onde parou.`,
    controles:
      `<label>Novo teto (US$) <input id="orcNovoTeto" type="number" min="0" step="0.01" value="${orcEsc(sugestao)}" /></label>
       <button class="btn btn-primary btn-sm" id="orcAumentar" type="button">Aumentar o teto</button>
       <label>Perfil ${orcSelectPerfis(e, 'orcDecPerfil')}</label>
       <button class="btn btn-secondary btn-sm" id="orcTrocar" type="button">Trocar o perfil</button>
       <button class="btn btn-ghost btn-sm" id="orcCancelar" type="button">Cancelar</button>`
  });
  document.getElementById('orcAumentar').addEventListener('click', () => {
    const valor = Number(document.getElementById('orcNovoTeto').value);
    enviarDecisao({ tetos: { [escopo]: valor } }, 'Teto atualizado. Execute a etapa de novo para continuar.');
  });
  document.getElementById('orcTrocar').addEventListener('click', () =>
    enviarDecisao({ perfil: document.getElementById('orcDecPerfil').value }, 'Perfil trocado. Execute a etapa de novo para continuar.'));
  document.getElementById('orcCancelar').addEventListener('click', () => concluirDecisao(false));
  return fecharAposDecisao(promessa, logPanel);
}

/**
 * Aguarda a decisão, registra o resultado no log da etapa e fecha o painel de orçamento.
 * Sem isso o painel fica cobrindo a etapa depois que o usuário decide.
 * @param {Promise<boolean>} promessa - Promessa devolvida por {@link mostrarDecisaoOrcamento}.
 * @param {?HTMLElement} logPanel - Painel de log da etapa, ou `null` para não registrar.
 * @returns {Promise<boolean>} O resultado da decisão.
 */
async function fecharAposDecisao(promessa, logPanel) {
  const seguir = await promessa;
  const mensagem = document.getElementById('orcamentoDecisaoMsg')?.textContent?.trim();
  if (logPanel && mensagem) warnLog(logPanel, mensagem);
  document.getElementById('orcamentoOverlay').style.display = 'none';
  document.getElementById('orcamentoDecisao').style.display = 'none';
  return seguir;
}

/**
 * Formata um multiplicador do disjuntor (ex.: `2×`, `2,5×`).
 * @param {?number} n
 * @returns {string}
 */
const orcFator = (n) => `${Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}×`;

/**
 * Frase em linguagem comum explicando por que o disjuntor interrompeu a etapa,
 * usando os números do próprio evento SSE.
 * @param {Object} info - Evento SSE `disjuntor`.
 * @returns {string} Texto puro (sem HTML).
 * @example
 * motivoDoDisjuntor({ motivo: 'custo', unidade: 'aula 7', valores: { custoUsd: 0.112, estimativaUsd: 0.05 } });
 * // → 'A aula 7 já custou US$ 0,1120 e o previsto era US$ 0,0500 — 2,24× o previsto.'
 */
function motivoDoDisjuntor(info) {
  const v = info.valores || {};
  const onde = info.unidade ? `A ${info.unidade}` : 'A etapa';
  switch (info.motivo) {
    case 'custo': {
      const prev = Number(v.estimativaUsd);
      const vezes = prev > 0 ? ` — ${orcFator(Number(v.custoUsd) / prev)} o previsto.` : '.';
      return `${onde} já custou ${orcUsd(v.custoUsd)} e o previsto era ${orcUsd(v.estimativaUsd)}${vezes}`;
    }
    case 'erro_repetido':
      return `O mesmo erro (${v.codigo || 'desconhecido'}) se repetiu ${v.vezes || 0} vezes seguidas${info.unidade ? ` em ${info.unidade}` : ''}.`;
    case 'sem_ganho':
      return `O último ciclo de melhoria elevou a nota em apenas ${v.ganhoMedio}, abaixo do mínimo de ${v.ganhoMin}.`;
    case 'continuacoes':
      return `${onde} foi cortada por tamanho e as continuações chegaram ao limite sem terminar o texto.`;
    case 'limite_ciclos':
      return `O perfil de custo permite ${v.max} ciclo(s) de melhoria e o projeto já tem ${v.ciclos}.`;
    default:
      return ROTULO_MOTIVO[info.motivo] || String(info.motivo);
  }
}

/**
 * Limite de segurança vigente, descrito conforme o motivo do disparo.
 * @param {string} motivo - Motivo do evento `disjuntor`.
 * @param {Object} limites - Campo `limites` de `GET /api/orcamento`.
 * @returns {?string} Descrição, ou `null` quando o motivo não tem limite exibível.
 */
function limiteVigente(motivo, limites) {
  if (!limites) return null;
  if (motivo === 'custo') return Number(limites.fatorCusto) > 0 ? `${orcFator(limites.fatorCusto)} o previsto` : null;
  if (motivo === 'erro_repetido') return `${limites.errosSeguidos} erros seguidos`;
  if (motivo === 'sem_ganho') return `ganho mínimo de ${limites.ganhoMin}`;
  return null;
}

/**
 * HTML do resumo da situação mostrado acima dos botões: por que parou, limite em uso,
 * perfil ativo e saldo do projeto. Linhas sem dado disponível são omitidas.
 * @param {Object} info - Evento SSE `disjuntor`.
 * @param {?Object} e - Estado de `GET /api/orcamento`.
 * @returns {string}
 */
function blocoSituacaoDisjuntor(info, e) {
  const linhas = [['Por que parou', motivoDoDisjuntor(info)]];
  const limite = limiteVigente(info.motivo, e?.limites);
  if (limite) linhas.push(['Limite de segurança em uso', limite]);
  if (e?.perfil) linhas.push(['Perfil de custo', e.perfil.rotulo || e.perfil.id]);
  const p = e?.projeto;
  if (p && p.tetoUsd !== null && p.tetoUsd !== undefined) {
    linhas.push(['Gasto do projeto', `${orcUsd(p.gastoUsd)} de ${orcUsd(p.tetoUsd)} — restam ${orcUsd(p.restanteUsd)}`]);
  }
  return `<div class="orcamento-situacao">${linhas
    .map(([rotulo, valor]) => `<p><strong>${orcEsc(rotulo)}:</strong> ${orcEsc(valor)}</p>`).join('')}</div>`;
}

/**
 * HTML de uma ação do painel: botão com uma linha explicando o efeito concreto.
 * @param {Object} acao
 * @param {string} acao.id - `id` do botão.
 * @param {string} acao.rotulo - Texto do botão.
 * @param {string} acao.hint - Explicação do efeito.
 * @param {string} [acao.classe='btn-secondary'] - Classe de estilo do botão.
 * @returns {string}
 */
function acaoDecisaoHtml({ id, rotulo, hint, classe = 'btn-secondary' }) {
  return `<div class="orcamento-acao">` +
    `<button class="btn ${classe} btn-sm" id="${id}" type="button">${orcEsc(rotulo)}</button>` +
    `<span class="field-hint">${orcEsc(hint)}</span></div>`;
}

/**
 * Explicação do efeito de `aumentar-limite`, com o valor que passará a valer
 * (mesma regra aplicada pelo servidor em `ajustar()`).
 * @param {string} motivo - Motivo do evento `disjuntor`.
 * @param {Object} limites - Campo `limites` de `GET /api/orcamento`.
 * @returns {string}
 */
function hintAumentarLimite(motivo, limites) {
  const fator = Number(limites?.fatorCusto);
  switch (motivo) {
    case 'custo':
      return fator > 0
        ? `O limite passa de ${orcFator(fator)} para ${orcFator(fator * 1.5)} o previsto e vale também para as próximas aulas.`
        : 'O limite de custo é elevado e vale também para as próximas aulas.';
    case 'erro_repetido':
      return `Passa a tolerar ${Number(limites?.errosSeguidos || 0) + 2} erros seguidos antes de parar de novo.`;
    case 'sem_ganho':
      return 'Passa a aceitar ganhos menores entre os ciclos de melhoria.';
    case 'continuacoes':
      return 'Libera mais uma continuação para terminar o texto que foi cortado.';
    case 'limite_ciclos':
      return 'Libera mais um ciclo de melhoria para este projeto.';
    default:
      return 'Eleva o limite que causou a interrupção.';
  }
}

/**
 * Pergunta ao usuário o que fazer depois de um disparo do disjuntor, mostrando a
 * situação atual (por que parou, limite em uso, perfil e saldo) e o efeito de cada
 * ação. "Continuar" só aparece no motivo `custo`, único gatilho avaliado por unidade.
 * @param {Object} info - Evento SSE `disjuntor`.
 * @param {?HTMLElement} [logPanel=null] - Painel de log da etapa, onde o resultado da decisão é registrado.
 * @returns {Promise<boolean>} `true` para retomar a etapa, `false` para não retomar.
 */
async function decidirDisjuntor(info, logPanel = null) {
  await atualizarOrcamento();
  const e = orcamentoUI.estado;
  const limites = e?.limites || {};
  const unidade = info.unidade || null;
  // Só o gatilho de custo é avaliado por unidade (verificarUnidade): liberar uma
  // unidade nos demais motivos não teria efeito nenhum.
  const podeContinuar = info.motivo === 'custo' && !!unidade;
  const fatorAtual = Number(limites.fatorCusto) > 0 ? `${orcFator(limites.fatorCusto)} o previsto` : 'o mesmo';

  const controles = [
    podeContinuar ? acaoDecisaoHtml({
      id: 'orcContinuar', classe: 'btn-primary',
      rotulo: `Continuar ${unidade}`,
      hint: `Gera a ${unidade} até o fim desta vez. O limite do projeto continua ${fatorAtual}.`
    }) : '',
    acaoDecisaoHtml({
      id: 'orcLimite', classe: podeContinuar ? 'btn-secondary' : 'btn-primary',
      rotulo: 'Aumentar o limite',
      hint: hintAumentarLimite(info.motivo, limites)
    }),
    `<div class="orcamento-acao"><label>Perfil de custo ${orcSelectPerfis(e, 'orcDecPerfil')}</label>` +
      `<button class="btn btn-secondary btn-sm" id="orcTrocar" type="button">Usar este perfil</button>` +
      `<span class="field-hint">Um perfil mais econômico usa modelos mais baratos e a etapa segue.</span></div>`,
    unidade ? acaoDecisaoHtml({
      id: 'orcPular', rotulo: `Pular ${unidade}`,
      // Sem artigo e sem adjetivo com gênero: a unidade tanto pode ser "aula 7"
      // quanto "ciclo de melhoria".
      hint: `Segue sem gerar ${unidade}. Fica registrado como incompleto e dá para refazer depois.`
    }) : '',
    acaoDecisaoHtml({
      id: 'orcParar', classe: 'btn-ghost', rotulo: 'Parar por agora',
      hint: 'Nada é perdido: o que já foi gerado continua salvo e você decide depois.'
    })
  ].join('');

  const promessa = mostrarDecisaoOrcamento({
    titulo: 'A geração foi interrompida por segurança',
    mensagem: 'O sistema parou sozinho porque algo saiu do esperado. Veja o que aconteceu e escolha como seguir — a etapa recomeça de onde parou.',
    detalhes: blocoSituacaoDisjuntor(info, e),
    controles
  });

  if (podeContinuar) {
    document.getElementById('orcContinuar').addEventListener('click', () =>
      enviarDecisao({ decisao: 'continuar' }, `${unidade} liberada só desta vez — retomando a geração.`));
  }
  document.getElementById('orcLimite').addEventListener('click', () =>
    enviarDecisao({ decisao: 'aumentar-limite' }, 'Limite aumentado — retomando a geração.'));
  document.getElementById('orcTrocar').addEventListener('click', () =>
    enviarDecisao({ decisao: 'trocar-perfil', perfil: document.getElementById('orcDecPerfil').value }, 'Perfil trocado — retomando a geração.'));
  if (unidade) {
    document.getElementById('orcPular').addEventListener('click', () =>
      enviarDecisao({ decisao: 'pular' }, `${unidade} pulada e marcada como incompleta — retomando a geração.`));
  }
  document.getElementById('orcParar').addEventListener('click', () =>
    concluirDecisao(false, 'Decisão adiada — o aviso continua pendente e nada foi gerado.'));

  return fecharAposDecisao(promessa, logPanel);
}

/**
 * Antes de uma etapa pesada, pede confirmação se a faixa máxima da estimativa passar
 * do saldo restante (sugerindo um novo teto).
 * @param {string} etapa - Ex.: `pesquisa-curso`, `curadoria`, `conteudo`, `revisao`, `pesquisa-modulos`.
 * @returns {Promise<boolean>} `true` para seguir (também quando a estimativa falha).
 */
async function confirmarEstimativa(etapa) {
  let e;
  try { e = await orcFetch(`/api/estimativa?etapa=${encodeURIComponent(etapa)}`); } catch { return true; }
  if (!e.excedeSaldo) return true;
  const sugestao = Math.ceil(((e.custoProjetoUsd || 0) + e.custoUsd.maximo) * 1.2 * 100) / 100;
  const promessa = mostrarDecisaoOrcamento({
    titulo: 'A estimativa passa do saldo restante',
    mensagem: `A faixa máxima estimada desta etapa é ${orcUsd(e.custoUsd.maximo)}, e o saldo restante é ${orcUsd(e.saldo.restanteUsd)}. É uma estimativa, não um valor exato. Se o teto for atingido, a etapa pausa e o que foi gerado fica salvo.`,
    controles:
      `<button class="btn btn-primary btn-sm" id="orcContinuar" type="button">Continuar mesmo assim</button>
       <label>Novo teto do projeto (US$) <input id="orcNovoTeto" type="number" min="0" step="0.01" value="${sugestao}" /></label>
       <button class="btn btn-secondary btn-sm" id="orcAumentar" type="button">Aumentar o teto e continuar</button>
       <button class="btn btn-ghost btn-sm" id="orcCancelar" type="button">Cancelar</button>`
  });
  document.getElementById('orcContinuar').addEventListener('click', () => concluirDecisao(true));
  document.getElementById('orcAumentar').addEventListener('click', () =>
    enviarDecisao({ tetos: { projeto: Number(document.getElementById('orcNovoTeto').value) } }, 'Teto atualizado.'));
  document.getElementById('orcCancelar').addEventListener('click', () => concluirDecisao(false));
  const seguir = await promessa;
  document.getElementById('orcamentoOverlay').style.display = 'none';
  document.getElementById('orcamentoDecisao').style.display = 'none';
  return seguir;
}

/**
 * Trata os eventos SSE da governança de custo (`alerta_orcamento`, `perfil_alterado`,
 * `pausado_orcamento`, `disjuntor`), registrando-os no log da etapa.
 * @param {Object} msg - Evento SSE.
 * @param {HTMLElement} logPanel - Painel de log da etapa.
 * @returns {?function(): Promise<boolean>} Decisão a abrir depois do evento de erro, ou `null`.
 */
function tratarEventoOrcamento(msg, logPanel) {
  if (msg.type === 'alerta_orcamento') {
    warnLog(logPanel, `Orçamento ${ROTULO_ESCOPO[msg.escopo] || msg.escopo} em ${msg.pct}% do teto (${orcUsd(msg.gastoUsd)} de ${orcUsd(msg.tetoUsd)}).`);
    atualizarOrcamento();
    return null;
  }
  if (msg.type === 'perfil_alterado') {
    warnLog(logPanel, `Perfil de custo reduzido de ${msg.de} para ${msg.para} (${msg.motivo}).`);
    atualizarOrcamento();
    return null;
  }
  if (msg.type === 'pausado_orcamento') {
    warnLog(logPanel, 'Geração pausada por orçamento — o que já foi gerado está salvo.');
    return () => decidirPausaOrcamento(msg, logPanel);
  }
  if (msg.type === 'disjuntor') {
    // `pendente` é um disparo ANTERIOR que ninguém resolveu: a etapa nem chegou a
    // rodar. Dizer "acionado" aqui fazia a unidade do disparo velho (ex.: "aula 2")
    // aparecer no log de uma execução que estava em outra aula, como se tivesse
    // disparado de novo.
    warnLog(logPanel, msg.pendente
      ? 'Esta etapa não começou: um disparo anterior do disjuntor ainda espera sua decisão.'
      : 'Disjuntor acionado — a etapa foi interrompida para você decidir.');
    return () => decidirDisjuntor(msg, logPanel);
  }
  return null;
}

document.getElementById('btnOrcamento').addEventListener('click', abrirPainelOrcamento);
document.getElementById('btnFecharOrcamento').addEventListener('click', fecharPainelOrcamento);
document.getElementById('orcamentoOverlay').addEventListener('click', (e) => { if (e.target.id === 'orcamentoOverlay') fecharPainelOrcamento(); });
atualizarOrcamento();
