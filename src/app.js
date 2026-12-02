import { createHash, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { consolidar, emReais, ErroApi, lerDescricao, lerMovimentacao, lerPeriodo } from './financeiro.js';

const digest = (valor) => createHash('sha256').update(valor).digest();

export function criarApp({ repositorio, gemini, token }) {
  const app = express();
  app.disable('x-powered-by');
  app.get('/', (_req, res) => res.json({ servico: 'API de finanças pessoais', status: 'online' }));

  if (token) {
    const esperado = digest('Bearer ' + token);
    app.use('/api', (req, res, next) => {
      if (timingSafeEqual(digest(req.get('Authorization') ?? ''), esperado)) return next();
      res.set('WWW-Authenticate', 'Bearer').status(401).json({ erro: 'Token de acesso obrigatório ou inválido.' });
    });
  }
  app.use('/api', express.json({ limit: '16kb' }));
  app.param('id', (_req, _res, next, id) => {
    if (!/^[A-Za-z0-9]{20}$/.test(id)) return next(new ErroApi(404, 'Movimentação não encontrada.'));
    next();
  });

  const base = '/api/movimentacoes';
  app.post(base, async (req, res) => {
    const registro = await repositorio.cadastrar(lerMovimentacao(req.body));
    res.location(base + '/' + registro.id).status(201).json(emReais(registro));
  });
  app.get(base, async (_req, res) => res.json((await repositorio.listar()).map(emReais)));
  app.get(base + '/:id', async (req, res) => res.json(emReais(await repositorio.buscar(req.params.id))));
  app.put(base + '/:id', async (req, res) => {
    const registro = await repositorio.atualizar(req.params.id, lerMovimentacao(req.body));
    res.json(emReais(registro));
  });
  app.delete(base + '/:id', async (req, res) => {
    await repositorio.excluir(req.params.id);
    res.sendStatus(204);
  });

  const totais = async () => consolidar(await repositorio.listar());
  app.get('/api/financeiro/saldo', async (_req, res) => {
    res.json({ saldo: (await totais()).saldo });
  });
  app.get('/api/financeiro/resumo', async (_req, res) => {
    const { totalReceitas, totalDespesas, saldo } = await totais();
    res.json({ totalReceitas, totalDespesas, saldo });
  });
  app.get('/api/financeiro/categorias', async (_req, res) => res.json((await totais()).despesasPorCategoria));

  app.get('/api/ia/teste', async (_req, res) => res.json(await gemini.testar()));
  app.post('/api/ia/classificar', async (req, res) => {
    res.json(await gemini.classificar(lerDescricao(req.body?.descricao)));
  });
  app.get('/api/ia/analisar', async (req, res) => {
    const periodo = lerPeriodo(req.query);
    const resumo = consolidar(await repositorio.listar(periodo));
    if (!resumo.quantidade) {
      return res.json({ periodo, resumo, analise: 'Nenhuma movimentação cadastrada neste período.', recomendacoes: [] });
    }
    res.json({ periodo, resumo, ...await gemini.analisar(periodo, resumo) });
  });

  app.use((_req, res) => res.status(404).json({ erro: 'Rota não encontrada.' }));
  app.use((erro, _req, res, _next) => {
    if (erro instanceof ErroApi) return res.status(erro.status).json({ erro: erro.message });
    if (erro.type === 'entity.too.large') return res.status(413).json({ erro: 'Corpo da requisição muito grande.' });
    if (erro.type === 'entity.parse.failed') return res.status(400).json({ erro: 'JSON inválido.' });
    if (erro.status === 415) return res.status(415).json({ erro: 'Codificação não suportada.' });
    console.error('Falha ao processar a requisição', { codigo: erro.code, nome: erro.name });
    res.status(500).json({ erro: 'Falha ao processar a requisição.' });
  });
  return app;
}
