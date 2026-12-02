import { Firestore } from '@google-cloud/firestore';
import { criarApp } from './app.js';
import { abrirMovimentacoes } from './firestore.js';
import { criarGemini } from './gemini.js';

if (!process.env.K_SERVICE) {
  try {
    process.loadEnvFile('.env');
  } catch (erro) {
    if (erro.code !== 'ENOENT') throw erro;
  }
}

const token = process.env.API_TOKEN;
const emNuvem = Boolean(process.env.K_SERVICE);
if (emNuvem && !token?.trim()) throw new Error('Configure o segredo API_TOKEN no Cloud Run.');

const db = new Firestore({ projectId: process.env.GOOGLE_CLOUD_PROJECT });
const app = criarApp({ repositorio: abrirMovimentacoes(db), gemini: criarGemini(), token });
const porta = Number(process.env.PORT || 8080);
const host = emNuvem ? '0.0.0.0' : '127.0.0.1';
const servidor = app.listen(porta, host, () => console.log('API de finanças em ' + host + ':' + porta));
process.on('SIGTERM', () => servidor.close(() => db.terminate()));
