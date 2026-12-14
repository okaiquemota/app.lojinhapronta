# Lojinha Pronta

Plataforma de lojas de material digital, no modelo da Nuvemshop: a pessoa cria
a conta, monta a loja no painel e começa a vender. O site da loja nasce sozinho
em `nomedaloja.lojinhapronta.com.br`, a compradora paga por Pix, cartão ou
boleto pelo Mercado Pago, e o arquivo é liberado no instante do pagamento.

Substitui o modelo anterior (uma instalação WordPress por cliente, montada à
mão), que continua guardado em [`legado/wordpress/`](legado/wordpress/README.md).
As páginas legais e o visual da vitrine vieram de lá.

## Como funciona

```
                     ┌──────────── Cloudflare Worker "lojinha-pronta" ────────────┐
app.lojinhapronta… ──┤  painel da lojista · cadastro · plano · avisos do MP        │
kiwi.lojinhapronta… ─┤  vitrine da loja "kiwi"                                     │──► D1 (banco)
dominiodela.com.br ──┤  vitrine com domínio próprio (plano Profissional)           │──► R2 (fotos e PDFs)
                     └─────────────────────────────────────────────────────────────┘
```

Um Worker só serve tudo. Quem é a loja sai do endereço (`src/lib/dominio.ts`).
Enquanto o domínio não estiver no Cloudflare, as lojas abrem pelo caminho:
`…/loja/kiwi`.

**Dinheiro.** São dois caminhos que não se misturam:

- **Venda das lojas → Mercado Pago da lojista.** Cada uma conecta a própria
  conta, e a venda (Pix, cartão, boleto) cai direto nela.
- **Mensalidade da plataforma → Stripe da Lojinha Pronta.** Assinatura no
  cartão, com nova tentativa automática quando o cartão é recusado e um portal
  onde a lojista troca o cartão e baixa as faturas.

**Entrega.** O arquivo só é liberado depois de o Worker *consultar* o pagamento
na API do Mercado Pago com o token da loja. O aviso (webhook) e a volta do
checkout só dizem "vá olhar". Pagamento a menos, aviso forjado e aviso repetido
não liberam nada nem mandam e-mail duas vezes. Reembolso corta o download.
Se o aviso se perder, a própria página do pedido pergunta ao Mercado Pago
enquanto espera, e o cron de hora em hora confere os pendentes. Quem gerou o
Pix ou o boleto e não pagou recebe um lembrete por e-mail (um só, entre 1 e
24 horas depois).

**Plano.** A loja nasce com 7 dias de teste grátis (sem cartão). Assinando
durante o teste, a 1ª cobrança só acontece quando ele acaba. Cartão recusado:
o painel avisa e a loja segue no ar enquanto o Stripe tenta de novo — até 14
dias. Cancelou: fica no ar até o fim do mês pago. Venceu: a vitrine mostra
"voltamos logo", mas quem já comprou continua baixando.

## Para vender mais

Inspirados no que a Nuvemshop oferece, pensados para produto digital:

- **Descontos** (`src/lib/descontos.ts`, painel → Descontos): cupom (% ou R$,
  compra mínima, limite de usos, validade, link `?cupom=CODIGO`), promoção
  automática ("leve 3, pague 2" ou % a partir de N produtos) e desconto no Pix.
  Cupom e promoção não se somam (vale o maior); o Pix vem por cima. Com Pix, o
  checkout do Mercado Pago abre só com Pix.
- **Lembrete de pagamento** e **pedido de avaliação** (`src/lib/lembretes.ts`):
  e-mails automáticos do cron, um por pedido, desligáveis em Dados da loja.
- **Kit**: um produto com vários arquivos (`produto_arquivos`).
- **Oferta no carrinho** (order bump, `src/lib/oferta.ts`, painel → produto →
  Oferta no carrinho): cada produto sugere outro, com preço especial opcional.
  A compradora marca a caixinha no carrinho e o item entra no mesmo pedido, no
  mesmo pagamento e na mesma entrega (`pedido_itens.oferta = 1`, nos Relatórios).
- **Avaliações** só de quem comprou, pela página do pedido, com estrelas no Google.
- **Clientes**, **Relatórios**, planilhas CSV de clientes e vendas, **venda
  manual** (pedido pago fora da loja) e **duplicar produto** no painel.
- **Meta Pixel** ao lado do Google Analytics, com os eventos de produto,
  carrinho e compra.

## Personalização da vitrine

Pesquisada na Nuvemshop, na Shopify e na Loja Integrada:

- **Aparência** (`src/lib/tema.ts`): logo, ícone da aba (favicon e atalho do
  celular, separado da logo), cores, fundo da página, 14 fontes do Google
  (títulos e texto), cabeçalho e rodapé claros, escuros ou na cor da loja,
  cantos, títulos em maiúsculas e quais seções a página inicial mostra. Fica
  num JSON em `lojas.tema`, com valores padrão para tudo.
- **Banners** (tabela `banners`): quantos quiser, em cinco lugares. Carrossel
  no topo da home (passa sozinho), meio e fim da home (lado a lado), topo da
  lista de produtos e dentro das páginas. Cada um com imagem de celular, link e
  descrição.
- **Páginas** (tabela `paginas`, em `/pagina/<endereço>`): Dúvidas, Como
  imprimir etc., com modelos prontos, no menu e/ou no rodapé e no sitemap. A
  linha `[banners]` no texto põe os banners da página ali.

Para preencher tudo isso de uma vez (a loja da casa, ou a de uma cliente),
`ferramentas/aparencia-loja.mjs` lê `ferramentas/lojas/<loja>/aparencia.json`
e as imagens da pasta. Em produção: Actions → **Aparência da loja**.

## Pastas

| caminho | o quê |
|---|---|
| `src/index.tsx` | entrada: decide painel × vitrine pelo endereço; cron (de hora em hora; tarefas diárias às 6h UTC) |
| `src/plataforma/` | apresentação com planos, cadastro, entrar, painel, `/admin` |
| `src/loja/` | vitrine: início, categorias, produto, carrinho, pedido, páginas legais |
| `src/lib/limites.ts` | tamanho máximo do arquivo à venda, por plano |
| `src/lib/pedidos.ts` | pedido → Mercado Pago → confirmação → liberação |
| `src/lib/assinaturas.ts` | mensalidade da plataforma (regras) |
| `src/lib/stripe.ts` | cliente da API do Stripe e conferência dos avisos |
| `src/lib/conta-mp.ts` | conta MP de cada lojista (token cifrado, renovação) |
| `src/webhooks.ts` | avisos do Mercado Pago |
| `migrations/` | esquema do banco (D1) e os planos iniciais |
| `public/_lp/` | CSS, JS e imagens do painel, da vitrine e da apresentação (entram no Worker: `src/estaticos.ts`) |
| `public/_lp/tokens.css` | escala de tipo, espaço, raio, sombra e cor: a base das três folhas de estilo |
| `testes/` | testes das regras (dinheiro, endereço, assinatura, senha, tamanho de arquivo): `npm test` |
| `ferramentas/mp-falso.py` | Mercado Pago de mentira, para testar venda sem dinheiro |
| `ferramentas/stripe-falso.py` | Stripe de mentira, para testar a mensalidade sem cartão |

## Rodar no computador

```bash
npm install
```

```bash
cp .dev.vars.exemplo .dev.vars
```

```bash
npm run banco:local
```

```bash
npm run dev
```

Abra <http://localhost:8787>, crie uma loja e veja a vitrine em
`http://localhost:8787/loja/<endereço>/`. Para isso o `.dev.vars` precisa de
`SUBDOMINIOS_ATIVOS=nao` (já está no exemplo): com `sim`, esse caminho manda
para o subdomínio de produção.

```bash
npm run checar
```

```bash
npm test
```

## Visual

Painel, vitrine e apresentação usam o mesmo sistema. `public/_lp/tokens.css`
tem a escala inteira (tipo, espaço em múltiplos de 4px, raio, sombra, cor) e
vai na frente de cada folha de estilo. Regras da casa:

- nenhum valor solto nas folhas de estilo: tamanho, espaço, raio e cor saem
  dos tokens (todos os textos passam no contraste AA)
- pontos de quebra só em 640, 960 e 1280px
- coral (`--acento`) só na ação principal da tela; petróleo é a marca
- fundo da página em creme (`--fundo`), nunca branco puro; branco só em cartão e campo
- as quatro cores da casa (petróleo, coral, `--sol`, `--agua`) se revezam em ícones,
  passos e números; cor forte só em detalhe, em área grande só a versão clara
- painel e apresentação usam as fontes da casa, servidas pelo Worker
  (`public/_lp/fontes/`): Bricolage Grotesque nos títulos (`--fonte-titulo`) e
  Instrument Sans no texto (`--fonte-casa`). A vitrine continua com `--fonte` e
  as fontes que a lojista escolhe
- nada de rótulo em caixa alta acima de título; número em sequência só onde a
  coisa é mesmo uma sequência (os passos)
- a apresentação tem movimento: a capa monta ao abrir, os blocos entram ao
  rolar (`site.js` marca `.surge`/`.visto`, sem JS fica tudo visível) e o
  painel troca de tela com view transition. Todo movimento fica dentro de
  `prefers-reduced-motion: no-preference`
- a barra de rolagem do menu lateral fica escondida; em tela baixa o menu
  aperta para caber
- sombra só no que flutua (diálogo, barra de salvar, menu aberto)
- na vitrine, toda cor vem de `--marca` e `--destaque`, que a lojista escolhe
- a vitrine segue o desenho da Loja do Kiwi de antes: fundo cinza quente, cada
  parte num bloco branco, fileiras de produtos que rolam para o lado, categorias
  em bolinha e cartão com preço em cima e "Download na hora"

A versão dos arquivos de `/_lp/` é calculada pelo conteúdo: não há número
para trocar à mão a cada mudança.

## Tamanho dos arquivos à venda

Cada plano tem um tamanho máximo por arquivo (`planos.limite_arquivo_mb`):
Essencial 50 MB, Profissional 95 MB. Durante o teste grátis vale o maior.
O painel avisa assim que a lojista escolhe o arquivo, e o servidor confere de
novo antes e depois de gravar. O teto é 95 MB porque a Cloudflare recusa
qualquer envio acima de 100 MB. Mudar o limite de um plano é um `UPDATE` no
banco, sem deploy.

## Publicação automática

Todo merge na `main` publica sozinho pelo GitHub Actions
(`.github/workflows/publicar.yml`): roda `checar` e os testes, aplica as
migrações do banco (`npm run banco:remoto`) e faz o `npm run deploy`. Em PR, só
roda os testes. Para publicar sem merge, abra **Actions → Publicar → Run
workflow** na `main`.

Precisa de dois secrets no GitHub (**Settings → Secrets and variables →
Actions → New repository secret**):

- `CLOUDFLARE_ACCOUNT_ID`: o ID da conta, que aparece no painel da Cloudflare
  em **Workers e Pages**, na coluna da direita (*Account ID*).
- `CLOUDFLARE_API_TOKEN`: crie em **Meu perfil → Tokens de API → Criar token**,
  modelo **Editar Cloudflare Workers**. Acrescente a permissão
  **Conta → D1 → Editar**, limite *Recursos da conta* à sua conta e *Recursos
  da zona* a `lojinhapronta.com.br`.

Os segredos do Worker (`SEGREDO_APP`, `TURNSTILE_SECRET` etc.) continuam no
Cloudflare, não no GitHub. O deploy avisa se `SEGREDO_APP` ou
`TURNSTILE_SECRET` estiverem faltando.

### Rotinas automáticas

Rodam no GitHub Actions, de graça, com os mesmos secrets da Cloudflare:

| Workflow | Quando | O que faz |
| --- | --- | --- |
| Backup do banco | todo dia, 03:30 | `wrangler d1 export` do banco inteiro, guardado 30 dias como artefato |
| Verificação diária | todo dia, 08:00 | confere se o site, o painel, uma loja por subdomínio e uma por domínio próprio abrem, o tamanho do banco contra o limite do plano e o vencimento do domínio no Registro.br |

Se algo precisar de atenção ou uma rotina falhar, a execução fica vermelha e
chega um e-mail. Para o e-mail vir pelo Resend (além do aviso padrão do
GitHub), crie mais dois secrets no GitHub:

- `RESEND_API_KEY`: a mesma chave do Resend que o Worker usa.
- `ALERTA_EMAIL`: para onde vão os alertas (pode ser mais de um, separados por vírgula).

O limite do banco considerado é 500 MB (plano grátis). No Workers Paid o
limite é 10 GB: crie a variável `LIMITE_BANCO_MB` = `10240` em **Settings →
Secrets and variables → Actions → Variables**.

Para restaurar um backup: baixe o artefato, descompacte e rode
`npx wrangler d1 execute lojinha-pronta --remote --file banco.sql` num banco
vazio (crie um novo com `wrangler d1 create` e troque o `database_id` no
`wrangler.jsonc`). Para voltar o banco atual alguns dias no tempo, o D1 também
tem o Time Travel: `npx wrangler d1 time-travel restore lojinha-pronta --timestamp=<data>`.

Atualizações: o Dependabot (`.github/dependabot.yml`) abre PR só para
correções de segurança das dependências e, uma vez por mês, para as versões
das ações do GitHub.

## Colocar no ar

**Migração nova:** a versão de 27/11/2026 traz `migrations/0002_indice_avisos.sql`
(um índice). Rode `npm run banco:remoto` antes do `npm run deploy`; sem ela o
site funciona, só a conta de avisos do Mercado Pago fica mais lenta.

**Já feito (25/11/2026):** banco D1 e bucket R2 criados, esquema aplicado,
`SEGREDO_APP` e `STRIPE_SECRET_KEY` cadastrados, domínio no Cloudflare e o
Worker publicado em <https://app.lojinhapronta.com.br>, com as lojas em
`<nome>.lojinhapronta.com.br`. Os passos abaixo ficam como
referência para refazer do zero.

### 1. Banco, arquivos e segredos (uma vez)

```bash
npx wrangler d1 create lojinha-pronta
```

Cole o `database_id` que aparecer no `wrangler.jsonc`.

```bash
npx wrangler r2 bucket create lojinha-pronta-arquivos
```

```bash
npm run banco:remoto
```

```bash
openssl rand -base64 48 | npx wrangler secret put SEGREDO_APP
```

```bash
npx wrangler secret put ADMIN_EMAILS
```

O `SEGREDO_APP` cifra os tokens do Mercado Pago das lojistas. **Não troque
depois:** trocar obriga todas a reconectar o Mercado Pago.

```bash
npm run deploy
```

A plataforma fica em `https://lojinha-pronta.okaiquemota.workers.dev`.

### 2. Stripe (mensalidade)

1. Crie a conta em [stripe.com](https://dashboard.stripe.com/register) e
   ative-a com os dados da empresa e a conta bancária que recebe as
   mensalidades.
2. **Desenvolvedores → Chaves de API** → copie a chave secreta (`sk_live_…`):
   ```bash
   npx wrangler secret put STRIPE_SECRET_KEY
   ```
3. **Desenvolvedores → Webhooks → Adicionar destino**, URL
   `<APP_URL>/webhooks/stripe`, com estes eventos:
   `checkout.session.completed`, `customer.subscription.created`,
   `customer.subscription.updated`, `customer.subscription.deleted`,
   `invoice.paid`, `invoice.payment_failed`. Copie o segredo de assinatura
   (`whsec_…`):
   ```bash
   npx wrangler secret put STRIPE_WEBHOOK_SECRET
   ```
4. **Configurações → Faturamento → Portal do cliente**: ative e salve, com
   *atualizar forma de pagamento* e *histórico de faturas* ligados. **Deixe
   desligado "trocar de plano"**: a troca é feita no painel da Lojinha Pronta,
   que sabe o limite de produtos de cada plano.
5. **Configurações → Faturamento → Assinaturas e e-mails → Gerenciar pagamentos
   com falha**: ligue as novas tentativas inteligentes e escolha **cancelar a
   assinatura** quando todas falharem. (Independente disso, a plataforma tira a
   loja do ar com 14 dias de atraso.)

Não precisa criar produto nem preço no Stripe: o preço de cada plano é criado
sozinho na primeira assinatura. Cupons de desconto criados no Stripe já
aparecem no checkout.

Para testar antes de valer, use a chave `sk_test_…` e o cartão
`4242 4242 4242 4242`; depois troque pela `sk_live_…`.

### 3. Mercado Pago (vendas das lojistas)

A plataforma não precisa de conta própria no Mercado Pago: cada lojista
conecta a dela, e o aviso de pagamento vai em cada cobrança.

O botão **"Conectar Mercado Pago"** (OAuth) é opcional, mas é bem mais fácil
para a lojista do que copiar a chave de acesso. Para ligar:

1. Em [Suas integrações](https://www.mercadopago.com.br/developers/panel/app),
   crie uma aplicação **Pagamentos online → Checkout Pro**.
2. Cadastre a URL de redirecionamento `<APP_URL>/painel/pagamentos/retorno`.
3. ```bash
   npx wrangler secret put MP_CLIENT_ID
   ```
   ```bash
   npx wrangler secret put MP_CLIENT_SECRET
   ```

Sem isso, a lojista conecta colando o Access Token dela, com o passo a passo
na própria tela.

### 4. E-mail (Resend)

Sem e-mail a loja vende e entrega do mesmo jeito: a página do pedido mostra os
arquivos, e a lojista copia o link no painel. Com e-mail, a compradora recebe o
link, a lojista recebe "você vendeu" e "esqueci a senha" funciona.

1. Crie conta no [Resend](https://resend.com), adicione o domínio
   `lojinhapronta.com.br` e crie no DNS os registros que ele pedir.
2. ```bash
   npx wrangler secret put RESEND_API_KEY
   ```

### 5. Subdomínio de cada loja

O `*.lojinhapronta.com.br` precisa do DNS no Cloudflare, e hoje o domínio usa
o DNS do Registro.br.

1. No painel do Cloudflare: **Adicionar um domínio** → `lojinhapronta.com.br`
   → plano **Free**. Ele importa os registros que já existem.
2. Na lista de DNS, confira que `lojinhapronta.com.br` (A `216.198.79.1`) e
   `www` (CNAME) estão com a **nuvem cinza** (somente DNS): é a landing, que
   continua na Vercel.
3. Adicione um registro: tipo **AAAA**, nome **`*`**, IPv6 **`100::`**, com a
   **nuvem laranja**. É por ele que os subdomínios chegam ao Worker.
4. No Registro.br: **Alterar servidores DNS** para os dois que o Cloudflare
   mostrar. A troca leva de minutos a algumas horas.
5. Com o domínio **Ativo** no Cloudflare: no `wrangler.jsonc`, descomente
   `routes`, troque `APP_URL` para `https://app.lojinhapronta.com.br` e
   `SUBDOMINIOS_ATIVOS` para `"sim"`, e rode `npm run deploy`. Os endereços
   antigos `/loja/<nome>` passam a redirecionar para o subdomínio.
6. Atualize para o novo `APP_URL` a URL do webhook no Stripe e a de
   redirecionamento no Mercado Pago.

### 6. Domínio próprio das lojas

A lojista do plano Profissional conecta `www.lojadela.com.br` em **Dados da
loja → Usar domínio próprio**. Ela cria um CNAME apontando para
`lojas.lojinhapronta.com.br`; a Cloudflare confere, emite o certificado e manda
o tráfego para o Worker pela rota `*/*`. Grátis até 100 domínios, depois
US$ 0,10 por domínio por mês. Configuração, uma vez só:

1. DNS de `lojinhapronta.com.br`: registro **AAAA**, nome **`lojas`**, IPv6
   **`100::`**, **nuvem laranja**.
2. **SSL/TLS → Custom Hostnames**: ative o Cloudflare for SaaS (pede cartão
   cadastrado, mesmo no grátis) e em **Fallback Origin** coloque
   `lojas.lojinhapronta.com.br`.
3. **Meu perfil → API Tokens → Create Token → Custom token**: permissão
   *Zone → SSL and Certificates → Edit*, recurso *Zone →
   lojinhapronta.com.br*.
4. No Worker (**Settings → Variables and Secrets**), dois segredos:
   `CF_API_TOKEN` (o token acima) e `CF_ZONE_ID` (o *Zone ID* que aparece na
   página inicial do domínio, coluna da direita).

**Sem www** (`lojadela.com.br`): a lojista marca "Usar sem o www" no painel.
A raiz não aceita CNAME no Registro.br nem na maioria dos provedores, então
isso só funciona com o DNS do domínio na Cloudflare (que "achata" o CNAME da
raiz) ou num provedor com ALIAS/ANAME. O painel mostra o registro com nome
`@` e, depois de no ar, como mandar o `www` para a raiz pela regra pronta da
Cloudflare. Sem marcar, a raiz digitada vira `www.` como antes.

Sem os dois segredos, a tela do painel mostra "em breve". Um cron diário
confere os domínios pendentes e desliga o de quem saiu do plano Profissional
(coluna `planos.dominio_proprio`) ou ficou com a assinatura vencida. No teste
grátis não há domínio próprio.

### Plano do Cloudflare

O plano grátis de Workers limita cada requisição a 10 ms de processamento, e
conferir senha (PBKDF2) gasta mais que isso. Login e cadastro podem falhar de
vez em quando no plano grátis. O **Workers Paid** (US$ 5/mês) tira esse limite
e é o recomendado para vender.

## Preços dos planos

Os planos estão no banco, não no código. Trocar preço não exige deploy:

```bash
npx wrangler d1 execute DB --remote --command "UPDATE planos SET preco_centavos = 3990 WHERE id = 'essencial'"
```

Assinaturas já ativas continuam com o valor antigo até a lojista mudar de plano.

## Testar pagamento sem dinheiro

Dois simuladores, um para cada lado do dinheiro:

```bash
python3 ferramentas/mp-falso.py
```

```bash
python3 ferramentas/stripe-falso.py
```

Com `MP_API_TESTE`, `STRIPE_API_TESTE` e os segredos de teste no `.dev.vars`
(veja `.dev.vars.exemplo`), o Worker conversa com eles.

Venda de uma loja — a compradora paga e o Mercado Pago avisa:

```bash
curl -X POST http://127.0.0.1:9999/_pagar -d '{"id": 1}'
```

```bash
curl -X POST "http://localhost:8787/webhooks/mercadopago?loja=<id-da-loja>" -d '{"type":"payment","data":{"id":"1"}}'
```

Mensalidade — a lojista conclui o checkout do Stripe (o `cs_…` está no
endereço para onde o painel mandou):

```bash
curl -X POST http://127.0.0.1:9998/_completar -H 'Content-Type: application/json' -d '{"id": "cs_test_..."}'
```

## Loja da casa (sem mensalidade)

A Loja do Kiwi e outras lojas da própria Lojinha Pronta ficam no ar sem pagar.
Elas contam como assinante em dia do plano em `plano_id` (domínio próprio,
limites), não aparecem na receita do `/admin` e o painel mostra "Loja da casa"
no lugar dos botões de assinar. Não tem tela, é um `UPDATE`:

```bash
npx wrangler d1 execute DB --remote --command "UPDATE lojas SET isenta = 1, plano_id = 'profissional' WHERE slug = 'kiwi'"
```

## Importar a Loja do Kiwi (ou outra loja feita pela fábrica)

`ferramentas/importar-loja.mjs` lê o `fabrica/catalogo.json` do repo
`app.lojadokiwi` e cadastra os produtos próprios numa loja que já existe aqui:
categorias, capa e galeria (R2 público) e o PDF (R2 privado), com limite de 30
downloads. Rodar de novo atualiza em vez de duplicar (o produto é achado pelo
endereço, que é o id da fábrica), então é assim também que um produto novo da
semana entra na loja.

```bash
node ferramentas/importar-loja.mjs --loja kiwi --origem ../app.lojadokiwi --simular --remote
```

```bash
node ferramentas/importar-loja.mjs --loja kiwi --origem ../app.lojadokiwi --remote
```

Sem nada no computador: **Actions → Importar loja → Run workflow**
(`.github/workflows/importar-loja.yml`) roda o mesmo script com os secrets da
Cloudflare da publicação. Comece com *simular* ligado e veja o log.

Ele também roda sozinho todo dia às 7h23 com `--so-novos`: só cadastra os
produtos do catálogo que ainda não estão na loja, sem mexer nos que já estão
(preço ou texto trocado no painel continua valendo). É assim que o produto da
semana da fábrica entra na Loja do Kiwi depois do merge do PR dele.

Crie a loja pelo cadastro antes. O PDF vem de `fabrica/saida/`; se não estiver
lá, com `--remote` ele é baixado do cofre antigo (`lojadokiwi-produtos`).
`--so <id>` importa um produto só, e `--local` grava no banco do `npm run dev`.
Produtos parceiros (link da Kiwify, sem arquivo) ficam de fora.

Rodando com o catálogo inteiro (sem `--so`), o script também grava os
endereços do site antigo na tabela `redirecionamentos`: `/produtos/?produto=…`
vai para o produto novo (ou para `/produtos`, se era parceiro),
`/produtos/?cat=…` para a categoria, `/duvidas/` para `/contato` e `/pedido/`
para `/meus-pedidos`. A vitrine só consulta essa tabela quando nenhuma página
atende o endereço, e ignora `fbclid`, `utm_*` e afins.

## Próximos passos

- **Atualizar a landing** (lojinhapronta.com.br), que ainda vende o serviço
  feito à mão por R$ 597, para levar ao cadastro.
- **Trazer a Loja do Kiwi** para cá: produtos próprios já importam
  (`ferramentas/importar-loja.mjs`); faltam os parceiros da Kiwify, o domínio
  e os endereços antigos.
- Cupom de desconto, produto físico com frete, relatórios.
