/**
 * Apresentação da plataforma (a página inicial de app.lojinhapronta.com.br e
 * de lojinhapronta.com.br).
 *
 * O texto veio da landing do serviço feito à mão, adaptado ao modelo de agora:
 * a pessoa cria a loja sozinha, testa 7 dias grátis e paga por mês. O visual
 * é o mesmo sistema do painel e da vitrine (tokens.css + site.css); o serifado
 * fica só nos títulos daqui.
 */
import { raw } from 'hono/html'
import type { Env, Plano } from '../tipos'
import { lista, reais } from '../lib/formato'
import { urlEstatico } from '../estaticos'
import * as I from './icones-site'
import { CELULAR } from './maquete-site'

const WHATS = '5516982157266'
const zap = (texto: string) => `https://wa.me/${WHATS}?text=${encodeURIComponent(texto)}`
const ZAP_DUVIDA = zap('Oi! Vi a Lojinha Pronta e queria tirar uma dúvida antes de criar a minha loja.')
const ZAP_MUDANCA = zap('Oi! Já vendo meus materiais em outro lugar e quero trazer a minha loja pra Lojinha Pronta.')

const ico = (svg: string) => raw(svg)

function centavos(v: number) {
  const r = reais(v).replace(/^R\$\s/, '')
  const [inteiro, cent] = r.split(',')
  return { inteiro, cent }
}

/** A marca: a sacola com o visto, em SVG (a mesma do favicon). */
function Marca() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true" class="marca__selo">
      <rect width="64" height="64" rx="15" fill="#0a2531" />
      <path d="M16 24 19.5 13.5h25L48 24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="M19 24v25.5h26V24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
      <path d="m25.5 36 5 5 9-9.5" fill="none" stroke="#f7f5f2" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  )
}

/** Cabeçalho de seção: título e texto de abertura. */
function Cabecalho({ titulo, texto, centro, largo, id }: { titulo: string; texto?: any; centro?: boolean; largo?: boolean; id?: string }) {
  return (
    <header class={`secao__cabecalho${centro ? ' secao__cabecalho--centro' : ''}${largo ? ' secao__cabecalho--largo' : ''}`}>
      <h2 class="secao__titulo" id={id}>
        {titulo}
      </h2>
      {texto && <p class="secao__lead">{texto}</p>}
    </header>
  )
}

const LINKS = [
  { href: '#beneficios', texto: 'Benefícios' },
  { href: '#como-funciona', texto: 'Como funciona' },
  { href: '#incluso', texto: 'O que vem' },
  { href: '#preco', texto: 'Preço' },
  { href: '#comparar', texto: 'Comparar' },
  { href: '#faq', texto: 'Dúvidas' },
]

const BENEFICIOS = [
  {
    icone: I.ICONE_LOJA,
    titulo: 'Loja completa, não um site bonito',
    texto: 'Catálogo, carrinho, checkout e página do pedido funcionando. Não é página de apresentação com botão de WhatsApp: é loja que fecha venda sozinha.',
  },
  {
    icone: I.ICONE_CARTAO,
    titulo: 'Pix e cartão no automático',
    texto: 'Integração com Mercado Pago. O cliente escolhe Pix, cartão ou boleto e o dinheiro cai direto na sua conta, sem passar pela gente em momento nenhum.',
  },
  {
    icone: I.ICONE_ARQUIVO,
    titulo: 'Entrega do arquivo na hora',
    texto: 'Pagou, o sistema libera o download do PDF sozinho. Funciona às 3 da manhã, no domingo, enquanto você dá aula. Chega de mandar arquivo na mão.',
  },
  {
    icone: I.ICONE_CELULAR,
    titulo: 'Feita pro celular primeiro',
    texto: 'Quase todo mundo vai chegar pelo link do seu Instagram, no celular. A loja é desenhada nessa tela antes de qualquer outra.',
  },
  {
    icone: I.ICONE_CADEADO,
    titulo: 'Cadeado, SSL e dados protegidos',
    texto: 'Certificado de segurança já incluso em toda loja. Sem aviso de "site não seguro" espantando quem ia comprar.',
  },
  {
    icone: I.ICONE_PAINEL,
    titulo: 'Você mesma cuida de tudo',
    texto: 'Cadastrar produto, trocar preço, ver quem comprou: tudo num painel simples, no celular ou no computador. Sem plugin, sem hospedagem, sem atualização.',
  },
]

const PASSOS = [
  {
    titulo: 'Crie a loja',
    custo: '1 minuto',
    texto: 'Escolha o nome e o endereço. A loja nasce na hora, já com política de privacidade, termos de uso e política de reembolso escritos.',
    link: { href: '/cadastro', texto: 'Criar minha loja', externo: false },
  },
  {
    titulo: 'Cadastre os materiais',
    custo: 'no seu tempo',
    texto: 'Foto, preço e o arquivo. Ponha suas cores e o seu logo: a vitrine se monta sozinha, bonita no celular.',
    link: { href: 'https://www.canva.com/pt_br/criar/logotipos/', texto: 'Sem logo? Faça um no Canva', externo: true },
  },
  {
    titulo: 'Conecte o Mercado Pago',
    custo: 'grátis',
    texto: 'Um botão. O dinheiro de cada venda cai direto na sua conta, e o arquivo é liberado no instante do pagamento. A conta abre grátis com CPF.',
    link: { href: 'https://www.mercadopago.com.br', texto: 'Abrir conta no Mercado Pago', externo: true },
  },
  {
    titulo: 'Divulgue o link',
    custo: 'link pronto',
    texto: 'Põe na bio do Instagram e manda no grupo. Cada venda chega no seu e-mail, e o cliente recebe o arquivo sem você fazer nada.',
    link: null,
  },
]

// Ordem pensada para as linhas da grade ficarem com altura parecida.
const INCLUSO = [
  {
    titulo: 'A loja em si',
    icone: I.ICONE_LOJA,
    itens: [
      'Loja completa no endereço sualoja.lojinhapronta.com.br',
      'Suas cores e o seu logo',
      'Página inicial com banner e destaque pros seus produtos',
      'Categorias pra organizar por matéria, idade ou tema',
      'Página de produto com fotos, descrição e botão de compra',
      'Página "Sobre" contando a sua história',
      'Página de contato com WhatsApp',
    ],
  },
  {
    titulo: 'Pagamento e entrega',
    icone: I.ICONE_CARTAO,
    itens: [
      'Checkout do Mercado Pago (Pix, cartão em até 12x e boleto)',
      'Entrega automática do arquivo depois do pagamento',
      'E-mail automático com o link do arquivo pro cliente',
      'Limite de quantas vezes cada arquivo pode ser baixado',
      'Página "Meus pedidos" pro cliente baixar de novo',
      'Kit com vários arquivos num produto só',
    ],
  },
  {
    titulo: 'Pra vender mais',
    icone: I.ICONE_ETIQUETA,
    itens: [
      'Cupom de desconto, com link pronto pra mandar no WhatsApp',
      'Promoção "leve 3, pague 2" no carrinho',
      'Desconto pra quem paga com Pix',
      'Lembrete por e-mail pra quem gerou o Pix e não pagou',
      'Avaliações com estrelas de quem comprou',
    ],
  },
  {
    titulo: 'Pra te acharem no Google e no Instagram',
    icone: I.ICONE_LUPA,
    itens: [
      'Título e descrição prontos pro Google em todas as páginas',
      'Link da loja pronto pra bio do Instagram',
      'Botão de WhatsApp flutuante pra dúvida antes da compra',
      'Google Analytics e Meta Pixel, se você quiser medir as visitas e os anúncios',
    ],
  },
  {
    titulo: 'Pra você não depender de ninguém',
    icone: I.ICONE_PAINEL,
    itens: [
      'Painel simples pra cadastrar produto e trocar preço',
      'Aviso por e-mail a cada venda',
      'Arquivos de até 95 MB por produto',
      'Suporte por WhatsApp pra dúvida de uso',
    ],
  },
  {
    titulo: 'Confiança e regra do jogo',
    icone: I.ICONE_CADEADO,
    itens: [
      'Certificado de segurança (o cadeado do navegador)',
      'Política de privacidade e termos de uso adequados à LGPD',
      'Política de reembolso de produto digital escrita pra você',
    ],
  },
]

/** De onde a lojista costuma vir: só nomes, para ela se reconhecer. */
const DE_ONDE = ['Hotmart', 'Kiwify', 'Nuvemshop', 'WordPress', 'Drive e WhatsApp']

const MUDANCA = [
  { titulo: 'Crie a loja', texto: 'Leva um minuto, e o teste é sem cartão. A loja antiga continua no ar enquanto você monta a nova.' },
  {
    titulo: 'Traga a planilha',
    texto: 'A lista de produtos que a plataforma antiga exporta, com nome, preço e descrição. Não tem? Preencha o nosso modelo no Excel.',
  },
  {
    titulo: 'Solte os PDFs de uma vez',
    texto: 'Selecione todos os arquivos juntos. Cada um acha o seu produto pelo nome, e a foto com o mesmo nome vira a capa.',
  },
]

const PERGUNTAS = [
  {
    p: 'Já vendo em outra plataforma. Dá pra trazer tudo?',
    r: 'Dá, e a mudança é grátis. No painel você importa a planilha de produtos da Hotmart, Kiwify, Nuvemshop ou WordPress e sobe todos os PDFs de uma vez, sem cadastrar um por um. Se travar, me chama no WhatsApp que eu ajudo a terminar.',
  },
  {
    p: 'Em qual plataforma a loja é feita?',
    r: 'Na própria Lojinha Pronta. Você não instala nada, não contrata hospedagem e não atualiza plugin: entra no painel, cadastra o produto e pronto. A gente cuida do servidor, da segurança e das atualizações.',
  },
  {
    p: 'Preciso saber mexer com site?',
    r: 'Não. Se você posta no Instagram, consegue. O painel tem poucas telas, em português, e funciona no celular. Travou em alguma coisa? Me chama no WhatsApp que eu te guio por mensagem.',
  },
  {
    p: 'Onde eu recebo o dinheiro das vendas?',
    r: 'Direto na sua conta do Mercado Pago, que é sua e está no seu CPF ou CNPJ. O dinheiro vai do cliente pra você sem passar pela gente, e não ficamos com porcentagem de venda nenhuma.',
  },
  {
    p: 'A entrega do arquivo é automática mesmo?',
    r: 'É. Quando o Mercado Pago confirma o pagamento, o arquivo é liberado na hora e o link chega no e-mail do cliente. Pix confirma em segundos; boleto, quando compensa. Você não precisa fazer nada.',
  },
  {
    p: 'Quanto custa e como eu cancelo?',
    r: 'Você testa 7 dias grátis, sem cartão. Depois, é o valor do plano por mês, no cartão. Cancela pelo próprio painel, quando quiser e sem multa: a loja fica no ar até o fim do mês já pago.',
  },
  {
    p: 'Preciso ter CNPJ?',
    r: 'Não. Dá pra vender com CPF: a conta do Mercado Pago abre com CPF, e as páginas de privacidade e termos usam o documento que você tiver.',
  },
  {
    p: 'Posso usar meu próprio domínio?',
    r: 'Pode. Toda loja já nasce com um endereço pronto, tipo sualoja.lojinhapronta.com.br. No plano Profissional, você conecta um domínio seu (www.sualoja.com.br) pelo painel, com cadeado de site seguro incluso.',
  },
]

/** Organização, site e o produto (com o menor preço), para o Google entender a página. */
/**
 * Lojinha Pronta x concorrentes. Taxas públicas conferidas em 30/11/2026
 * (estudo de concorrentes do projeto). Pix como forma de pagamento: é o meio
 * que mais aparece na venda de PDF. Kiwify e Hotmart cobram a taxa por venda
 * aprovada (já com o processamento); Nuvemshop no plano Essencial com o Nuvem
 * Pago, que zera a tarifa por venda; Lojinha só paga a tarifa do Mercado Pago.
 * Mudou uma taxa? Troque aqui: a linha de exemplo da tabela sai destes números.
 */
const PIX_MP = 0.0099
const CONCORRENTES = [
  { nome: 'Kiwify', mensal: 0, pct: 0.0899, fixo: 249 },
  { nome: 'Hotmart', mensal: 0, pct: 0.099, fixo: 249 },
  { nome: 'Nuvemshop Essencial', mensal: 6900, pct: PIX_MP, fixo: 0 },
  // Loja WordPress feita por agência: hospedagem mensal (o valor de criação aparece à parte).
  { nome: 'Loja sob encomenda', mensal: 5250, pct: PIX_MP, fixo: 0 },
]
/** O que a agência cobra para criar a loja, pago antes de vender (preço público, dez/2026). */
const ENCOMENDA_ENTRADA = 96590
/** O exemplo da tabela: 30 vendas de R$ 20 no mês. */
const EXEMPLO = { preco: 2000, vendas: 30 }

/** Quanto a lojista paga no mês, em centavos. */
function custoMes(c: { mensal: number; pct: number; fixo: number }, preco: number, vendas: number) {
  return Math.round(c.mensal + vendas * (preco * c.pct + c.fixo))
}

const TABELA_COMPARA: { item: string; lojinha: string; info: string; nuvem: string; encomenda: string }[] = [
  { item: 'Taxa por venda', lojinha: '0%', info: '8,99% a 9,9% + R$ 2,49', nuvem: '0% com Nuvem Pago, 2% com outro meio', encomenda: '0%' },
  { item: 'Mensalidade', lojinha: 'R$ 29,90', info: 'R$ 0', nuvem: 'R$ 69 (Essencial)', encomenda: 'Hospedagem a partir de R$ 52,50, mais R$ 965,90 para criar' },
  { item: 'Loja no ar', lojinha: 'No mesmo dia, montada por você', info: 'Na hora, uma página por produto', nuvem: 'No mesmo dia', encomenda: 'Em até 30 dias, depois de pagar' },
  { item: 'Mudar algo na loja', lojinha: 'Você mesma, pelo celular', info: 'Você mesma', nuvem: 'Você mesma', encomenda: 'Pede para quem fez ou mexe no WordPress' },
  { item: 'Onde o dinheiro cai', lojinha: 'Na sua conta do Mercado Pago. Pix na hora', info: 'Na conta da plataforma. Cartão em 15 a 30 dias, saque pago', nuvem: 'No Nuvem Pago. Cartão de 2 a 30 dias, saque R$ 0,99', encomenda: 'Na sua conta do Mercado Pago' },
  { item: 'Loja com todos os seus materiais', lojinha: 'Sim, feita para material digital', info: 'Uma página por produto', nuvem: 'Sim, pensada para produto físico', encomenda: 'Sim, montada para você' },
  { item: 'Lista das suas clientes', lojinha: 'Sim, com planilha para baixar', info: 'Sim', nuvem: 'Sim', encomenda: 'Sim' },
  { item: 'Pra testar', lojinha: '7 dias grátis, sem cartão', info: 'Grátis, paga por venda', nuvem: 'Plano grátis ou 7 dias', encomenda: 'Não tem. Paga antes de ver a loja' },
]

function dadosEstruturados(env: Env, descricao: string, menorCentavos: number) {
  const site = `${env.SITE_URL}/`
  const org = { '@type': 'Organization', '@id': `${site}#organizacao`, name: 'Lojinha Pronta', url: site, logo: `${env.SITE_URL}${urlEstatico('icone-180.png')}` }
  const app: Record<string, unknown> = {
    '@type': 'SoftwareApplication',
    name: 'Lojinha Pronta',
    url: site,
    description: descricao,
    applicationCategory: 'BusinessApplication',
    operatingSystem: 'Web',
    inLanguage: 'pt-BR',
    publisher: { '@id': org['@id'] },
  }
  if (Number.isFinite(menorCentavos)) {
    app.offers = { '@type': 'Offer', price: (menorCentavos / 100).toFixed(2), priceCurrency: 'BRL', url: `${env.APP_URL}/cadastro` }
  }
  return {
    '@context': 'https://schema.org',
    '@graph': [org, { '@type': 'WebSite', name: 'Lojinha Pronta', url: site, inLanguage: 'pt-BR', publisher: { '@id': org['@id'] } }, app],
  }
}

export function PaginaInicial({ env, planos }: { env: Env; planos: Plano[] }) {
  // A página mora em lojinhapronta.com.br; cadastro e login, em app.
  const app = env.APP_URL
  const dias = Number(env.DIAS_TESTE) || 7
  const menor = planos.reduce((m, p) => Math.min(m, p.preco_centavos), Infinity)
  const ano = new Date().getUTCFullYear()
  const descricao = `Crie sua loja de apostila, molde e material digital em minutos. Pix e cartão no automático, entrega do arquivo na hora. ${dias} dias grátis.`
  const imagem = `${env.SITE_URL}${urlEstatico('og.png')}`

  return (
    <>
      {raw('<!doctype html>')}
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="theme-color" content="#fde7d9" />
          <title>Lojinha Pronta · Crie sua loja de material digital</title>
          <meta name="description" content={descricao} />
          <link rel="canonical" href={`${env.SITE_URL}/`} />
          <meta property="og:type" content="website" />
          <meta property="og:locale" content="pt_BR" />
          <meta property="og:site_name" content="Lojinha Pronta" />
          <meta property="og:url" content={`${env.SITE_URL}/`} />
          <meta property="og:title" content="Lojinha Pronta · Sua loja pronta pra vender" />
          <meta property="og:description" content="Loja virtual pra quem vende material digital. O cliente paga por Pix ou cartão e recebe o arquivo na hora, sozinho." />
          <meta property="og:image" content={imagem} />
          <meta property="og:image:width" content="1200" />
          <meta property="og:image:height" content="630" />
          <meta property="og:image:alt" content="Lojinha Pronta: sua loja pronta pra vender material digital" />
          <meta name="twitter:card" content="summary_large_image" />
          <link rel="icon" type="image/svg+xml" href={urlEstatico('favicon.svg')} />
          <link rel="apple-touch-icon" href={urlEstatico('icone-180.png')} />
          <link rel="preload" href={urlEstatico('bricolage-grotesque.woff2')} as="font" type="font/woff2" crossorigin="" />
          <link rel="preload" href={urlEstatico('instrument-sans.woff2')} as="font" type="font/woff2" crossorigin="" />
          <link rel="stylesheet" href={urlEstatico('site.css')} />
          <script type="application/ld+json">
            {raw(
              JSON.stringify(dadosEstruturados(env, descricao, menor)).replace(/</g, '\\u003c'),
            )}
          </script>
          <script src={urlEstatico('site.js')} defer></script>
        </head>
        <body>
          <a class="pular" href="#conteudo">
            Pular para o conteúdo
          </a>
          <header class="navbar">
            <div class="container navbar__interno">
              <a href="#topo" class="marca">
                <Marca />
                <span>Lojinha Pronta</span>
              </a>
              <nav class="navbar__links" aria-label="Seções da página">
                {LINKS.map((l) => (
                  <a href={l.href}>{l.texto}</a>
                ))}
              </nav>
              <div class="navbar__acoes">
                <a class="navbar__entrar" href={`${app}/entrar`}>
                  Entrar
                </a>
                <a class="btn btn--primario btn--pequeno" href={`${app}/cadastro`}>
                  Criar minha loja
                </a>
                <button class="navbar__menu" type="button" aria-expanded="false" aria-controls="menu-celular" aria-label="Abrir menu">
                  <span></span>
                  <span></span>
                </button>
              </div>
            </div>
            <div class="navbar__celular" id="menu-celular" hidden>
              <nav class="container" aria-label="Seções da página">
                {LINKS.map((l) => (
                  <a href={l.href}>{l.texto}</a>
                ))}
                <a href={`${app}/entrar`}>Já tenho loja · Entrar</a>
                <a class="btn btn--primario btn--grande btn--largo" href={`${app}/cadastro`}>
                  Criar minha loja grátis
                </a>
              </nav>
            </div>
          </header>

          <main id="conteudo">
            <section class="capa" id="topo" aria-labelledby="titulo-capa">
              <div class="container capa__interno">
                <div class="capa__texto">
                  <h1 id="titulo-capa">
                    {'Sua loja pronta pra vender'.split(' ').map((palavra, i) => [i ? ' ' : '', <span class="palavra" style={`--i:${i}`}>{palavra}</span>])}
                  </h1>
                  <p class="capa__sub">
                    Pra quem vende apostila, molde ou material de escola bíblica. Você cria a loja em minutos, o cliente paga por Pix ou cartão e recebe o arquivo na
                    hora, sozinho.
                  </p>
                  <div class="capa__botoes">
                    <a class="btn btn--primario btn--grande" href={`${app}/cadastro`}>
                      Criar minha loja grátis
                    </a>
                    <a class="btn btn--secundario btn--grande" href="#preco">
                      Ver os planos
                    </a>
                  </div>
                  <p class="capa__letra">
                    Teste {dias} dias sem cartão. Depois, {Number.isFinite(menor) ? reais(menor) : 'um valor fixo'} por mês e nenhuma taxa sobre as suas vendas.
                  </p>
                </div>
                <div class="capa__visual">{raw(CELULAR)}</div>
              </div>
            </section>

            <section class="secao secao--branca" id="beneficios" aria-labelledby="titulo-beneficios">
              <div class="container dupla">
                <Cabecalho
                  id="titulo-beneficios"
                  titulo="Uma loja que vende sem você estar do outro lado"
                  texto="Não é site de apresentação com botão de WhatsApp. É loja de verdade: o cliente entra, escolhe, paga e recebe, do começo ao fim, sozinho."
                />
                <ul class="beneficios">
                  {BENEFICIOS.map((b) => (
                    <li>
                      <span class="icone-quadro">{ico(b.icone)}</span>
                      <div>
                        <h3>{b.titulo}</h3>
                        <p>{b.texto}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section class="secao secao--agua" id="como-funciona" aria-labelledby="titulo-passos">
              <div class="container">
                <Cabecalho
                  id="titulo-passos"
                  titulo="Sua loja no ar em quatro passos"
                  texto="Sem formulário, sem esperar ninguém. Você faz no seu tempo, pelo celular ou pelo computador, e a conta do Mercado Pago é sua desde o primeiro dia."
                />
                <ol class="passos">
                  {PASSOS.map((p, i) => (
                    <li class="passo">
                      <span class="passo__num" aria-hidden="true">
                        {i + 1}
                      </span>
                      <h3>{p.titulo}</h3>
                      <p class="passo__custo">{p.custo}</p>
                      <p>{p.texto}</p>
                      {p.link && (
                        <a class="link-seta" href={p.link.externo ? p.link.href : `${app}${p.link.href}`} target={p.link.externo ? '_blank' : undefined} rel={p.link.externo ? 'noopener noreferrer' : undefined}>
                          {p.link.texto}
                          {p.link.externo ? ico(I.EXTERNO) : null}
                          {p.link.externo && <span class="sr-only"> (abre em outra aba)</span>}
                        </a>
                      )}
                    </li>
                  ))}
                </ol>
                <p class="secao__nota">
                  Travou em alguma etapa?{' '}
                  <a href={ZAP_DUVIDA} target="_blank" rel="noopener noreferrer">
                    Me chama no WhatsApp
                  </a>{' '}
                  que eu te guio por mensagem, passo a passo.
                </p>
              </div>
            </section>

            <section class="secao secao--branca" id="incluso" aria-labelledby="titulo-incluso">
              <div class="container">
                <Cabecalho
                  largo
                  id="titulo-incluso"
                  titulo="Tudo que a sua loja precisa, já pronto"
                  texto="Não tem instalação, plugin nem hospedagem pra contratar. Você cria a conta e a loja já nasce com tudo isso funcionando, em qualquer plano."
                />
                <div class="incluso">
                  {INCLUSO.map((g) => (
                    <div class="incluso__grupo">
                      <span class="icone-quadro">{ico(g.icone)}</span>
                      <h3>{g.titulo}</h3>
                      <ul class="lista-check">
                        {g.itens.map((t) => (
                          <li>
                            {ico(I.CHECK)}
                            {t}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
                <div class="faixa-cta">
                  <p>
                    Teste tudo por <strong>{dias} dias grátis</strong>, sem cartão.
                  </p>
                  <a class="btn btn--primario" href={`${app}/cadastro`}>
                    Criar minha loja
                  </a>
                </div>
              </div>
            </section>

            <section class="secao" id="portfolio" aria-labelledby="titulo-portfolio">
              <div class="container caso">
                <figure class="iphone caso__celular">
                  <div class="iphone__tela">
                    {/* Alguém mexendo na loja: rola a vitrine, toca no Kit Amigo Secreto,
                        abre o produto, desce até o Comprar e volta (site.css, "kiwi-filme"). */}
                    <div class="kiwi-filme" data-kiwi-filme>
                      <img class="kiwi-filme__inicio" src={urlEstatico('kiwi-inicio.webp')} width="375" height="1400" loading="lazy" decoding="async" alt="Página inicial da Loja do Kiwi no celular: banner de fim de ano e a fileira dos mais vendidos, com preço e Download na hora." />
                      <img class="kiwi-filme__produto" src={urlEstatico('kiwi-produto.webp')} width="375" height="1400" loading="lazy" decoding="async" alt="" />
                      <span class="kiwi-filme__dedo" aria-hidden="true" />
                    </div>
                  </div>
                </figure>
                <div class="caso__texto">
                  <h2 class="secao__titulo" id="titulo-portfolio">
                    Loja de verdade, vendendo de verdade
                  </h2>
                  <p class="secao__lead">Antes de oferecer pra você, eu montei pra mim.</p>
                  <p>
                    A Loja do Kiwi vende material pedagógico digital: planejamento alinhado à BNCC, educação especial, inclusão e autismo. O arquivo é entregue em PDF na hora
                    do pagamento.
                  </p>
                  <p>
                    É o mesmo desenho que a sua loja ganha: busca, categorias, fileiras de mais vendidos e o aviso de download na hora em cada produto. Você troca as cores e o
                    logo.
                  </p>
                  <p class="caso__chamada">
                    Quer ver a sua no lugar dessa? <a href={`${app}/cadastro`}>Crie a sua agora</a>.
                  </p>
                </div>
              </div>
            </section>

            <section class="secao secao--branca" id="preco" aria-labelledby="titulo-preco">
              <div class="container">
                <Cabecalho id="titulo-preco" centro titulo="Um preço por mês. Sem taxa por venda, sem fidelidade." />
                <div class="planos">
                  {planos.map((p, i) => {
                    const v = centavos(p.preco_centavos)
                    const destaque = i === planos.length - 1 && planos.length > 1
                    return (
                      <article class={`plano${destaque ? ' plano--destaque' : ''}`}>
                        <div class="plano__topo">
                          <h3>{p.nome}</h3>
                          {destaque && <span class="plano__selo">Recomendado</span>}
                        </div>
                        <p class="plano__desc">{p.descricao}</p>
                        <p class="plano__preco">
                          <span class="plano__moeda">R$</span>
                          <strong>{v.inteiro}</strong>
                          <span class="plano__centavos">,{v.cent}</span>
                          <span class="plano__periodo">por mês</span>
                        </p>
                        <ul class="lista-check">
                          {lista(p.recursos).map((r) => (
                            <li>
                              {ico(I.CHECK)}
                              {r}
                            </li>
                          ))}
                        </ul>
                        <a class={`btn ${destaque ? 'btn--primario' : 'btn--secundario'} btn--grande btn--largo`} href={`${app}/cadastro`}>
                          Começar {dias} dias grátis
                        </a>
                        <p class="plano__obs">Sem cartão pra testar. Depois, cobrança mensal no cartão.</p>
                      </article>
                    )
                  })}
                </div>
                <p class="secao__nota secao__nota--centro">
                  <strong>Sem taxa por venda:</strong> você paga só a tarifa do Mercado Pago, que fica com ele. Cancela pelo painel quando quiser, e a loja fica no ar até o
                  fim do mês já pago.
                </p>
              </div>
            </section>

            <section class="secao secao--sol" id="comparar" aria-labelledby="titulo-comparar">
              <div class="container">
                <Cabecalho
                  centro
                  id="titulo-comparar"
                  titulo="Quanto fica com você em cada venda"
                  texto="Plataforma de infoproduto não cobra mensalidade, mas fica com um pedaço de cada PDF. Em material barato, esse pedaço passa de 20%."
                />
                <div class="compara">
                  <table class="compara__tabela">
                    <caption class="sr-only">Lojinha Pronta comparada com Kiwify, Hotmart, Nuvemshop e loja feita sob encomenda</caption>
                    <thead>
                      <tr>
                        <th scope="col"><span class="sr-only">Item</span></th>
                        <th scope="col" class="compara__nossa">Lojinha Pronta</th>
                        <th scope="col">Kiwify e Hotmart</th>
                        <th scope="col">Nuvemshop</th>
                        <th scope="col">Loja sob encomenda</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr class="compara__exemplo">
                        <th scope="row">
                          Custo no mês com {EXEMPLO.vendas} vendas de {reais(EXEMPLO.preco)}
                        </th>
                        <td class="compara__nossa" data-rotulo="Lojinha Pronta">
                          <strong>{reais(custoMes({ mensal: menor, pct: PIX_MP, fixo: 0 }, EXEMPLO.preco, EXEMPLO.vendas))}</strong>
                        </td>
                        <td data-rotulo="Kiwify e Hotmart">
                          <strong>
                            {reais(custoMes(CONCORRENTES[0], EXEMPLO.preco, EXEMPLO.vendas))} a {reais(custoMes(CONCORRENTES[1], EXEMPLO.preco, EXEMPLO.vendas))}
                          </strong>
                        </td>
                        <td data-rotulo="Nuvemshop">
                          <strong>{reais(custoMes(CONCORRENTES[2], EXEMPLO.preco, EXEMPLO.vendas))}</strong>
                        </td>
                        <td data-rotulo="Loja sob encomenda">
                          <strong>{reais(custoMes(CONCORRENTES[3], EXEMPLO.preco, EXEMPLO.vendas))}</strong>
                          <br />
                          <small>e {reais(ENCOMENDA_ENTRADA)} antes da primeira venda</small>
                        </td>
                      </tr>
                      {TABELA_COMPARA.map((l) => (
                        <tr>
                          <th scope="row">{l.item}</th>
                          <td class="compara__nossa" data-rotulo="Lojinha Pronta">{l.lojinha}</td>
                          <td data-rotulo="Kiwify e Hotmart">{l.info}</td>
                          <td data-rotulo="Nuvemshop">{l.nuvem}</td>
                          <td data-rotulo="Loja sob encomenda">{l.encomenda}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p class="secao__nota secao__nota--centro">
                  Preços e taxas públicos de cada opção em novembro e dezembro de 2026, com pagamento por Pix. Na Lojinha Pronta, o plano {planos.find((p) => p.preco_centavos === menor)?.nome ?? 'mais barato'} mais a tarifa do Pix
                  do Mercado Pago (0,99%), que fica com ele. Kiwify e Hotmart: taxa por venda aprovada. Nuvemshop: plano Essencial com Nuvem Pago. Loja sob encomenda: preço
                  público de uma agência que monta lojas WordPress para professoras (criação mais hospedagem), com Pix do Mercado Pago. As marcas citadas
                  pertencem aos seus donos.
                </p>
              </div>
            </section>

            <section class="secao secao--agua" id="mudar" aria-labelledby="titulo-mudar">
              <div class="container mudar">
                <div class="mudar__texto">
                  <Cabecalho
                    id="titulo-mudar"
                    titulo="Já vende em outro lugar? A mudança é grátis."
                    texto="Traga os seus materiais sem pagar nada a mais e sem cadastrar um por um. Funciona pra quem vem de:"
                  />
                  <ul class="mudar__origens" aria-label="Plataformas de onde dá pra trazer a loja">
                    {DE_ONDE.map((o) => (
                      <li>{o}</li>
                    ))}
                  </ul>
                  <div class="mudar__botoes">
                    <a class="btn btn--primario btn--grande" href={`${app}/cadastro`}>
                      Criar loja e trazer tudo
                    </a>
                    <a class="btn btn--secundario btn--grande" href={ZAP_MUDANCA} target="_blank" rel="noopener noreferrer">
                      {ico(I.ZAP)}
                      Quero ajuda na mudança
                    </a>
                  </div>
                </div>
                <ol class="mudar__passos">
                  {MUDANCA.map((p, i) => (
                    <li>
                      <span class="mudar__num" aria-hidden="true">
                        {i + 1}
                      </span>
                      <div>
                        <h3>{p.titulo}</h3>
                        <p>{p.texto}</p>
                      </div>
                    </li>
                  ))}
                  <li class="mudar__ajuda">
                    <p>
                      Travou em alguma parte? Me chama no WhatsApp que eu ajudo a terminar a mudança, <strong>sem custo</strong>.
                    </p>
                  </li>
                </ol>
              </div>
            </section>

            <section class="secao secao--branca" id="faq" aria-labelledby="titulo-faq">
              <div class="container dupla">
                <Cabecalho
                  id="titulo-faq"
                  titulo="O que todo mundo pergunta antes de começar"
                  texto={
                    <>
                      Se a sua dúvida não estiver aqui,{' '}
                      <a href={ZAP_DUVIDA} target="_blank" rel="noopener noreferrer">
                        me manda no WhatsApp
                      </a>
                      . Respondo por mensagem mesmo: é mais rápido pros dois.
                    </>
                  }
                />
                <div class="faq__lista">
                  {PERGUNTAS.map((q, i) => (
                    <details class="faq__item" name="faq" open={i === 0}>
                      <summary>
                        {q.p}
                        <span class="faq__sinal" aria-hidden="true"></span>
                      </summary>
                      <p>{q.r}</p>
                    </details>
                  ))}
                </div>
              </div>
            </section>

            <section class="secao" id="sobre" aria-labelledby="titulo-sobre">
              <div class="container sobre">
                <h2 class="secao__titulo" id="titulo-sobre">
                  Quem faz a Lojinha Pronta
                </h2>
                <div class="sobre__carta">
                  <p>
                    Meu nome é Kaique, sou desenvolvedor e criei a Lojinha Pronta depois de perceber uma coisa: tem muita professora vendendo apostila e atividade por PDF no
                    WhatsApp, mandando arquivo na mão, uma venda de cada vez, cobrando por Pix e conferindo comprovante de madrugada.
                  </p>
                  <p>
                    Isso não é falta de produto bom. É falta de loja. E orçamento de agência pra fazer loja virtual costuma vir em milhares de reais, com reunião, prazo longo e
                    conversa técnica que ninguém pediu.
                  </p>
                  <p>
                    Então eu fiz a loja que eu queria pra elas: você cria sozinha, em minutos, e paga por mês menos que um lanche. Sem reunião, sem orçamento, sem projeto que
                    vira novela. Você cadastra o material e começa a vender.
                  </p>
                  <p class="sobre__assinatura">Kaique</p>
                </div>
              </div>
            </section>

            <section class="secao secao--cta" id="contato" aria-labelledby="titulo-cta">
              <div class="container">
                <div class="cta">
                  <h2 id="titulo-cta">Bora colocar a sua loja no ar?</h2>
                  <p>Cria a conta, escolhe o endereço e cadastra o primeiro material. São {dias} dias grátis, sem cartão: se não fizer sentido, é só não assinar.</p>
                  <a class="btn btn--primario btn--grande" href={`${app}/cadastro`}>
                    Criar minha loja grátis
                  </a>
                  <p class="cta__zap">
                    Dúvida antes?{' '}
                    <a href={ZAP_DUVIDA} target="_blank" rel="noopener noreferrer">
                      {ico(I.ZAP)}
                      (16) 98215-7266
                    </a>
                  </p>
                </div>
              </div>
            </section>
          </main>

          <footer class="rodape">
            <div class="container rodape__interno">
              <div class="rodape__marca">
                <strong>Lojinha Pronta</strong>
                <span>Loja virtual pra quem vende material digital</span>
              </div>
              <nav class="rodape__links" aria-label="Rodapé">
                {LINKS.map((l) => (
                  <a href={l.href}>{l.texto}</a>
                ))}
                <a href={`${app}/entrar`}>Entrar</a>
                <a href={`${app}/termos`}>Termos de uso</a>
                <a href={`${app}/privacidade`}>Privacidade</a>
              </nav>
              <div class="rodape__legal">
                <p>© {ano} Lojinha Pronta · <span>WhatsApp (16) 98215-7266</span></p>
                <p>
                  Um produto{' '}
                  <a href="https://movcode.com.br" target="_blank" rel="noopener noreferrer">
                    MovCode
                  </a>
                </p>
              </div>
            </div>
          </footer>

          <div class="cta-fixo" data-cta-fixo>
            <a class="btn btn--primario btn--largo" href={`${app}/cadastro`}>
              Criar minha loja grátis
              <small>{dias} dias pra testar, sem cartão</small>
            </a>
          </div>
        </body>
      </html>
    </>
  )
}
