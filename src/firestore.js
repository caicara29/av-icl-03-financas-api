import { Firestore } from '@google-cloud/firestore';
import { ErroApi } from './financeiro.js';

function registro(documento) {
  return { ...documento.data(), id: documento.id };
}

export function abrirMovimentacoes(db = new Firestore(), nomeColecao = 'movimentacoes') {
  const colecao = db.collection(nomeColecao);
  const ausente = () => new ErroApi(404, 'Movimentação não encontrada.');
  return {
    async cadastrar(dados) {
      const doc = await colecao.add(dados);
      return { ...dados, id: doc.id };
    },
    async buscar(id) {
      const doc = await colecao.doc(id).get();
      if (!doc.exists) throw ausente();
      return registro(doc);
    },
    async listar(periodo) {
      let consulta = colecao.orderBy('data', 'desc');
      if (periodo) {
        consulta = consulta.where('data', '>=', periodo + '-01').where('data', '<=', periodo + '-31');
      }
      const resultado = await consulta.get();
      return resultado.docs.map(registro);
    },
    async atualizar(id, dados) {
      try {
        await colecao.doc(id).update(dados);
      } catch (erro) {
        if (erro.code === 5) throw ausente();
        throw erro;
      }
      return { ...dados, id };
    },
    async excluir(id) {
      const ref = colecao.doc(id);
      await db.runTransaction(async (transacao) => {
        const doc = await transacao.get(ref);
        if (!doc.exists) throw ausente();
        transacao.delete(ref);
      });
    },
  };
}
