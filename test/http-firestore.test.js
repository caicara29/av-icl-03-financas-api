import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { Firestore } from '@google-cloud/firestore';
import { criarApp } from '../src/app.js';
import { abrirMovimentacoes } from '../src/firestore.js';
import { criarGemini } from '../src/gemini.js';

const host = process.env.FIRESTORE_EMULATOR_HOST;

test('API HTTP com o emulador oficial do Firestore', { skip: !host && 'Defina FIRESTORE_EMULATOR_HOST para executar.' }, async (t) => {
  assert.match(host, /^(localhost|127\.0\.0\.1):\d+$/);
  const db = new Firestore({ projectId: 'demo-financas' });
  const colecao = 'teste_' + randomUUID();
  const chamadas = [];
  const classificacao = { descricao: 'Pizza', valor: 12.5, tipo: 'DESPESA', categoria: 'ALIMENTACAO' };
  const cliente = { models: { async generateContent(pedido) {
    chamadas.push(JSON.parse(pedido.contents));
    if (!pedido.config.responseJsonSchema) return { text: 'Texto de teste' };
    if (pedido.config.responseJsonSchema.properties.movimentacao) {
      return { text: JSON.stringify({ movimentacao: classificacao }) };
    }
    return { text: JSON.stringify({ analise: 'Análise de teste', recomendacoes: ['Dica de teste'] }) };
  } } };
  const app = criarApp({
    repositorio: abrirMovimentacoes(db, colecao),
    gemini: criarGemini({ cliente, modelo: 'simulado' }),
    token: 'token-local-de-teste',
  });
  const servidor = app.listen(0, '127.0.0.1');
  await once(servidor, 'listening');
  t.after(async () => {
    await new Promise((resolve) => servidor.close(resolve));
    try {
      await db.recursiveDelete(db.collection(colecao));
    } finally {
      await db.terminate();
    }
  });
  const url = 'http://127.0.0.1:' + servidor.address().port;
  async function chamar(metodo, caminho, corpo) {
    const resposta = await fetch(url + caminho, {
      method: metodo, headers: { authorization: 'Bearer token-local-de-teste', 'content-type': 'application/json' },
      ...(corpo && { body: JSON.stringify(corpo) }),
    });
    return { status: resposta.status, dados: resposta.status === 204 ? null : await resposta.json() };
  }
  const movs = '/api/movimentacoes';
  const financeiro = '/api/financeiro/';
  const despesa = { ...classificacao, data: '2026-12-01' };
  let id;
  await t.test('protege o extrato e expõe o status do serviço', async () => {
    assert.equal((await fetch(url + movs)).status, 401);
    assert.equal((await fetch(url)).status, 200);
  });
  await t.test('cria, recupera e lista documentos em ordem de data', async () => {
    const primeira = await chamar('POST', movs, despesa);
    assert.equal(primeira.status, 201);
    id = primeira.dados.id;
    assert.equal((await db.collection(colecao).doc(id).get()).get('valorCentavos'), 1250);
    assert.deepEqual((await chamar('GET', movs + '/' + id)).dados, { id, ...despesa });
    const anteriores = [
      { ...despesa, descricao: 'Bolsa fictícia', tipo: 'RECEITA', categoria: 'OUTROS', valor: 150, data: '2026-12-31' },
      { ...despesa, descricao: 'Ônibus', categoria: 'TRANSPORTE', valor: 5, data: '2026-11-30' },
      { ...despesa, descricao: 'Cinema', categoria: 'LAZER', valor: 20, data: '2027-01-01' },
    ];
    for (const mov of anteriores) assert.equal((await chamar('POST', movs, mov)).status, 201);
    assert.deepEqual((await chamar('GET', movs)).dados.map((x) => x.data), ['2027-01-01', '2026-12-31', '2026-12-01', '2026-11-30']);
  });
  await t.test('atualiza uma movimentação e recalcula saldo, resumo e categorias', async () => {
    const alterada = await chamar('PUT', movs + '/' + id, { ...despesa, valor: 18.9 });
    assert.equal(alterada.status, 200);
    assert.equal((await chamar('GET', movs + '/' + id)).dados.valor, 18.9);
    assert.deepEqual((await chamar('GET', financeiro + 'resumo')).dados, { totalReceitas: 150, totalDespesas: 43.9, saldo: 106.1 });
    assert.deepEqual((await chamar('GET', financeiro + 'saldo')).dados, { saldo: 106.1 });
    const grupos = (await chamar('GET', financeiro + 'categorias')).dados;
    assert.deepEqual(grupos.map((x) => [x.categoria, x.total]), [['LAZER', 20], ['ALIMENTACAO', 18.9], ['TRANSPORTE', 5]]);
  });
  await t.test('analisa apenas dezembro e envia ao SDK somente dados consolidados', async () => {
    const resposta = await chamar('GET', '/api/ia/analisar?mes=12&ano=2026');
    assert.equal(resposta.status, 200);
    assert.equal(resposta.dados.resumo.saldo, 131.1);
    assert.equal(resposta.dados.analise, 'Análise de teste');
    const enviado = chamadas.at(-1);
    assert.deepEqual(enviado, { periodo: '2026-12', ...resposta.dados.resumo });
    assert.equal(enviado.quantidade, 2);
    assert.equal(enviado.maiorDespesa.valor, 18.9);
    assert.equal(enviado.despesasPorCategoria[0].percentualDasDespesas, 100);
    assert.doesNotMatch(JSON.stringify(enviado), /Pizza|Bolsa fictícia/);
  });
  await t.test('informa mês vazio sem acionar IA e rejeita mês inválido', async () => {
    const antes = chamadas.length;
    assert.deepEqual((await chamar('GET', '/api/ia/analisar?mes=10&ano=2026')).dados.recomendacoes, []);
    assert.equal((await chamar('GET', '/api/ia/analisar?mes=00&ano=2026')).status, 400);
    assert.equal(chamadas.length, antes);
  });
  await t.test('classifica sem gravar e expõe a rota de teste do SDK', async () => {
    const quantidade = (await chamar('GET', movs)).dados.length;
    assert.deepEqual((await chamar('POST', '/api/ia/classificar', { descricao: 'Paguei 12,50 na pizza' })).dados, classificacao);
    assert.equal((await chamar('GET', movs)).dados.length, quantidade);
    assert.deepEqual((await chamar('GET', '/api/ia/teste')).dados, { resposta: 'Texto de teste' });
  });
  await t.test('rejeita cadastro inválido, exclui e trata o documento inexistente', async () => {
    assert.equal((await chamar('POST', movs, { ...despesa, valor: -2 })).status, 400);
    const caminho = movs + '/' + id;
    assert.equal((await chamar('DELETE', caminho)).status, 204);
    assert.equal((await chamar('GET', caminho)).status, 404);
    assert.equal((await chamar('PUT', caminho, despesa)).status, 404);
    assert.equal((await chamar('DELETE', caminho)).status, 404);
  });
});
