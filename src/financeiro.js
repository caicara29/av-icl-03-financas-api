export const categorias = [
  'ALIMENTACAO', 'TRANSPORTE', 'MORADIA', 'SAUDE', 'EDUCACAO',
  'LAZER', 'SALARIO', 'INVESTIMENTOS', 'OUTROS',
];
export const tipos = ['RECEITA', 'DESPESA'];

export class ErroApi extends Error {
  constructor(status, mensagem) {
    super(mensagem);
    this.status = status;
  }
}

export function lerDescricao(valor) {
  if (typeof valor !== 'string' || !valor.trim() || valor.trim().length > 500) {
    throw new ErroApi(400, 'Informe uma descrição de 1 a 500 caracteres.');
  }
  return valor.trim();
}

export function lerCampos(entrada) {
  const descricao = lerDescricao(entrada?.descricao);
  const { tipo, valor, categoria } = entrada;
  if (!tipos.includes(tipo)) throw new ErroApi(400, 'Use RECEITA ou DESPESA no tipo.');
  if (!categorias.includes(categoria)) throw new ErroApi(400, 'Categoria inválida.');
  if (typeof valor !== 'number' || valor <= 0 || !/^\d{1,9}(\.\d{1,2})?$/.test(String(valor))) {
    throw new ErroApi(400, 'Informe um valor positivo até 999999999.99 com até duas casas decimais.');
  }
  return { descricao, tipo, categoria, valorCentavos: Math.round(valor * 100) };
}

export function lerMovimentacao(entrada) {
  const campos = lerCampos(entrada);
  const data = entrada.data;
  if (typeof data !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data) || data.startsWith('0000')) {
    throw new ErroApi(400, 'Informe a data no formato AAAA-MM-DD.');
  }
  const dia = new Date(data + 'T00:00:00Z');
  if (Number.isNaN(dia.getTime()) || dia.toISOString().slice(0, 10) !== data) {
    throw new ErroApi(400, 'Data inexistente.');
  }
  return { ...campos, data };
}

export function lerPeriodo({ mes, ano }) {
  if (typeof mes !== 'string' || !/^(0?[1-9]|1[0-2])$/.test(mes) ||
      typeof ano !== 'string' || !/^(?!0000)\d{4}$/.test(ano)) {
    throw new ErroApi(400, 'Informe mes de 1 a 12 e ano com quatro dígitos.');
  }
  return ano + '-' + mes.padStart(2, '0');
}

export function emReais({ valorCentavos, ...resto }) {
  return { ...resto, valor: valorCentavos / 100 };
}

export function consolidar(movimentacoes) {
  let receitas = 0;
  let despesas = 0;
  const gastos = new Map();
  let maiorDespesa = null;
  for (const { tipo, valorCentavos, categoria } of movimentacoes) {
    if (tipo === 'RECEITA') {
      receitas += valorCentavos;
    } else {
      despesas += valorCentavos;
      const grupo = gastos.get(categoria) ?? { total: 0, quantidade: 0 };
      grupo.total += valorCentavos;
      grupo.quantidade++;
      gastos.set(categoria, grupo);
      if (!maiorDespesa || valorCentavos > maiorDespesa.valorCentavos) {
        maiorDespesa = { categoria, valorCentavos };
      }
    }
  }
  if (!Number.isSafeInteger(receitas) || !Number.isSafeInteger(despesas)) {
    throw new ErroApi(422, 'O total ultrapassa a precisão disponível em centavos.');
  }
  const despesasPorCategoria = [...gastos]
    .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]))
    .map(([categoria, { total, quantidade }]) => ({
      categoria, total: total / 100, quantidade,
      percentualDasDespesas: Math.round(total / despesas * 10000) / 100,
    }));
  return {
    quantidade: movimentacoes.length,
    totalReceitas: receitas / 100, totalDespesas: despesas / 100,
    saldo: (receitas - despesas) / 100,
    despesasPorCategoria,
    maiorDespesa: maiorDespesa && emReais(maiorDespesa),
  };
}
