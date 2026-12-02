import test from 'node:test';
import assert from 'node:assert/strict';
import { lerMovimentacao, consolidar, lerPeriodo } from '../src/financeiro.js';

const base = { descricao: '  Pão  ', valor: 2.55, tipo: 'DESPESA', categoria: 'ALIMENTACAO', data: '2024-02-29' };
test('o cadastro normaliza a descrição e guarda centavos', () => {
  assert.deepEqual(lerMovimentacao(base), { descricao: 'Pão', valorCentavos: 255, tipo: 'DESPESA', categoria: 'ALIMENTACAO', data: '2024-02-29' });
});
test('rejeita valor fracionário em centavos, tipo ou categoria desconhecidos e datas inexistentes', () => {
  for (const ajuste of [{ data: '2026-02-29' }, { data: '2026-13-01' }, { valor: 2.555 }, { valor: '2.55' }, { valor: 0 }, { categoria: 'X' }, { tipo: 'X' }, { descricao: '  ' }]) {
    assert.throws(() => lerMovimentacao({ ...base, ...ajuste }), { status: 400 });
  }
});
test('agrupa categorias, identifica a maior despesa e calcula saldo negativo em centavos', () => {
  const valores = [0.1, 0.2, 0.5].map((valor) => lerMovimentacao({ ...base, valor }));
  valores[2].categoria = 'LAZER';
  const resumo = consolidar(valores);
  assert.equal(resumo.saldo, -0.8);
  assert.deepEqual(resumo.maiorDespesa, { categoria: 'LAZER', valor: 0.5 });
  assert.deepEqual(resumo.despesasPorCategoria.map((g) => g.total), [0.5, 0.3]);
  assert.equal(resumo.despesasPorCategoria[0].percentualDasDespesas, 62.5);
});
test('período exige mês e ano válidos', () => {
  assert.equal(lerPeriodo({ mes: '2', ano: '2026' }), '2026-02');
  for (const consulta of [{}, { mes: '0', ano: '2026' }, { mes: '13', ano: '2026' }, { mes: '12', ano: '26' }, { mes: ['1','2'], ano: '2026' }]) {
    assert.throws(() => lerPeriodo(consulta), { status: 400 });
  }
});
