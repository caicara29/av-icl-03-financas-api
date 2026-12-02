import test from 'node:test';
import assert from 'node:assert/strict';
import { criarGemini } from '../src/gemini.js';

function comResposta(texto, observar = () => {}) {
  const cliente = { models: { generateContent: async (pedido) => {
    observar(pedido);
    return { text: texto };
  } } };
  return criarGemini({ cliente, modelo: 'modelo-de-teste' });
}

test('classificação valida o JSON retornado pelo SDK e preserva centavos', async () => {
  const mov = { descricao: 'Almoço', valor: 12.55, categoria: 'ALIMENTACAO', tipo: 'DESPESA' };
  const ia = comResposta(JSON.stringify({ movimentacao: mov }), (pedido) => {
    assert.equal(pedido.model, 'modelo-de-teste');
    assert.equal(pedido.config.responseMimeType, 'application/json');
    assert.equal(JSON.parse(pedido.contents).descricao, 'paguei 12,55 no almoço');
  });
  assert.deepEqual(await ia.classificar('paguei 12,55 no almoço'), mov);
});

test('descrição ambígua recebe 422', async () => {
  await assert.rejects(comResposta('{"movimentacao":null}').classificar('comprei pão'), { status: 422 });
});

test('descarta JSON inválido e campos financeiros incorretos do modelo', async () => {
  const base = { descricao: 'Lanche', valor: 10, tipo: 'DESPESA', categoria: 'ALIMENTACAO' };
  const campos = [{ tipo: 'X' }, { valor: -1 }, { categoria: 'X' }, { valor: 1.001 }];
  for (const texto of ['texto livre', '{}', ...campos.map((item) => JSON.stringify({ movimentacao: { ...base, ...item } }))]) {
    await assert.rejects(comResposta(texto).classificar('lanche'), { status: 502 });
  }
});

test('a análise exige texto e recomendações', async () => {
  await assert.rejects(comResposta('{"analise":"ok","recomendacoes":[1]}').analisar('2026-12', {}), { status: 502 });
});

test('o teste de conexão devolve o texto recebido do SDK', async () => {
  assert.deepEqual(await comResposta('Resposta de teste').testar(), { resposta: 'Resposta de teste' });
});

test('chave ausente e cota excedida retornam indisponibilidade', async () => {
  await assert.rejects(criarGemini({ cliente: null, modelo: 'teste' }).testar(), { status: 503 });
  const cliente = { models: { generateContent() { throw Object.assign(new Error(), { status: 429 }); } } };
  await assert.rejects(criarGemini({ cliente, modelo: 'teste' }).testar(), { status: 503 });
});
