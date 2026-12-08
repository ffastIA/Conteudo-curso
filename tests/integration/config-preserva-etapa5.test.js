'use strict';

/**
 * @file `POST /api/config` preserva os campos de que não é dona.
 *
 * `sess.config = req.body` substituía o objeto inteiro, e o payload da Etapa 1
 * não carrega `orientacoes`, `exemplosEscopo` nem `exemplosQtd` — os três
 * campos que `POST /api/orientacoes` grava na Etapa 5. Voltar à Etapa 1 para
 * corrigir um campo apagava as três escolhas, em silêncio: na recarga do
 * projeto a tela volta aos padrões do HTML sem nenhum aviso, e o material
 * seguinte sai com uma configuração que o usuário não escolheu.
 *
 * COMO ESTES TESTES OBSERVAM A PERDA: o apagamento acontece em memória, em toda
 * re-submissão da Etapa 1; o `projeto.json` só mostra isso no próximo
 * `saveProject`. A rota grava na hora quando a pasta do projeto muda, e é esse
 * o gatilho usado aqui — corrigir a pasta junto com o resto é o caso em que a
 * perda vira permanente de imediato. Sem a mudança de pasta a config em memória
 * fica igualmente truncada, e qualquer etapa seguinte persiste o estrago.
 *
 * O arquivo guarda os DOIS sentidos do erro: apagar o que a Etapa 5 escolheu no
 * projeto em andamento, e levar essa escolha para um projeto novo criado na
 * mesma sessão. A fronteira entre eles é a identidade do projeto — mesma pasta
 * ou mesmo nome de curso.
 */

jest.mock('openai');

const request = require('supertest');
const os = require('os');
const path = require('path');
const fs = require('fs');
const app = require('../../server');

const BASE = path.join(os.tmpdir(), 'gerador-conteudo-tests', 'config-preserva-etapa5');
const PASTA = path.join(BASE, 'curso');
const PASTA2 = path.join(BASE, 'curso-corrigido');
const CONFIG = {
  nome: 'Curso de Preservação',
  publico: 'Desenvolvedores júnior',
  carga: '2',
  duracao: '60',
  nivel: 'intermediario',
  objetivos: 'Aprender JavaScript',
  modalidade: 'online',
  proporcaoTeoricoPratico: '40% teórico / 60% prático',
  preRequisitos: 'Lógica de programação',
  pastaProjeto: PASTA
};

beforeAll(() => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});
afterAll(() => jest.restoreAllMocks());

beforeEach(() => {
  fs.rmSync(BASE, { recursive: true, force: true });
});

const configGravada = (pasta) =>
  JSON.parse(fs.readFileSync(path.join(pasta, 'scr', 'projeto.json'), 'utf-8')).config;

// `request.agent` e não `request`: sem o cookie de sessão entre as chamadas,
// cada POST cairia numa sessão nova e o cenário simplesmente não existiria.
async function sessao() {
  const ag = request.agent(app);
  await ag.post('/api/config').send(CONFIG);
  return ag;
}

describe('POST /api/config não apaga as escolhas da Etapa 5', () => {
  test('as orientações ao instrutor sobrevivem a uma correção na Etapa 1', async () => {
    const ag = await sessao();
    await ag.post('/api/orientacoes').send({ orientacoes: 'texto do instrutor' });

    await ag.post('/api/config').send({ ...CONFIG, duracao: '90', pastaProjeto: PASTA2 });

    expect(configGravada(PASTA2).orientacoes).toBe('texto do instrutor');
    expect(configGravada(PASTA2).duracao).toBe('90');
  });

  test('a escolha de exemplos sobrevive — inclusive a quantidade zero', async () => {
    // Zero é escolha legítima: um teste que só usasse 3 não pegaria uma
    // correção que confundisse "escolheu nenhum" com "não escolheu".
    for (const escolha of [{ exemplosEscopo: 'aula', exemplosQtd: 3 },
      { exemplosEscopo: 'objetivo', exemplosQtd: 0 }]) {
      fs.rmSync(BASE, { recursive: true, force: true });
      const ag = await sessao();
      await ag.post('/api/orientacoes').send({ orientacoes: '', ...escolha });
      await ag.post('/api/config').send({ ...CONFIG, duracao: '90', pastaProjeto: PASTA2 });

      const gravada = configGravada(PASTA2);
      expect(gravada.exemplosEscopo).toBe(escolha.exemplosEscopo);
      expect(gravada.exemplosQtd).toBe(escolha.exemplosQtd);
    }
  });

  test('a Etapa 1 continua podendo esvaziar os campos que são dela', async () => {
    const ag = await sessao();
    await ag.post('/api/orientacoes').send({ orientacoes: 'texto do instrutor' });

    await ag.post('/api/config').send({ ...CONFIG, preRequisitos: '', pastaProjeto: PASTA2 });

    // Preservar não pode virar merge cego: o campo da própria Etapa 1 esvazia.
    expect(configGravada(PASTA2).preRequisitos).toBe('');
    expect(configGravada(PASTA2).orientacoes).toBe('texto do instrutor');
  });

  // O outro lado da moeda, achado em review: preservar sem olhar de QUE projeto
  // se trata vazava as escolhas de um curso para o seguinte. A sessão sobrevive
  // à recarga da página, então "criar um projeto novo" acontece dentro da mesma
  // sessão do anterior.
  test('projeto novo na mesma sessão não herda as escolhas do anterior', async () => {
    const ag = await sessao();
    await ag.post('/api/orientacoes')
      .send({ orientacoes: 'texto do curso A', exemplosEscopo: 'aula', exemplosQtd: 3 });

    // Curso diferente, pasta diferente: nada aqui é o projeto anterior.
    await ag.post('/api/config').send({
      ...CONFIG, nome: 'Outro Curso', objetivos: 'Outra coisa', pastaProjeto: PASTA2
    });

    const gravada = configGravada(PASTA2);
    expect(gravada.nome).toBe('Outro Curso');
    for (const k of ['orientacoes', 'exemplosEscopo', 'exemplosQtd']) {
      expect(Object.prototype.hasOwnProperty.call(gravada, k)).toBe(false);
    }
  });

  // A fronteira entre os dois casos: renomear o curso sem sair da pasta segue
  // sendo o mesmo projeto, senão corrigir o nome apagaria a Etapa 5 de novo.
  test('renomear o curso na mesma pasta preserva as escolhas', async () => {
    const ag = await sessao();
    await ag.post('/api/orientacoes').send({ orientacoes: 'texto do instrutor' });

    await ag.post('/api/config').send({ ...CONFIG, nome: 'Curso de Preservação II' });
    // Mesma pasta: a gravação imediata não é disparada, então força-se uma
    // segunda submissão que muda a pasta — já com o nome novo, o que a torna
    // "mesmo projeto" pelo nome anterior.
    await ag.post('/api/config')
      .send({ ...CONFIG, nome: 'Curso de Preservação II', pastaProjeto: PASTA2 });

    expect(configGravada(PASTA2).orientacoes).toBe('texto do instrutor');
  });

  test('projeto que nunca passou pela Etapa 5 não ganha chaves indefinidas', async () => {
    const ag = await sessao();
    await ag.post('/api/config').send({ ...CONFIG, duracao: '90', pastaProjeto: PASTA2 });

    const gravada = configGravada(PASTA2);
    for (const k of ['orientacoes', 'exemplosEscopo', 'exemplosQtd']) {
      expect(Object.prototype.hasOwnProperty.call(gravada, k)).toBe(false);
    }
  });
});
