'use strict';

/**
 * @module tests/unit/guarda-sob-watch
 * @description O servidor recusa gerar quando está sob recarga automática.
 *
 * Uma geração dura minutos e a sessão vive só em memória. Sob `node --watch` —
 * o `npm run dev:watch` do projeto — qualquer toque em arquivo reinicia o processo,
 * inclusive um toque do OneDrive sincronizando a pasta. No Windows o filho
 * morre sem sinal e sem evento `exit`: nada vai para `falhas.log` e a queda
 * parece um crash sem rastro.
 *
 * Em 09/12/2026 o servidor subiu 47 vezes num dia, sete delas em 65 segundos, e
 * um desses reinícios apagou a sessão de um curso cuja Etapa 4 acabara de
 * concluir com as 20 aulas. A regra já estava no CLAUDE.md desde a véspera:
 * documentação não impede, guarda impede.
 *
 * A detecção é pela variável `WATCH_REPORT_DEPENDENCIES`, porque sob `--watch`
 * o processo filho tem `execArgv` VAZIO — o argumento não é visível de dentro.
 * Sendo mecanismo interno do Node, a ausência dela libera: o pior caso de um
 * Node futuro é voltar ao comportamento de antes, nunca uma recusa falsa.
 */

jest.mock('openai');
const { sobSupervisorDeRecarga, geracaoSobWatchPermitida, barrarSobWatch } = require('../../server');

const WATCH = 'WATCH_REPORT_DEPENDENCIES';
const ESCOTILHA = 'PERMITIR_GERACAO_SOB_WATCH';
const original = { [WATCH]: process.env[WATCH], [ESCOTILHA]: process.env[ESCOTILHA] };

const definir = (chave, valor) => {
  if (valor === undefined) delete process.env[chave];
  else process.env[chave] = valor;
};

afterEach(() => {
  definir(WATCH, original[WATCH]);
  definir(ESCOTILHA, original[ESCOTILHA]);
});

/** Resposta falsa que registra o que foi escrito no SSE. */
function respostaFalsa() {
  return {
    headersSent: true,
    encerrada: false,
    escrito: [],
    write(x) { this.escrito.push(String(x)); },
    end() { this.encerrada = true; },
    setHeader() {},
    flushHeaders() {},
    eventos() {
      return this.escrito.join('')
        .split('\n\n').filter(b => b.startsWith('data:'))
        .map(b => { try { return JSON.parse(b.replace(/^data:\s*/, '')); } catch { return null; } })
        .filter(Boolean);
    }
  };
}

describe('sobSupervisorDeRecarga', () => {
  test('variável presente denuncia o supervisor', () => {
    definir(WATCH, '1');
    expect(sobSupervisorDeRecarga()).toBe(true);
  });

  // O ponto da escolha: a variável é interna do Node, não API pública.
  test('variável ausente significa "não dá para saber" e NÃO denuncia', () => {
    definir(WATCH, undefined);
    expect(sobSupervisorDeRecarga()).toBe(false);
  });

  test('string vazia ainda é presença — quem define é o Node, não nós', () => {
    definir(WATCH, '');
    expect(sobSupervisorDeRecarga()).toBe(true);
  });

  test('lida por chamada, não na carga do módulo', () => {
    definir(WATCH, undefined);
    expect(sobSupervisorDeRecarga()).toBe(false);
    definir(WATCH, '1');
    expect(sobSupervisorDeRecarga()).toBe(true);
  });
});

describe('geracaoSobWatchPermitida', () => {
  test.each([['1', true], ['true', true], ['sim', true], ['0', false], ['nao', false], ['', false]])(
    'PERMITIR_GERACAO_SOB_WATCH=%p → %p', (valor, esperado) => {
      definir(ESCOTILHA, valor);
      expect(geracaoSobWatchPermitida()).toBe(esperado);
    });

  test('ausente é não permitido', () => {
    definir(ESCOTILHA, undefined);
    expect(geracaoSobWatchPermitida()).toBe(false);
  });
});

describe('barrarSobWatch', () => {
  test('sem supervisor, não barra e não escreve nada', () => {
    definir(WATCH, undefined);
    const res = respostaFalsa();
    expect(barrarSobWatch(res, 'plano de aula')).toBe(false);
    expect(res.escrito).toHaveLength(0);
    expect(res.encerrada).toBe(false);
  });

  test('sob supervisor, barra e encerra a resposta', () => {
    definir(WATCH, '1');
    const res = respostaFalsa();
    expect(barrarSobWatch(res, 'plano de aula')).toBe(true);
    expect(res.encerrada).toBe(true);
  });

  test('a recusa é um evento `error` com a marca `sobWatch`', () => {
    definir(WATCH, '1');
    const res = respostaFalsa();
    barrarSobWatch(res, 'plano de aula');
    const [ev] = res.eventos();
    expect(ev.type).toBe('error');
    expect(ev.sobWatch).toBe(true);
  });

  test('a mensagem nomeia a etapa, a causa e a saída', () => {
    definir(WATCH, '1');
    const res = respostaFalsa();
    barrarSobWatch(res, 'conteúdo das aulas');
    const { message } = res.eventos()[0];
    expect(message).toContain('conteúdo das aulas');
    expect(message).toMatch(/--watch/);
    // O caminho de saída. Qual comando é nomeado importa menos do que ele não
    // vigiar arquivos — isso está coberto em 'scripts de subida'.
    expect(message).toMatch(/suba com `[^`]+`/);
    expect(message).toMatch(/PERMITIR_GERACAO_SOB_WATCH/); // a escotilha
  });

  test('a escotilha libera mesmo sob supervisor', () => {
    definir(WATCH, '1');
    definir(ESCOTILHA, '1');
    const res = respostaFalsa();
    expect(barrarSobWatch(res, 'plano de aula')).toBe(false);
    expect(res.escrito).toHaveLength(0);
  });

  // A instrução "pare o servidor" PRODUZ a perda de sessão. Mandar fazer algo
  // sem dizer o que custa foi o que empurrou o usuário para o erro seguinte.
  test('a mensagem diz o que o reinício vai custar', () => {
    definir(WATCH, '1');
    const res = respostaFalsa();
    barrarSobWatch(res, 'plano de aula');
    const { message } = res.eventos()[0];
    expect(message).toMatch(/sessão começa vazia|sessão.*vazia/i);
    expect(message).toMatch(/recarregad/i);
    expect(message).toMatch(/nada se perde em disco/i);
  });

  test('a mensagem não depende da sessão: a guarda nem recebe uma', () => {
    expect(barrarSobWatch.length).toBe(2); // (res, etapa)
  });

  test('a escotilha sozinha não inventa supervisor', () => {
    definir(WATCH, undefined);
    definir(ESCOTILHA, '1');
    expect(barrarSobWatch(respostaFalsa(), 'plano de aula')).toBe(false);
  });
});

// O comando óbvio tem de ser o seguro. A guarda sozinha não bastou: em
// 10/12/2026 o log registrava 37 subidas seguidas sob recarga automática e
// nenhuma sem ela, porque `npm run dev` era o que o dedo digita — e era o único
// que não gerava curso. Trocar o nome resolve o que a mensagem não resolveu.
describe('scripts de subida', () => {
  const scripts = require('../../package.json').scripts;

  test('`npm run dev` NÃO vigia arquivos', () => {
    expect(scripts.dev).toBeDefined();
    expect(scripts.dev).not.toMatch(/--watch/);
  });

  test('a recarga automática se pede por extenso', () => {
    expect(scripts['dev:watch']).toMatch(/--watch/);
  });

  test('`npm start` continua subindo sem vigia', () => {
    expect(scripts.start).toBeDefined();
    expect(scripts.start).not.toMatch(/--watch/);
  });

  // Mandar o usuário para um comando que vigia arquivos seria devolvê-lo ao
  // mesmo erro que a recusa acabou de barrar.
  test('a recusa aponta para um comando que NÃO vigia', () => {
    definir(WATCH, '1');
    const res = respostaFalsa();
    barrarSobWatch(res, 'plano de aula');
    const { message } = res.eventos()[0];
    const apontado = message.match(/suba com `([^`]+)`/);
    expect(apontado).not.toBeNull();
    const comando = apontado[1].replace(/^npm run /, '');
    expect(scripts[comando] || scripts[apontado[1]]).not.toMatch(/--watch/);
  });
});

describe('cobertura da guarda no código', () => {
  const fs = require('fs');
  const path = require('path');
  const SERVER = fs.readFileSync(path.join(__dirname, '..', '..', 'server.js'), 'utf-8');

  // `barrarEtapaEmCurso` é a definição que o próprio projeto dá de "etapa
  // geradora". Guardar um conjunto menor deixaria uma porta aberta justamente
  // para a etapa mais cara.
  test('toda rota com trava de exclusividade também tem a guarda do watch', () => {
    const comTrava = [...SERVER.matchAll(/^\s*if \(barrarEtapaEmCurso\(sess, res, '([^']+)'\)\) return;/gm)].map(m => m[1]);
    const comWatch = [...SERVER.matchAll(/^\s*if \(barrarSobWatch\(res, '([^']+)'\)\) return;/gm)].map(m => m[1]);
    expect(comTrava.length).toBeGreaterThan(10);
    for (const etapa of comTrava) expect(comWatch).toContain(etapa);
  });

  // A ordem é o conteúdo da correção de 09/12/2026. A guarda nasceu DEPOIS de
  // `barrarSemProjeto`, ancorada à trava de exclusividade, e sob watch isso fazia
  // a rota anunciar o sintoma: dois cliques no mesmo botão, com dois reinícios
  // entre eles, deram mensagens diferentes para a mesma causa. Sob recarga
  // automática a sessão vazia é EFEITO do processo que acabou de morrer.
  test('a guarda do watch é a PRIMEIRA de cada rota geradora', () => {
    const porRota = (rx) => [...SERVER.matchAll(rx)].map(m => m.index);
    const watch = porRota(/^ {2}if \(barrarSobWatch\(res, '([^']+)'\)\) return;/gm);
    const semProjeto = porRota(/^ {2}if \(barrarSemProjeto\(sess, res\)\) return;/gm);
    const travas = porRota(/^ {2}if \(barrarEtapaEmCurso\(sess, res, '([^']+)'\)\) return;/gm);
    expect(watch.length).toBeGreaterThan(10);

    // Para cada `barrarSemProjeto`, existe um `barrarSobWatch` ANTES dele e mais
    // perto que qualquer outro: é a guarda da mesma rota.
    for (const i of semProjeto) {
      const anterior = watch.filter(w => w < i).pop();
      expect(anterior).toBeDefined();
      // Nada de `barrarSemProjeto` entre os dois: senão a guarda é de outra rota.
      expect(semProjeto.filter(s => s > anterior && s < i)).toHaveLength(0);
    }
    // E também antes da trava de exclusividade: recusar não pode tomar posse.
    for (const i of travas) {
      const anterior = watch.filter(w => w < i).pop();
      expect(anterior).toBeDefined();
      expect(travas.filter(t => t > anterior && t < i)).toHaveLength(0);
    }
  });

  // Gera (duas chamadas ao modelo) mas não tem trava de exclusividade: ficaria
  // de fora se a guarda seguisse só a lista da trava.
  test('/api/metodologia também é guardada', () => {
    expect(SERVER).toContain("barrarSobWatch(res, 'metodologia')");
  });
});
