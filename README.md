# API de finanças pessoais

Backend em Node.js da [atividade AV-ICL-03 de Google Cloud](https://github.com/esensato/icl-2026-02/blob/main/AV-ICL-03-GoogleCloud.md). A API registra movimentações de uma carteira, calcula os totais em reais e prepara análises mensais com o SDK oficial do Gemini.

**API publicada no Google Cloud Run** em São Paulo, com o banco Firestore em modo nativo. [Abrir a API](https://financas-api-80115617767.southamerica-east1.run.app/)

Para testar pelo Postman, abra a URL acima para conferir o status do serviço. Nas chamadas a `/api`, selecione **Authorization → Bearer Token** e use o token da demonstração, compartilhado em particular pelo responsável pelo projeto. Por exemplo, envie um `GET` para `https://financas-api-80115617767.southamerica-east1.run.app/api/financeiro/resumo`.

Em 2 de dezembro de 2026, o teste pela URL pública cadastrou uma receita fictícia de R$ 20,00 e uma despesa de R$ 8,75. Após atualizar a despesa para R$ 10,45, a API retornou o saldo esperado de R$ 9,55. A listagem, a consulta por ID, o resumo, os totais por categoria e a exclusão dos dois registros também passaram. Os 18 testes locais passaram com o emulador do Firestore e respostas simuladas do Gemini. Na implantação pública, as rotas que precisam chamar o Gemini retornam HTTP 503. A validação com o modelo real segue pendente.

## Executar localmente

Requisitos locais: Node.js 22 ou superior e Java 21 para o emulador. Na raiz do repositório, em PowerShell:

```powershell
npm ci
Copy-Item .env.example .env
npx --yes firebase-tools emulators:start --only firestore --project demo-financas
```

Deixe o emulador aberto. Em outro terminal, na mesma pasta, execute `npm start`. O serviço responde em `http://127.0.0.1:8080/`. O projeto local `demo-financas` usa a porta 8181 para o Firestore. O emulador inicia vazio e, por padrão, descarta os dados ao encerrar. Use dados fictícios nos exemplos.

## Experimentar a API

O exemplo cria uma despesa, consulta o resumo e exclui apenas o registro que acabou de criar. Os endpoints aceitam e devolvem JSON. O campo `valor` recebe um número em reais com até duas casas decimais. A aplicação guarda centavos inteiros para fazer os cálculos.

```powershell
$api = 'http://127.0.0.1:8080'
$despesa = @{
  descricao = 'Pizza da turma'
  tipo = 'DESPESA'
  valor = 18.90
  categoria = 'ALIMENTACAO'
  data = '2026-12-02'
} | ConvertTo-Json

$mov = Invoke-RestMethod "$api/api/movimentacoes" -Method Post -ContentType 'application/json' -Body $despesa
Invoke-RestMethod "$api/api/movimentacoes/$($mov.id)"
Invoke-RestMethod "$api/api/financeiro/resumo"
Invoke-RestMethod "$api/api/financeiro/categorias"
Invoke-RestMethod "$api/api/movimentacoes/$($mov.id)" -Method Delete
```

Com a carteira inicialmente vazia, a consulta de resumo retorna:

```json
{ "totalReceitas": 0, "totalDespesas": 18.9, "saldo": -18.9 }
```

| Método | Caminho | Resultado |
| --- | --- | --- |
| POST | `/api/movimentacoes` | Cria um registro e devolve o identificador (201) |
| GET | `/api/movimentacoes` | Lista os registros por data, do mais recente ao mais antigo |
| GET | `/api/movimentacoes/:id` | Consulta um registro |
| PUT | `/api/movimentacoes/:id` | Atualiza um registro com os cinco campos usados no cadastro |
| DELETE | `/api/movimentacoes/:id` | Exclui um registro (204) |
| GET | `/api/financeiro/saldo` | Receitas menos despesas de toda a carteira |
| GET | `/api/financeiro/resumo` | Totais de receitas e despesas e saldo |
| GET | `/api/financeiro/categorias` | Total, quantidade e percentual das despesas por categoria |
| POST | `/api/ia/classificar` | Extrai os campos de uma movimentação a partir de uma descrição |
| GET | `/api/ia/analisar?mes=12&ano=2026` | Consulta o mês, consolida os valores e solicita análise e recomendações |
| GET | `/api/ia/teste` | Testa a comunicação com o modelo |

Tipos aceitos: `RECEITA`, `DESPESA`. Categorias: `ALIMENTACAO`, `TRANSPORTE`, `MORADIA`, `SAUDE`, `EDUCACAO`, `LAZER`, `SALARIO`, `INVESTIMENTOS` e `OUTROS`. A data usa o formato `AAAA-MM-DD`.

## Como funciona a parte de IA

Para classificar, o corpo da requisição pode ser `{"descricao":"Paguei 120 reais em uma pizzaria"}`. O módulo [gemini.js](src/gemini.js) solicita JSON estruturado, valida a descrição, o tipo, a categoria e o valor e devolve a sugestão. O cadastro é uma operação separada. Uma descrição ambígua pode receber HTTP 422.

Na análise mensal, o Firestore filtra o intervalo de datas. O backend calcula os totais, o saldo, a maior despesa e a participação de cada categoria. O modelo recebe esses dados consolidados e o período. A resposta contém `periodo`, `resumo`, `analise` e `recomendacoes`. Em mês vazio, a API informa que não há lançamentos. Se o modelo estiver indisponível, a API devolve erro e preserva os registros existentes.

## Reproduzir os testes

Com o emulador aberto, execute em PowerShell:

```powershell
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8181'
npm test
```

Cada execução usa uma coleção de teste exclusiva e a limpa no final. A suíte HTTP percorre as onze rotas da atividade, testa o controle de acesso e confirma os valores armazenados no Firestore. Ela também verifica que lançamentos de novembro e janeiro ficam fora do resumo de dezembro. Sem a variável do emulador, `npm test` executa os testes unitários e sinaliza o teste de integração como ignorado.

## Implantação no Google Cloud Run

O repositório contém um Dockerfile para Node.js 22. A implantação requer um projeto Google Cloud com faturamento habilitado, Firestore em modo nativo com o banco `(default)`, Cloud Run, Cloud Build, Artifact Registry e Secret Manager. A conta de serviço de execução precisa da função `roles/datastore.user` no projeto e de `roles/secretmanager.secretAccessor` nos segredos que o serviço utiliza. O SDK do Firestore usa a identidade dessa conta no Cloud Run. [Publicação a partir do código-fonte](https://cloud.google.com/run/docs/deploying-source-code) · [Segredos do Cloud Run](https://cloud.google.com/run/docs/configuring/services/secrets)

A carteira é compartilhada por quem tiver o token da demonstração. Na nuvem, a raiz `/` expõe o status do serviço, e as rotas `/api` exigem o cabeçalho `Authorization: Bearer <token>`. Em um projeto de laboratório já provisionado, o responsável pela implantação pode publicar a parte financeira a partir da raiz do repositório com o comando abaixo, substituindo o ID, a região e a conta de serviço. O exemplo pressupõe que o segredo `financas-api-token` já tenha uma versão 1 com um token aleatório.

```sh
gcloud run deploy financas-api --source . \
  --project=ID_DO_PROJETO --region=REGIAO \
  --service-account=CONTA_DE_SERVICO \
  --set-env-vars=GOOGLE_CLOUD_PROJECT=ID_DO_PROJETO \
  --set-secrets=API_TOKEN=financas-api-token:1 \
  --min-instances=0 --max-instances=1 --allow-unauthenticated
```

Na validação da implantação, use a URL HTTPS devolvida pelo Cloud Run e o token de acesso para repetir o exemplo de cadastro e consulta. A parte financeira funciona independentemente do Gemini.

A integração prevista no enunciado lê o identificador do modelo em `GEMINI_MODEL` e a chave em `GEMINI_API_KEY`, fornecida pelo Secret Manager em um ambiente elegível. Os termos da Google exigem idade mínima de 18 anos para uso da API Gemini e restringem aplicativos destinados ou provavelmente acessados por menores de 18. A avaliação local da integração neste projeto é reproduzível com a suíte simulada, sem chave ou chamada ao serviço. [Termos da API Gemini](https://ai.google.dev/gemini-api/terms)
