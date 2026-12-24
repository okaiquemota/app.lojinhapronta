/**
 * A vitrine: a mesma aplicação serve todas as lojas. Quem é a loja vem do
 * endereço (subdomínio, domínio próprio ou /loja/<slug>), resolvido em
 * src/index.tsx e entregue aqui pelos cabeçalhos x-lp-*.
 */
import { Hono } from 'hono'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { raw } from 'hono/html'
import type { ArquivoExtra, Avaliacao, Banner, Categoria, Env, Loja, Pagina, Pedido, PedidoItem, PosicaoBanner, Produto, VarsLoja } from '../tipos'
import { AvisoLoja, Bloco, CapaProduto, Carrossel, CartaoProduto, ComoFunciona, CoresDaLoja, Estrelas, GradeBanners, ICONES, Icone, IconeDaLoja, IconeZap, Preco, SetasTrilho, Trilho, Vitrine, ir, type LinkPagina, type Meta } from './layout'
import { temaDaLoja } from '../lib/tema'
import { urlEstatico } from '../estaticos'
import { Contato, Privacidade, Reembolso, Termos } from './legal'
import { TextoRico, resumir } from '../lib/texto'
import { lojaPorDominio, lojaPorSlug, situacao, urlImagem } from '../lib/lojas'
import { campo, dataBR, dataHoraBR, emailValido, linkWhatsapp, lista, reais, tamanhoArquivo, termoDeBusca } from '../lib/formato'
import { contaConectada } from '../lib/conta-mp'
import { ErroVenda, contaDoCarrinho, criarPedido, descontosDoPedido, itensDoPedido, pedidoPorToken, sincronizarPedido } from '../lib/pedidos'
import { codigoDeCupom, nomeDaPromocao, type Calculo } from '../lib/descontos'
import { ofertaDoCarrinho, type Oferta } from '../lib/oferta'
import { enviarEmail, escaparHtml, moldeEmail } from '../lib/email'
import { registrarTentativa, tentativasRecentes } from '../lib/sessao'
import { urlDaLoja } from '../lib/dominio'
import { cabecalhosVitrine } from '../lib/cabecalhos'
import { destinoAntigo } from '../lib/redirecionamentos'
import { gerarId } from '../lib/seguranca'
import { carimbarPdf, emSequencia } from '../lib/carimbo-pdf'
import { mediaTexto, nomePublico } from '../lib/avaliacoes'
import { carrinhoPorToken, descadastrar, guardarCarrinho } from '../lib/recuperacao'
import { contarPorIp, excedeuPorIp } from '../lib/protecao'
import { registrar } from '../lib/registro'

type C = Context<{ Bindings: Env; Variables: VarsLoja }>
const app = new Hono<{ Bindings: Env; Variables: VarsLoja }>()

// ── qual loja? ─────────────────────────────────────────────────────────────

app.use('*', cabecalhosVitrine)

app.use('*', async (c, next) => {
  const slug = c.req.header('x-lp-slug')
  const dominio = c.req.header('x-lp-dominio')
  const loja = slug ? await lojaPorSlug(c.env, slug) : dominio ? await lojaPorDominio(c.env, dominio) : null
  if (!loja) return c.html(<NaoExiste env={c.env} />, 404)

  // Com domínio próprio pronto, o subdomínio (e o /loja/<slug>) leva para ele:
  // um endereço só para o Google e para a compradora.
  if (slug && loja.dominio && loja.dominio_status === 'ativo' && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    const u = new URL(c.req.url)
    return c.redirect(`https://${loja.dominio}${u.pathname}${u.search}`, 301)
  }
  c.set('loja', loja)
  c.set('base', c.req.header('x-lp-base') ?? '')

  // Link com cupom (…/?cupom=FUNDADORA): o cupom já fica guardado para o carrinho.
  const cupomNoLink = c.req.method === 'GET' ? codigoDeCupom(c.req.query('cupom') ?? '') : ''
  if (cupomNoLink) gravarCupom(c as C, cupomNoLink)

  // Fora do ar, a vitrine fecha — mas quem já pagou continua baixando.
  const s = situacao(loja)
  const caminho = new URL(c.req.url).pathname
  const sempreAberto = caminho.startsWith('/pedido/') || caminho === '/meus-pedidos' || caminho.startsWith('/descadastrar/') || caminho === '/robots.txt'
  if (!s.noAr && !sempreAberto) return c.html(<ForaDoAr loja={loja} />, 503)
  await next()
})

/** Página solta, sem cabeçalho de loja: loja inexistente ou fora do ar. */
function TelaSimples(p: { titulo: string; loja?: Loja; children: any }) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1" />
          <meta name="robots" content="noindex" />
          <title>{p.titulo}</title>
          {p.loja ? <IconeDaLoja loja={p.loja} /> : <link rel="icon" href={urlEstatico('favicon-loja.svg')} />}
          <link rel="stylesheet" href={urlEstatico('loja.css')} />
          {p.loja && <CoresDaLoja loja={p.loja} />}
        </head>
        <body>
          <main class="tela-simples">
            <div>{p.children}</div>
          </main>
        </body>
      </html>
    </>
  )
}

function NaoExiste({ env }: { env: Env }) {
  return (
    <TelaSimples titulo="Loja não encontrada">
      <h1>Não encontramos esta loja</h1>
      <p>Confira o endereço. Se quiser, crie a sua em poucos minutos.</p>
      <a class="btn" href={env.SITE_URL}>
        Conhecer a Lojinha Pronta
      </a>
    </TelaSimples>
  )
}

function ForaDoAr({ loja }: { loja: Loja }) {
  return (
    <TelaSimples titulo={loja.nome} loja={loja}>
      {loja.logo_key ? <img src={urlImagem(loja.logo_key)} alt={loja.nome} class="tela-simples__logo" /> : <p class="tela-simples__nome">{loja.nome}</p>}
      <h1>Voltamos logo</h1>
      <p>A loja está fechada por um momento.</p>
      {loja.whatsapp && (
        <a class="btn btn--zap" href={linkWhatsapp(loja.whatsapp, `Oi! Tentei entrar na loja ${loja.nome}.`)}>
          <IconeZap />
          Falar pelo WhatsApp
        </a>
      )}
      <p class="tela-simples__rodape">Já comprou? O link dos seus arquivos está no e-mail de confirmação.</p>
    </TelaSimples>
  )
}

// ── apoio ──────────────────────────────────────────────────────────────────

/** Endereço absoluto da vitrine como a compradora está vendo. */
function origemVitrine(c: C): string {
  return `${new URL(c.req.url).origin}${c.get('base')}`
}

function absoluta(c: C, caminho: string): string {
  return `${new URL(c.req.url).origin}${c.get('base')}${caminho === '/' ? '' : caminho}`
}

// O carrinho é um cookie com os ids dos produtos. Produto digital não tem
// quantidade — ninguém compra o mesmo PDF duas vezes.
const COOKIE_CARRINHO = 'lp_carrinho'
function lerCarrinho(c: C): string[] {
  const v = getCookie(c, COOKIE_CARRINHO) ?? ''
  return v.split('.').filter((x) => /^[0-9a-f-]{36}$/.test(x)).slice(0, 30)
}
function gravarCarrinho(c: C, ids: string[]) {
  setCookie(c, COOKIE_CARRINHO, ids.join('.'), {
    path: c.get('base') || '/',
    maxAge: 30 * 86400,
    sameSite: 'Lax',
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
  })
}

// Cupom digitado no carrinho (ou vindo de um link com ?cupom=).
const COOKIE_CUPOM = 'lp_cupom'
function lerCupom(c: C): string {
  return codigoDeCupom(getCookie(c, COOKIE_CUPOM) ?? '')
}
function gravarCupom(c: C, codigo: string) {
  setCookie(c, COOKIE_CUPOM, codigo, {
    path: c.get('base') || '/',
    maxAge: codigo ? 7 * 86400 : 0,
    sameSite: 'Lax',
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
  })
}

// Oferta do carrinho (order bump) que a compradora marcou: só o id do produto
// oferecido. Preço e validade são refeitos do banco a cada conta.
const COOKIE_OFERTA = 'lp_oferta'
function lerOferta(c: C): string {
  const v = getCookie(c, COOKIE_OFERTA) ?? ''
  return /^[0-9a-f-]{36}$/.test(v) ? v : ''
}
function gravarOferta(c: C, id: string) {
  setCookie(c, COOKIE_OFERTA, id, {
    path: c.get('base') || '/',
    maxAge: id ? 7 * 86400 : 0,
    sameSite: 'Lax',
    httpOnly: true,
    secure: new URL(c.req.url).protocol === 'https:',
  })
}

// Uma consulta por página: o menu e a home pedem as mesmas categorias.
const categoriasDaPagina = new WeakMap<object, Promise<Categoria[]>>()
function categorias(c: C): Promise<Categoria[]> {
  let p = categoriasDaPagina.get(c)
  if (!p) categoriasDaPagina.set(c, (p = buscarCategorias(c)))
  return p
}

async function buscarCategorias(c: C): Promise<Categoria[]> {
  const r = await c.env.DB.prepare(
    `SELECT k.* FROM categorias k WHERE k.loja_id = ?
       AND EXISTS (SELECT 1 FROM produtos p WHERE p.categoria_id = k.id AND p.ativo = 1 AND p.arquivado = 0)
     ORDER BY k.ordem, k.nome`,
  )
    .bind(c.get('loja').id)
    .all<Categoria>()
  return r.results
}

const VITRINE = 'loja_id = ? AND ativo = 1 AND arquivado = 0'

// Páginas da lojista no menu e no rodapé: uma consulta por página vista.
const paginasDaPagina = new WeakMap<object, Promise<LinkPagina[]>>()
function paginasDoMenu(c: C): Promise<LinkPagina[]> {
  let p = paginasDaPagina.get(c)
  if (!p) {
    p = c.env.DB.prepare('SELECT titulo, slug, no_menu, no_rodape FROM paginas WHERE loja_id = ? AND publicada = 1 ORDER BY ordem, titulo')
      .bind(c.get('loja').id)
      .all<LinkPagina>()
      .then((r) => r.results)
    paginasDaPagina.set(c, p)
  }
  return p
}

/** Banners ativos da loja, por lugar, na ordem escolhida. */
async function bannersDe(c: C, posicoes: PosicaoBanner[], paginaId?: string): Promise<Record<PosicaoBanner, Banner[]>> {
  const r = await c.env.DB.prepare(
    `SELECT * FROM banners WHERE loja_id = ? AND ativo = 1 AND posicao IN (${posicoes.map(() => '?').join(',')})
       AND (posicao <> 'pagina' OR pagina_id = ?) ORDER BY ordem, criado_em`,
  )
    .bind(c.get('loja').id, ...posicoes, paginaId ?? '')
    .all<Banner>()
  const por = { carrossel: [], meio: [], fim: [], produtos: [], pagina: [] } as Record<PosicaoBanner, Banner[]>
  for (const b of r.results) por[b.posicao]?.push(b)
  return por
}

async function pagina(c: C, meta: Meta, conteudo: any, status = 200) {
  const loja = c.get('loja')
  const s = situacao(loja)
  const [cats, paginas] = await Promise.all([categorias(c).catch(() => []), paginasDoMenu(c).catch(() => [])])
  return c.html(
    <Vitrine
      env={c.env}
      loja={loja}
      base={c.get('base')}
      meta={{ ...meta, indexar: meta.indexar !== false && s.noAr }}
      carrinho={lerCarrinho(c).length}
      categorias={cats}
      paginas={paginas}
    >
      {conteudo}
    </Vitrine>,
    status as any,
  )
}

// ── início ─────────────────────────────────────────────────────────────────

app.get('/', async (c) => {
  const loja = c.get('loja')
  const base = c.get('base')
  const tema = temaDaLoja(loja)
  const [cats, todos, banners] = await Promise.all([
    categorias(c),
    c.env.DB.prepare(`SELECT * FROM produtos WHERE ${VITRINE} ORDER BY destaque DESC, criado_em DESC LIMIT 200`).bind(loja.id).all<Produto>(),
    bannersDe(c, ['carrossel', 'meio', 'fim']),
  ])
  const produtos = todos.results
  const destaques = produtos.filter((p) => p.destaque)
  const vitrine = (destaques.length ? destaques : produtos).slice(0, 12)
  const porCategoria = new Map<string, Produto[]>()
  for (const p of produtos) if (p.categoria_id) porCategoria.set(p.categoria_id, [...(porCategoria.get(p.categoria_id) ?? []), p])
  const capa = banners.carrossel[0]
  const origem = new URL(c.req.url).origin

  return pagina(
    c,
    {
      titulo: loja.nome,
      secao: '/',
      descricao: loja.descricao || `Material digital da ${loja.nome}, para baixar na hora.`,
      canonica: absoluta(c, '/'),
      imagem: capa ? `${origem}${urlImagem(capa.imagem_key)}` : undefined,
      jsonld: {
        '@context': 'https://schema.org',
        '@type': 'Store',
        name: loja.nome,
        url: absoluta(c, '/'),
        description: loja.descricao || undefined,
        logo: loja.logo_key ? `${origem}${urlImagem(loja.logo_key)}` : undefined,
        image: capa ? `${origem}${urlImagem(capa.imagem_key)}` : undefined,
        email: loja.email_contato || undefined,
        telephone: loja.whatsapp ? `+${loja.whatsapp}` : undefined,
        sameAs: loja.instagram ? [`https://www.instagram.com/${loja.instagram}/`] : undefined,
      },
    },
    <>
      {capa ? (
        <section class="banner">
          {/* O banner é imagem: o título da página vai escrito para o Google e o leitor de tela. */}
          <h1 class="sr-only">{loja.chamada_titulo || loja.nome}</h1>
          <Carrossel banners={banners.carrossel} base={base} />
        </section>
      ) : (
        <section class="chamada">
          <h1>{loja.chamada_titulo || loja.nome}</h1>
          <p>{loja.chamada_texto || loja.descricao || 'Material digital para baixar na hora.'}</p>
          <a class="btn" href={ir(base, '/produtos')}>
            Ver os produtos
          </a>
        </section>
      )}

      {vitrine.length ? (
        <Bloco
          titulo={tema.titulo_destaques || (destaques.length ? 'Mais vendidos' : 'Novidades')}
          acao={
            <span class="bloco__acoes">
              <a href={ir(base, '/produtos')}>Ver tudo</a>
              <SetasTrilho alvo="trilho-vitrine" />
            </span>
          }
        >
          <Trilho id="trilho-vitrine">
            {vitrine.map((p) => (
              <CartaoProduto produto={p} loja={loja} base={base} />
            ))}
          </Trilho>
        </Bloco>
      ) : (
        <Bloco>
          <div class="vazio">
            <h2>Os produtos estão chegando</h2>
            <p>Volte em breve{loja.instagram ? ` ou acompanhe no Instagram @${loja.instagram}` : ''}.</p>
          </div>
        </Bloco>
      )}

      <GradeBanners banners={banners.meio} base={base} />

      {tema.mostrar_categorias && cats.length > 0 && (
        <Bloco titulo="Navegue por categorias">
          <ul class="bolinhas">
            {cats.map((k) => {
              const capa = lista(porCategoria.get(k.id)?.[0]?.imagens ?? '[]')[0]
              return (
                <li>
                  <a href={ir(base, `/categoria/${k.slug}`)}>
                    <span class="bolinhas__foto">{capa ? <img src={urlImagem(capa)} alt="" loading="lazy" /> : <Icone d={ICONES.categoria} />}</span>
                    <strong>{k.nome}</strong>
                  </a>
                </li>
              )
            })}
          </ul>
        </Bloco>
      )}

      {tema.mostrar_blocos_categoria &&
        cats.length > 1 &&
        cats.map((k) => {
          const itens = (porCategoria.get(k.id) ?? []).slice(0, 12)
          if (!itens.length) return null
          const alvo = `trilho-${k.slug}`
          return (
            <Bloco
              titulo={k.nome}
              acao={
                <span class="bloco__acoes">
                  <a href={ir(base, `/categoria/${k.slug}`)}>Ver tudo</a>
                  <SetasTrilho alvo={alvo} />
                </span>
              }
            >
              <Trilho id={alvo}>
                {itens.map((p) => (
                  <CartaoProduto produto={p} loja={loja} base={base} />
                ))}
              </Trilho>
            </Bloco>
          )
        })}

      <GradeBanners banners={banners.fim} base={base} />

      {tema.mostrar_como_funciona && (
        <Bloco titulo="Como funciona?" class="bloco--centro">
          <ComoFunciona />
        </Bloco>
      )}
    </>,
  )
})

// ── listagem ───────────────────────────────────────────────────────────────

async function listar(c: C, o: { categoria?: Categoria; q?: string }) {
  const loja = c.get('loja')
  const base = c.get('base')
  const conds = [VITRINE]
  const args: unknown[] = [loja.id]
  if (o.categoria) {
    conds.push('categoria_id = ?')
    args.push(o.categoria.id)
  }
  if (o.q) {
    conds.push('(nome LIKE ? OR resumo LIKE ? OR descricao LIKE ?)')
    const t = termoDeBusca(o.q)
    args.push(t, t, t)
  }
  const ordem = c.req.query('ordem')
  const orderBy = ordem === 'menor' ? 'preco_centavos ASC' : ordem === 'maior' ? 'preco_centavos DESC' : 'destaque DESC, criado_em DESC'
  const [r, cats, banners] = await Promise.all([
    c.env.DB.prepare(`SELECT * FROM produtos WHERE ${conds.join(' AND ')} ORDER BY ${orderBy} LIMIT 300`)
      .bind(...args)
      .all<Produto>(),
    categorias(c),
    o.q ? null : bannersDe(c, ['produtos']),
  ])
  const titulo = o.categoria ? o.categoria.nome : o.q ? `Busca: ${o.q}` : 'Todos os produtos'
  return pagina(
    c,
    {
      titulo,
      secao: o.categoria ? undefined : '/produtos',
      descricao: o.categoria ? `${o.categoria.nome} na ${loja.nome}: material digital para baixar na hora.` : `Todos os produtos da ${loja.nome}.`,
      canonica: absoluta(c, o.categoria ? `/categoria/${o.categoria.slug}` : '/produtos'),
      indexar: !o.q,
    },
    <>
    {banners && <GradeBanners banners={banners.produtos} base={base} />}
    <Bloco>
      <nav class="trilha" aria-label="Você está em">
        <a href={ir(base, '/')}>Início</a>
        <Icone d={ICONES.seguir} />
        <span aria-current="page">{titulo}</span>
      </nav>
      <header class="listagem__topo">
        <div>
          <h1>{titulo}</h1>
          <p class="nota">
            {r.results.length === 1 ? '1 produto' : `${r.results.length} produtos`}
            {!o.q && !o.categoria ? ' · explore o catálogo completo da loja' : ''}
          </p>
        </div>
        <form method="get" class="ordem">
          {o.q && <input type="hidden" name="q" value={o.q} />}
          <label>
            <span>Ordenar por</span>
            <select name="ordem" data-enviar-ao-mudar>
              <option value="">Relevância</option>
              <option value="menor" selected={ordem === 'menor'}>
                Menor preço
              </option>
              <option value="maior" selected={ordem === 'maior'}>
                Maior preço
              </option>
            </select>
          </label>
          <noscript>
            <button type="submit" class="btn btn--secundario btn--pequeno">
              Ordenar
            </button>
          </noscript>
        </form>
      </header>
      {cats.length > 0 && (
        <nav class="filtros" aria-label="Categorias">
          <a href={ir(base, '/produtos')} aria-current={!o.categoria ? 'page' : undefined}>
            Todos
          </a>
          {cats.map((k) => (
            <a href={ir(base, `/categoria/${k.slug}`)} aria-current={o.categoria?.id === k.id ? 'page' : undefined}>
              {k.nome}
            </a>
          ))}
        </nav>
      )}
      {r.results.length ? (
        <ul class="grade">
          {r.results.map((p) => (
            <CartaoProduto produto={p} loja={loja} base={base} />
          ))}
        </ul>
      ) : (
        <div class="vazio">
          <h2>{o.q ? `Nada encontrado para “${o.q}”` : 'Nenhum produto aqui ainda'}</h2>
          <p>{o.q ? 'Tente outra palavra ou veja tudo o que a loja tem.' : 'Veja os outros produtos da loja.'}</p>
          <a class="btn btn--secundario" href={ir(base, '/produtos')}>
            Ver todos os produtos
          </a>
        </div>
      )}
    </Bloco>
    </>,
  )
}

app.get('/produtos', (c) => listar(c, { q: campo(c.req.query('q'), 80) || undefined }))

app.get('/categoria/:slug', async (c) => {
  const k = await c.env.DB.prepare('SELECT * FROM categorias WHERE loja_id = ? AND slug = ?').bind(c.get('loja').id, c.req.param('slug')).first<Categoria>()
  if (!k) return naoEncontrado(c)
  return listar(c, { categoria: k })
})

// ── produto ────────────────────────────────────────────────────────────────

app.get('/produto/:slug', async (c) => {
  const loja = c.get('loja')
  const base = c.get('base')
  const p = await c.env.DB.prepare(`SELECT * FROM produtos WHERE ${VITRINE} AND slug = ?`).bind(loja.id, c.req.param('slug')).first<Produto>()
  if (!p) return naoEncontrado(c)
  const [cat, relacionados, extras] = await Promise.all([
    p.categoria_id ? c.env.DB.prepare('SELECT * FROM categorias WHERE id = ?').bind(p.categoria_id).first<Categoria>() : null,
    c.env.DB.prepare(`SELECT * FROM produtos WHERE ${VITRINE} AND id != ? ORDER BY (categoria_id IS ?) DESC, destaque DESC, criado_em DESC LIMIT 12`)
      .bind(loja.id, p.id, p.categoria_id)
      .all<Produto>(),
    c.env.DB.prepare('SELECT arquivo_tamanho FROM produto_arquivos WHERE produto_id = ?').bind(p.id).all<{ arquivo_tamanho: number | null }>(),
  ])
  const [notas, avaliacoes] = await Promise.all([
    c.env.DB.prepare('SELECT AVG(nota) AS media, COUNT(*) AS total FROM avaliacoes WHERE produto_id = ? AND visivel = 1').bind(p.id).first<{ media: number | null; total: number }>(),
    c.env.DB.prepare('SELECT * FROM avaliacoes WHERE produto_id = ? AND visivel = 1 ORDER BY criado_em DESC LIMIT 30').bind(p.id).all<Avaliacao>(),
  ])
  const nAval = notas?.total ?? 0
  const media = notas?.media ?? 0
  const nArquivos = 1 + extras.results.length
  const tamanhoTotal = (p.arquivo_tamanho ?? 0) + extras.results.reduce((s, a) => s + (a.arquivo_tamanho ?? 0), 0)
  const imagens = lista(p.imagens)
  const origem = new URL(c.req.url).origin
  const noCarrinho = lerCarrinho(c).includes(p.id)
  const adicionado = noCarrinho && c.req.query('adicionado') === '1'
  const ext = (p.arquivo_nome ?? '').split('.').pop()?.toUpperCase()
  // Produto pago numa loja sem Mercado Pago: avisa já aqui, não só no carrinho.
  const vendeOnline = p.preco_centavos === 0 || !!(await contaConectada(c.env, loja.id))

  return pagina(
    c,
    {
      titulo: p.nome,
      descricao: p.resumo || resumir(p.descricao) || `${p.nome} · ${loja.nome}`,
      canonica: absoluta(c, `/produto/${p.slug}`),
      imagem: imagens[0] ? `${origem}${urlImagem(imagens[0])}` : undefined,
      eventos: [{ ga: 'view_item', meta: 'ViewContent', valor: p.preco_centavos, ids: [p.id], itens: [{ id: p.id, nome: p.nome, preco: p.preco_centavos }] }],
      jsonld: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: p.nome,
        description: p.resumo || resumir(p.descricao),
        image: imagens.map((k) => `${origem}${urlImagem(k)}`),
        offers: {
          '@type': 'Offer',
          price: (p.preco_centavos / 100).toFixed(2),
          priceCurrency: 'BRL',
          availability: 'https://schema.org/InStock',
          url: absoluta(c, `/produto/${p.slug}`),
        },
        // Estrelas no Google: só com avaliação de verdade.
        ...(nAval > 0
          ? {
              aggregateRating: { '@type': 'AggregateRating', ratingValue: (Math.round(media * 10) / 10).toFixed(1), reviewCount: nAval, bestRating: 5, worstRating: 1 },
              review: avaliacoes.results.slice(0, 5).map((a) => ({
                '@type': 'Review',
                author: { '@type': 'Person', name: a.nome },
                datePublished: a.criado_em.slice(0, 10),
                reviewRating: { '@type': 'Rating', ratingValue: a.nota, bestRating: 5 },
                reviewBody: a.texto || undefined,
              })),
            }
          : {}),
      },
    },
    <>
      <Bloco>
        <nav class="trilha" aria-label="Você está em">
          <a href={ir(base, '/')}>Início</a>
          <Icone d={ICONES.seguir} />
          {cat ? (
            <>
              <a href={ir(base, `/categoria/${cat.slug}`)}>{cat.nome}</a>
              <Icone d={ICONES.seguir} />
            </>
          ) : null}
          <span aria-current="page">{p.nome}</span>
        </nav>
        <div class="produto-pagina">
          <div class="galeria" data-galeria>
            <div class="galeria__principal">
              <CapaProduto produto={p} loja={loja} grande />
            </div>
            {imagens.length > 1 && (
              <ul class="galeria__miniaturas" aria-label="Fotos do produto">
                {imagens.map((k, i) => (
                  <li>
                    <button type="button" data-imagem={urlImagem(k)} aria-label={`Ver foto ${i + 1}`} aria-pressed={i === 0 ? 'true' : 'false'}>
                      <img src={urlImagem(k)} alt="" loading="lazy" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div class="compra">
            <div class="compra__titulo">
              {cat && (
                <a class="compra__categoria" href={ir(base, `/categoria/${cat.slug}`)}>
                  {cat.nome}
                </a>
              )}
              <h1>{p.nome}</h1>
              {p.resumo && <p class="compra__resumo">{p.resumo}</p>}
            </div>
            {nAval > 0 && (
              <a class="nota-produto" href="#avaliacoes">
                <Estrelas nota={media} rotulo={`Nota ${mediaTexto(media)} de 5`} />
                <span>
                  {mediaTexto(media)} · {nAval === 1 ? '1 avaliação' : `${nAval} avaliações`}
                </span>
              </a>
            )}
            <Preco produto={p} grande />
            {loja.desconto_pix > 0 && p.preco_centavos > 0 && vendeOnline && (
              <p class="compra__pix">
                ou <strong>{reais(Math.max(100, p.preco_centavos - Math.round((p.preco_centavos * loja.desconto_pix) / 100)))}</strong> no Pix ({loja.desconto_pix}% de desconto)
              </p>
            )}
            {adicionado && (
              <AvisoLoja tipo="ok" papel="status">
                Adicionado ao carrinho. <a href={ir(base, '/carrinho')}>Ver o carrinho</a>
              </AvisoLoja>
            )}
            {vendeOnline ? (
              <form method="post" action={ir(base, '/carrinho')} class="compra__botoes" data-enviando="">
                <input type="hidden" name="produto" value={p.id} />
                <button class="btn btn--comprar" name="ir" value="carrinho">
                  {p.preco_centavos === 0 ? 'Baixar grátis' : 'Comprar agora'}
                </button>
                {noCarrinho ? (
                  !adicionado && (
                    <a class="btn btn--secundario btn--largo" href={ir(base, '/carrinho')}>
                      Já está no carrinho · Ver carrinho
                    </a>
                  )
                ) : (
                  <button class="btn btn--secundario btn--largo" name="ir" value="ficar">
                    Adicionar ao carrinho
                  </button>
                )}
              </form>
            ) : (
              <div class="compra__botoes">
                <AvisoLoja tipo="info">Esta loja ainda está ativando os pagamentos online.</AvisoLoja>
                {loja.whatsapp ? (
                  <a class="btn btn--zap btn--comprar" href={linkWhatsapp(loja.whatsapp, `Oi! Quero comprar: ${p.nome}`)} target="_blank" rel="noopener">
                    <IconeZap />
                    Comprar pelo WhatsApp
                  </a>
                ) : (
                  <a class="btn btn--secundario btn--largo" href={ir(base, '/contato')}>
                    Falar com a loja
                  </a>
                )}
              </div>
            )}
            <ul class="compra__selos" aria-label="Detalhes">
              <li>Pix</li>
              <li>Cartão em até 12×</li>
              <li>Boleto</li>
              <li>
                {nArquivos > 1 ? `Kit com ${nArquivos} arquivos` : ext || 'Arquivo digital'}
                {tamanhoTotal ? ` · ${tamanhoArquivo(tamanhoTotal)}` : ''}
              </li>
            </ul>
            <p class="compra__seguro">
              <Icone d={ICONES.cadeado} />
              Pagamento seguro pelo Mercado Pago · download liberado na hora
            </p>
          </div>
        </div>
        {p.descricao && (
          <div class="descricao texto">
            <h2>Descrição</h2>
            <TextoRico texto={p.descricao} />
          </div>
        )}
        {nAval > 0 && (
          <section class="avaliacoes" id="avaliacoes">
            <h2>
              Avaliações <small>{`${mediaTexto(media)} de 5 · ${nAval === 1 ? '1 avaliação' : `${nAval} avaliações`} de quem comprou`}</small>
            </h2>
            <ul>
              {avaliacoes.results.map((a) => (
                <li>
                  <p class="avaliacoes__topo">
                    <Estrelas nota={a.nota} />
                    <strong>{a.nome}</strong>
                    <span class="nota">{dataBR(a.criado_em)}</span>
                  </p>
                  {a.texto && <p>{a.texto}</p>}
                </li>
              ))}
            </ul>
          </section>
        )}
      </Bloco>
      {relacionados.results.length > 0 && (
        <Bloco titulo="Você também pode gostar" acao={<SetasTrilho alvo="trilho-relacionados" />}>
          <Trilho id="trilho-relacionados">
            {relacionados.results.map((r) => (
              <CartaoProduto produto={r} loja={loja} base={base} />
            ))}
          </Trilho>
        </Bloco>
      )}
    </>,
  )
})

// ── carrinho e finalização ─────────────────────────────────────────────────

app.post('/carrinho', async (c) => {
  const f = await c.req.parseBody()
  const id = campo(f.produto, 40)
  const base = c.get('base')
  const p = await c.env.DB.prepare(`SELECT id, slug FROM produtos WHERE ${VITRINE} AND id = ?`).bind(c.get('loja').id, id).first<{ id: string; slug: string }>()
  if (!p) return c.redirect(ir(base, '/carrinho'))
  const atual = lerCarrinho(c)
  if (f.remover) {
    gravarCarrinho(c, atual.filter((x) => x !== p.id))
    return c.redirect(ir(base, '/carrinho'))
  }
  if (!atual.includes(p.id)) gravarCarrinho(c, [...atual, p.id])
  return c.redirect(ir(base, f.ir === 'ficar' ? `/produto/${p.slug}?adicionado=1` : '/carrinho'))
})

async function produtosDoCarrinho(c: C): Promise<Produto[]> {
  const ids = lerCarrinho(c)
  if (!ids.length) return []
  const r = await c.env.DB.prepare(`SELECT * FROM produtos WHERE ${VITRINE} AND id IN (${ids.map(() => '?').join(',')})`)
    .bind(c.get('loja').id, ...ids)
    .all<Produto>()
  return r.results
}

type Contas = {
  normal: Calculo & { codigoInexistente: boolean }
  pix: (Calculo & { codigoInexistente: boolean }) | null
  /** Oferta do carrinho (order bump) e se a compradora marcou. */
  oferta: Oferta | null
  ofertaAceita: boolean
}

/** A conta do carrinho duas vezes quando a loja dá desconto no Pix: com e sem. */
async function contasDoCarrinho(c: C, produtos: Produto[], o: { cupom?: string; oferta?: string } = {}): Promise<Contas> {
  const loja = c.get('loja')
  const marcada = o.oferta || lerOferta(c)
  const oferta = produtos.length ? await ofertaDoCarrinho(c.env, loja.id, produtos, marcada) : null
  const ofertaAceita = !!oferta && oferta.produto.id === marcada
  const precos = [...produtos.map((p) => p.preco_centavos), ...(ofertaAceita ? [oferta!.preco] : [])]
  const cupom = o.cupom || lerCupom(c)
  const [normal, pix] = await Promise.all([
    contaDoCarrinho(c.env, loja, precos, { cupom }),
    loja.desconto_pix > 0 ? contaDoCarrinho(c.env, loja, precos, { cupom, comPix: true }) : null,
  ])
  return { normal, pix: pix && pix.total < normal.total ? pix : null, oferta, ofertaAceita }
}

/** A caixinha "Leve também": um clique e o produto entra no mesmo pagamento. */
function CaixaOferta({ c, oferta, aceita }: { c: C; oferta: Oferta; aceita: boolean }) {
  const base = c.get('base')
  const loja = c.get('loja')
  const p = oferta.produto
  const economia = p.preco_centavos - oferta.preco
  return (
    <form method="post" action={ir(base, '/carrinho/oferta')} class={`oferta${aceita ? ' oferta--marcada' : ''}`} id="oferta">
      <input type="hidden" name="produto" value={p.id} />
      <p class="oferta__selo">{economia > 0 ? `Oferta especial · economize ${reais(economia)}` : 'Aproveite e leve junto'}</p>
      <div class="oferta__corpo">
        <a href={ir(base, `/produto/${p.slug}`)} class="oferta__capa" tabindex={-1} aria-hidden="true">
          <CapaProduto produto={p} loja={loja} />
        </a>
        <div class="oferta__texto">
          <strong class="oferta__nome">{p.nome}</strong>
          {p.resumo && <p class="oferta__resumo">{p.resumo}</p>}
          <p class="oferta__preco">
            {economia > 0 && (
              <s>
                <span class="sr-only">de </span>
                {reais(p.preco_centavos)}
              </s>
            )}
            <strong>+ {reais(oferta.preco)}</strong>
          </p>
        </div>
      </div>
      <label class="oferta__marcar">
        <input type="checkbox" name="aceitar" value="1" checked={aceita} data-enviar-ao-mudar="" />
        <span>{aceita ? 'Adicionado ao seu pedido' : 'Sim, quero levar também'}</span>
      </label>
      <noscript>
        <button class="btn btn--secundario btn--pequeno">Atualizar o carrinho</button>
      </noscript>
    </form>
  )
}

function LinhasDaConta({ conta }: { conta: Calculo }) {
  return (
    <>
      {conta.linhas.length > 0 && (
        <p class="carrinho__linha">
          <span>Subtotal</span>
          <span>{reais(conta.subtotal)}</span>
        </p>
      )}
      {conta.linhas.map((l) => (
        <p class="carrinho__linha carrinho__linha--desconto">
          <span>{l.rotulo}</span>
          <span>−{reais(l.centavos)}</span>
        </p>
      ))}
    </>
  )
}

function TelaCarrinho({
  c,
  produtos,
  contas,
  erro,
  erroCupom,
  nome,
  email,
  pagamentosOk,
  cupomAtual,
}: {
  c: C
  produtos: Produto[]
  contas: Contas
  erro?: string
  erroCupom?: string
  nome?: string
  email?: string
  pagamentosOk: boolean
  /** Cupom gravado nesta mesma resposta (o cookie da requisição ainda é o velho). */
  cupomAtual?: string
}) {
  const base = c.get('base')
  const loja = c.get('loja')
  const conta = contas.normal
  const total = conta.total
  if (!produtos.length) {
    return (
      <Bloco>
        <div class="vazio">
          <span class="vazio__icone">
            <Icone d={ICONES.sacola} />
          </span>
          <h1>Seu carrinho está vazio</h1>
          <p>Escolha um material e ele aparece aqui.</p>
          <a class="btn" href={ir(base, '/produtos')}>
            Ver os produtos
          </a>
        </div>
      </Bloco>
    )
  }
  const podePagar = total === 0 || pagamentosOk
  const cupomDigitado = cupomAtual ?? lerCupom(c)
  const avisoCupom = erroCupom ?? (conta.codigoInexistente ? `Não existe cupom ${cupomDigitado} nesta loja.` : conta.avisoCupom)
  return (
    <Bloco>
      <h1 class="titulo-pagina">Carrinho</h1>
      <div class="carrinho">
        <div>
          <ul class="carrinho__itens">
            {produtos.map((p) => (
              <li>
                <a href={ir(base, `/produto/${p.slug}`)} class="carrinho__capa" tabindex={-1} aria-hidden="true">
                  <CapaProduto produto={p} loja={loja} />
                </a>
                <div class="carrinho__info">
                  <a href={ir(base, `/produto/${p.slug}`)}>{p.nome}</a>
                  <small>Arquivo digital</small>
                </div>
                <strong class="carrinho__preco">{p.preco_centavos === 0 ? 'Grátis' : reais(p.preco_centavos)}</strong>
                <form method="post" action={ir(base, '/carrinho')} class="carrinho__remover">
                  <input type="hidden" name="produto" value={p.id} />
                  <button name="remover" value="1" class="botao-icone" aria-label={`Tirar ${p.nome} do carrinho`} title="Tirar do carrinho">
                    <Icone d={ICONES.fechar} />
                  </button>
                </form>
              </li>
            ))}
          </ul>
          {contas.oferta && <CaixaOferta c={c} oferta={contas.oferta} aceita={contas.ofertaAceita} />}
          {conta.quase && (
            <AvisoLoja tipo="info">
              Falta {conta.quase.faltam === 1 ? '1 produto' : `${conta.quase.faltam} produtos`} para a promoção <strong>{nomeDaPromocao(conta.quase.promocao)}</strong>.{' '}
              <a href={ir(base, '/produtos')}>Ver produtos</a>
            </AvisoLoja>
          )}
          {contas.ofertaAceita && contas.oferta && (
            <p class="carrinho__linha">
              <span>{contas.oferta.produto.nome} (oferta)</span>
              <span>+{reais(contas.oferta.preco)}</span>
            </p>
          )}
          <LinhasDaConta conta={conta} />
          <p class="carrinho__total">
            <span>Total</span>
            <strong>{total === 0 ? 'Grátis' : reais(total)}</strong>
          </p>
          {contas.pix && (
            <p class="carrinho__pix">
              ou <strong>{reais(contas.pix.total)}</strong> pagando com Pix ({loja.desconto_pix}% de desconto)
            </p>
          )}
          {conta.subtotal > 0 && (
            <form method="post" action={ir(base, '/carrinho/cupom')} class="cupom">
              {cupomDigitado && !avisoCupom && conta.cupom ? (
                <p class="cupom__aplicado">
                  <span>
                    Cupom <strong>{conta.cupom.codigo}</strong> aplicado
                  </span>
                  <button name="remover" value="1" class="link-simples">
                    Tirar cupom
                  </button>
                </p>
              ) : (
                <>
                  <label for="cupom">Cupom de desconto</label>
                  <div class="cupom__linha">
                    <input id="cupom" name="cupom" value={erroCupom ? '' : cupomDigitado} maxlength={30} autocomplete="off" autocapitalize="characters" spellcheck={false} />
                    <button class="btn btn--secundario btn--pequeno">Aplicar</button>
                  </div>
                  {avisoCupom && (
                    <p class="cupom__erro" role="alert">
                      {avisoCupom}
                    </p>
                  )}
                </>
              )}
            </form>
          )}
        </div>

        <div class="carrinho__finalizar">
          {podePagar ? (
            <form
              method="post"
              action={ir(base, '/finalizar')}
              class="formulario"
              data-enviando={total === 0 ? 'Liberando…' : 'Indo para o pagamento…'}
              data-guardar-contato={loja.lembrete_pagamento ? ir(base, '/carrinho/contato') : undefined}
            >
              <h2>Para quem enviamos os arquivos?</h2>
              {erro && (
                <AvisoLoja tipo="erro" papel="alert">
                  {erro}
                </AvisoLoja>
              )}
              <label>
                <span>Seu nome</span>
                <input name="nome" value={nome ?? ''} required maxlength={80} autocomplete="name" />
              </label>
              <label>
                <span>E-mail</span>
                <input name="email" type="email" value={email ?? ''} required maxlength={200} autocomplete="email" autocapitalize="none" spellcheck={false} />
              </label>
              <label>
                <span>Confirme o e-mail</span>
                <input name="email2" type="email" required maxlength={200} autocomplete="off" autocapitalize="none" spellcheck={false} />
              </label>
              <p class="nota">
                O link dos arquivos chega neste e-mail. Confira com atenção.
                {loja.lembrete_pagamento ? ' Se a compra ficar pela metade, mandamos um lembrete.' : ''}
              </p>
              {total > 0 && contas.pix ? (
                <>
                  <button class="btn btn--comprar" name="pagar" value="pix">
                    Pagar com Pix · {reais(contas.pix.total)}
                  </button>
                  <button class="btn btn--secundario btn--largo" name="pagar" value="outros">
                    Cartão ou boleto · {reais(total)}
                  </button>
                </>
              ) : (
                <button class="btn btn--comprar">{total === 0 ? 'Receber meus arquivos' : 'Ir para o pagamento'}</button>
              )}
              {total > 0 && <p class="nota centro">Você paga no ambiente seguro do Mercado Pago{contas.pix ? '.' : ': Pix, cartão ou boleto.'}</p>}
              <p class="nota centro">
                Ao continuar, você concorda com os <a href={ir(base, '/termos-de-uso')}>termos de uso</a>.
              </p>
            </form>
          ) : (
            <div class="formulario">
              <h2>Pagamento indisponível</h2>
              <p>Esta loja ainda está ativando os pagamentos online.</p>
              {loja.whatsapp ? (
                <a class="btn btn--zap btn--comprar" href={linkWhatsapp(loja.whatsapp, `Oi! Quero comprar: ${produtos.map((p) => p.nome).join(', ')}`)} target="_blank" rel="noopener">
                  <IconeZap />
                  Comprar pelo WhatsApp
                </a>
              ) : (
                <a class="btn btn--comprar" href={ir(base, '/contato')}>
                  Falar com a loja
                </a>
              )}
              <a class="link-simples centro" href={ir(base, '/produtos')}>
                Continuar vendo os produtos
              </a>
            </div>
          )}
        </div>
      </div>
    </Bloco>
  )
}

app.get('/carrinho', async (c) => {
  const produtos = await produtosDoCarrinho(c)
  const [ok, contas] = await Promise.all([contaConectada(c.env, c.get('loja').id), contasDoCarrinho(c, produtos)])
  const eventos = produtos.length
    ? [{ ga: 'begin_checkout', meta: 'InitiateCheckout', valor: contas.normal.total, ids: produtos.map((p) => p.id), itens: produtos.map((p) => ({ id: p.id, nome: p.nome, preco: p.preco_centavos })) }]
    : undefined
  return pagina(c, { titulo: 'Carrinho', indexar: false, eventos }, <TelaCarrinho c={c} produtos={produtos} contas={contas} pagamentosOk={!!ok} />)
})

app.post('/carrinho/cupom', async (c) => {
  const f = await c.req.parseBody()
  const base = c.get('base')
  if (f.remover) {
    gravarCupom(c, '')
    return c.redirect(ir(base, '/carrinho'))
  }
  const codigo = codigoDeCupom(String(f.cupom ?? ''))
  if (!codigo) {
    gravarCupom(c, '')
    return c.redirect(ir(base, '/carrinho'))
  }
  // Cupom que não existe não fica guardado: a tela diz na hora e o campo volta vazio.
  const existe = await c.env.DB.prepare('SELECT 1 FROM cupons WHERE loja_id = ? AND codigo = ?').bind(c.get('loja').id, codigo).first()
  if (!existe) {
    const chave = `cupom:${c.get('loja').id}:${c.req.header('cf-connecting-ip') ?? ''}`
    await registrarTentativa(c.env, chave)
    const produtos = await produtosDoCarrinho(c)
    const [ok, contas] = await Promise.all([contaConectada(c.env, c.get('loja').id), contasDoCarrinho(c, produtos)])
    const muitas = (await tentativasRecentes(c.env, chave)) > 20
    return pagina(
      c,
      { titulo: 'Carrinho', indexar: false },
      <TelaCarrinho c={c} produtos={produtos} contas={contas} pagamentosOk={!!ok} erroCupom={muitas ? 'Muitas tentativas. Espere um pouco e tente de novo.' : `Não existe cupom ${codigo} nesta loja.`} />,
      422,
    )
  }
  gravarCupom(c, codigo)
  return c.redirect(ir(base, '/carrinho'))
})

app.post('/carrinho/oferta', async (c) => {
  const f = await c.req.parseBody()
  const id = campo(f.produto, 40)
  gravarOferta(c, f.aceitar && /^[0-9a-f-]{36}$/.test(id) ? id : '')
  return c.redirect(ir(c.get('base'), '/carrinho#oferta'))
})

// Recuperação de carrinho: o loja.js manda o e-mail assim que a compradora
// termina de digitar. Se ela não finalizar, o cron manda até dois lembretes
// (src/lib/recuperacao.ts). Sem JS, nada é guardado antes do clique em pagar.
app.post('/carrinho/contato', async (c) => {
  const loja = c.get('loja')
  c.header('Cache-Control', 'no-store')
  if (!loja.lembrete_pagamento) return c.body(null, 204)
  const f = await c.req.parseBody()
  const email = campo(f.email, 200).toLowerCase()
  const produtos = await produtosDoCarrinho(c)
  if (!emailValido(email) || !produtos.length) return c.body(null, 204)
  if (await excedeuPorIp(c, 'carrinho', 30, 60)) return c.body(null, 429)
  await contarPorIp(c, 'carrinho')
  const contas = await contasDoCarrinho(c, produtos)
  await guardarCarrinho(c.env, loja.id, {
    nome: campo(f.nome, 80),
    email,
    produtos: produtos.map((p) => p.id),
    cupom: lerCupom(c),
    oferta: contas.ofertaAceita ? contas.oferta!.produto.id : '',
    total: contas.pix?.total ?? contas.normal.total,
  })
  return c.body(null, 204)
})

// O botão "Voltar ao carrinho" do e-mail: devolve o carrinho como estava, com
// nome e e-mail já preenchidos.
app.get('/carrinho/voltar/:token', async (c) => {
  const loja = c.get('loja')
  const ca = await carrinhoPorToken(c.env, loja.id, c.req.param('token'))
  if (!ca) return c.redirect(ir(c.get('base'), '/carrinho'))
  if (ca.pedido_id) {
    // Já virou pedido: o lugar certo é a página dele.
    const p = await c.env.DB.prepare('SELECT token FROM pedidos WHERE id = ?').bind(ca.pedido_id).first<{ token: string }>()
    return c.redirect(ir(c.get('base'), p ? `/pedido/${p.token}` : '/carrinho'))
  }
  if (!ca.voltou_em) await c.env.DB.prepare('UPDATE carrinhos_abandonados SET voltou_em = ? WHERE id = ?').bind(new Date().toISOString(), ca.id).run()
  const ids = ca.produtos.split('.').filter((x) => /^[0-9a-f-]{36}$/.test(x))
  const juntos = [...new Set([...lerCarrinho(c), ...ids])].slice(0, 30)
  gravarCarrinho(c, juntos)
  if (ca.cupom) gravarCupom(c, ca.cupom)
  if (ca.oferta) gravarOferta(c, ca.oferta)
  // A tela usa os cookies desta mesma resposta: monta com os valores novos.
  const produtos = juntos.length
    ? (
        await c.env.DB.prepare(`SELECT * FROM produtos WHERE ${VITRINE} AND id IN (${juntos.map(() => '?').join(',')})`)
          .bind(loja.id, ...juntos)
          .all<Produto>()
      ).results
    : []
  const cupom = ca.cupom || lerCupom(c)
  const [ok, contas] = await Promise.all([contaConectada(c.env, loja.id), contasDoCarrinho(c, produtos, { cupom, oferta: ca.oferta })])
  return pagina(
    c,
    { titulo: 'Carrinho', indexar: false },
    <TelaCarrinho c={c} produtos={produtos} contas={contas} pagamentosOk={!!ok} nome={ca.cliente_nome} email={ca.cliente_email} cupomAtual={cupom} />,
  )
})

// "Não quero mais receber": o link do e-mail abre a confirmação (robô de
// antivírus que abre links não descadastra ninguém); o botão e o
// "cancelar inscrição" do Gmail (List-Unsubscribe-Post) fazem o POST.
async function emailDoDescadastro(c: C): Promise<string | null> {
  const loja = c.get('loja')
  const tipo = c.req.param('tipo')
  const token = c.req.param('token') ?? ''
  if (tipo === 'p') return (await pedidoPorToken(c.env, loja.id, token))?.cliente_email ?? null
  if (tipo === 'c') return (await carrinhoPorToken(c.env, loja.id, token))?.cliente_email ?? null
  return null
}

app.get('/descadastrar/:tipo/:token', async (c) => {
  const email = await emailDoDescadastro(c)
  if (!email) return naoEncontrado(c)
  return pagina(
    c,
    { titulo: 'Parar os lembretes', indexar: false },
    <Bloco>
      <div class="vazio">
        <h1>Parar os lembretes</h1>
        <p>
          {c.get('loja').nome} não vai mais mandar lembretes de compra nem pedido de avaliação para <strong>{email}</strong>. Os e-mails com os arquivos das suas compras continuam
          chegando.
        </p>
        <form method="post" data-enviando="Salvando…">
          <button class="btn">Não quero mais receber</button>
        </form>
      </div>
    </Bloco>,
  )
})

app.post('/descadastrar/:tipo/:token', async (c) => {
  const email = await emailDoDescadastro(c)
  if (!email) return naoEncontrado(c)
  await descadastrar(c.env, c.get('loja').id, email)
  return pagina(
    c,
    { titulo: 'Pronto', indexar: false },
    <Bloco>
      <div class="vazio">
        <h1>Pronto</h1>
        <p>Você não vai mais receber lembretes desta loja.</p>
        <a class="btn" href={ir(c.get('base'), '/produtos')}>
          Ver os produtos
        </a>
      </div>
    </Bloco>,
  )
})

app.post('/finalizar', async (c) => {
  const f = await c.req.parseBody()
  const nome = campo(f.nome, 80)
  const email = campo(f.email, 200).toLowerCase()
  const email2 = campo(f.email2, 200).toLowerCase()
  const produtos = await produtosDoCarrinho(c)
  const [ok, contas] = await Promise.all([contaConectada(c.env, c.get('loja').id), contasDoCarrinho(c, produtos)])
  const refazer = (erro: string) =>
    pagina(c, { titulo: 'Carrinho', indexar: false }, <TelaCarrinho c={c} produtos={produtos} contas={contas} erro={erro} nome={nome} email={email} pagamentosOk={!!ok} />, 422)

  if (nome.length < 2) return refazer('Escreva seu nome.')
  if (!emailValido(email)) return refazer('Esse e-mail parece errado.')
  if (email !== email2) return refazer('Os dois e-mails não são iguais. É por ele que os arquivos chegam.')
  // Cada pedido manda e-mail e abre cobrança: um robô não pode fazer isso sem parar.
  if (await excedeuPorIp(c, 'finalizar', 30, 60)) return refazer('Muitos pedidos seguidos. Espere alguns minutos e tente de novo.')
  await contarPorIp(c, 'finalizar')

  try {
    const { destino } = await criarPedido(c.env, c.get('loja'), produtos.map((p) => p.id), { nome, email }, origemVitrine(c), {
      cupom: lerCupom(c),
      comPix: f.pagar === 'pix',
      oferta: contas.ofertaAceita ? contas.oferta!.produto.id : null,
    })
    gravarCarrinho(c, [])
    gravarCupom(c, '')
    gravarOferta(c, '')
    return c.redirect(destino)
  } catch (e) {
    if (e instanceof ErroVenda) return refazer(e.message)
    registrar('erro', 'finalizar', { erro: e })
    return refazer('Não conseguimos abrir o pagamento agora. Tente de novo em instantes.')
  }
})

// ── pedido e downloads ─────────────────────────────────────────────────────

app.get('/pedido/:token', async (c) => {
  const loja = c.get('loja')
  const base = c.get('base')
  let pedido = await pedidoPorToken(c.env, loja.id, c.req.param('token'))
  if (!pedido) return naoEncontrado(c)

  // Voltou do checkout ou está esperando: pergunta ao Mercado Pago, sem martelar.
  if (pedido.status === 'pendente' && pedido.total_centavos > 0) {
    const pid = c.req.query('payment_id') ?? c.req.query('collection_id')
    const ultima = pedido.verificado_em ? Date.parse(pedido.verificado_em) : 0
    if ((pid && pid !== pedido.mp_pagamento_id) || Date.now() - ultima > 15_000) {
      try {
        pedido = await sincronizarPedido(c.env, pedido, pid)
      } catch (e) {
        registrar('erro', 'pedido', { contexto: 'sincronizar', erro: e })
      }
    }
  }
  const itens = await itensDoPedido(c.env, pedido.id)
  const kit = pedido.status === 'pago' ? await extrasDosItens(c.env, itens) : new Map<string, (ArquivoExtra & { baixados: number })[]>()
  const recente = Date.now() - Date.parse(pedido.criado_em) < 3 * 3_600_000
  const esperando = pedido.status === 'pendente'
  let paraAvaliar: typeof itens = []
  if (pedido.status === 'pago' && itens.some((i) => i.produto_id)) {
    const feitas = await c.env.DB.prepare(`SELECT item_id FROM avaliacoes WHERE item_id IN (${itens.map(() => '?').join(',')})`)
      .bind(...itens.map((i) => i.id))
      .all<{ item_id: string }>()
    const ja = new Set(feitas.results.map((f) => f.item_id))
    paraAvaliar = itens.filter((i) => i.produto_id && !ja.has(i.id))
  }

  return c.html(
    <Vitrine env={c.env} loja={loja} base={base} meta={{
        titulo: `Pedido nº ${pedido.numero}`,
        indexar: false,
        atualizar: esperando && recente ? 8 : undefined,
        // Compra paga há pouco: conta para o Analytics e o Pixel (uma vez, pelo nº do pedido).
        eventos:
          pedido.status === 'pago' && pedido.pago_em && Date.now() - Date.parse(pedido.pago_em) < 6 * 3_600_000
            ? [{ ga: 'purchase', meta: 'Purchase', valor: pedido.total_centavos, ids: itens.map((i) => i.produto_id ?? i.id), itens: itens.map((i) => ({ id: i.produto_id ?? i.id, nome: i.nome, preco: i.preco_centavos })), unico: pedido.id }]
            : undefined,
      }} carrinho={lerCarrinho(c).length}>
      <Bloco>
        <div class="pedido" data-situacao={esperando && recente ? ir(base, `/pedido/${pedido.token}/situacao`) : undefined}>
          {pedido.status === 'pago' && (
            <>
              <p class="selo-status selo-status--ok">Pagamento confirmado</p>
              <h1>Seus arquivos estão prontos, {pedido.cliente_nome.split(' ')[0]}</h1>
              <p class="pedido__texto">
                Guarde esta página nos favoritos: ela é o seu acesso aos arquivos. {pedido.email_enviado_em ? `Também mandamos o link para ${pedido.cliente_email}.` : ''}
              </p>
              <p class="pedido__zap">
                <a
                  class="btn btn--zap btn--pequeno"
                  href={`https://wa.me/?text=${encodeURIComponent(`Meus arquivos da ${loja.nome} (pedido nº ${pedido.numero}): ${urlDaLoja(c.env, loja)}/pedido/${pedido.token}`)}`}
                  target="_blank"
                  rel="noopener"
                >
                  <IconeZap />
                  Guardar o link no meu WhatsApp
                </a>
                <small>Abre o WhatsApp com o link pronto. Mande para você mesma e ache os arquivos quando precisar.</small>
              </p>
              <ul class="downloads">
                {itens.flatMap((i) => {
                  const extras = kit.get(i.id) ?? []
                  const restam = (feitos: number) => (i.limite_downloads != null ? ` · ${Math.max(0, i.limite_downloads - feitos)} de ${i.limite_downloads} downloads restantes` : '')
                  const linha = (o: { titulo: string; nome: string | null; feitos: number; href: string }) => {
                    const esgotou = i.limite_downloads != null && o.feitos >= i.limite_downloads
                    return (
                      <li>
                        <div>
                          <strong>{o.titulo}</strong>
                          <small>
                            {o.nome}
                            {restam(o.feitos)}
                          </small>
                        </div>
                        {esgotou ? (
                          <span class="nota">Limite atingido. Fale com a loja.</span>
                        ) : (
                          <a class="btn btn--pequeno" href={o.href} rel="nofollow" aria-label={`Baixar ${o.nome ?? o.titulo}`}>
                            <Icone d={ICONES.baixar} />
                            Baixar
                          </a>
                        )}
                      </li>
                    )
                  }
                  const total = extras.length + 1
                  return [
                    linha({ titulo: total > 1 ? `${i.nome} · arquivo 1 de ${total}` : i.nome, nome: i.arquivo_nome, feitos: i.downloads, href: ir(base, `/pedido/${pedido!.token}/baixar/${i.id}`) }),
                    ...extras.map((a, k) =>
                      linha({ titulo: `${i.nome} · arquivo ${k + 2} de ${total}`, nome: a.arquivo_nome, feitos: a.baixados, href: ir(base, `/pedido/${pedido!.token}/baixar/${i.id}/${a.id}`) }),
                    ),
                  ]
                })}
              </ul>
              {paraAvaliar.length > 0 && (
                <section class="avaliar" id="avaliar">
                  <h2>Conte o que achou</h2>
                  <p class="pedido__texto">Sua avaliação aparece na página do produto e ajuda outras pessoas a escolher.</p>
                  {c.req.query('avaliado') === '1' && (
                    <AvisoLoja tipo="ok" papel="status">
                      Obrigada pela avaliação!
                    </AvisoLoja>
                  )}
                  {paraAvaliar.map((i) => (
                    <form method="post" action={ir(base, `/pedido/${pedido!.token}/avaliar/${i.id}`)} class="formulario avaliar__form" data-enviando="Enviando…">
                      <fieldset>
                        <legend>{i.nome}</legend>
                        <div class="avaliar__notas">
                          {[5, 4, 3, 2, 1].map((n) => (
                            <label>
                              <input type="radio" name="nota" value={String(n)} required />
                              <span>
                                {'★'.repeat(n)} <small>{NOTAS[n]}</small>
                              </span>
                            </label>
                          ))}
                        </div>
                      </fieldset>
                      <label>
                        <span>Comentário (opcional)</span>
                        <textarea name="texto" rows={3} maxlength={1000} placeholder="Usei com a turma do 2º ano e…"></textarea>
                      </label>
                      <button class="btn btn--secundario">Enviar avaliação</button>
                    </form>
                  ))}
                </section>
              )}
              {paraAvaliar.length === 0 && c.req.query('avaliado') === '1' && (
                <AvisoLoja tipo="ok" papel="status">
                  Obrigada pela avaliação!
                </AvisoLoja>
              )}
            </>
          )}
          {esperando && (
            <>
              <p class="selo-status selo-status--alerta">Aguardando pagamento</p>
              <h1>Quase lá</h1>
              <p class="pedido__texto">
                {pedido.metodo === 'boleto'
                  ? 'Boleto leva até 3 dias úteis para compensar. Assim que cair, os arquivos aparecem aqui e chegam no seu e-mail.'
                  : 'Assim que o Mercado Pago confirmar, os arquivos aparecem aqui sozinhos e chegam no seu e-mail. Pix costuma levar segundos.'}
              </p>
              {pedido.mp_status === 'rejected' && (
                <AvisoLoja tipo="erro" papel="alert">
                  O pagamento foi recusado. Tente outro cartão ou pague com Pix.
                </AvisoLoja>
              )}
              {pedido.mp_preferencia_id && (
                <a class="btn btn--comprar" href={`https://www.mercadopago.com.br/checkout/v1/redirect?pref_id=${encodeURIComponent(pedido.mp_preferencia_id)}`}>
                  {pedido.mp_status === 'rejected' ? 'Tentar pagar de novo' : 'Ir para o pagamento'}
                </a>
              )}
              {recente ? (
                <p class="verificando" data-verificando aria-live="polite">
                  <span class="girando" aria-hidden="true"></span>
                  Verificando o pagamento…
                </p>
              ) : (
                <a class="btn btn--secundario btn--largo" href="">
                  Atualizar a página
                </a>
              )}
            </>
          )}
          {(pedido.status === 'reembolsado' || pedido.status === 'cancelado') && (
            <>
              <p class="selo-status selo-status--erro">{pedido.status === 'reembolsado' ? 'Pedido reembolsado' : 'Pedido cancelado'}</p>
              <h1>Este pedido não está mais ativo</h1>
              <p class="pedido__texto">Os arquivos deixaram de estar disponíveis. Dúvidas? Fale com a loja.</p>
            </>
          )}
          <dl class="pedido__dados">
            <dt>Pedido</dt>
            <dd>nº {pedido.numero}</dd>
            <dt>Data</dt>
            <dd>{dataHoraBR(pedido.criado_em)}</dd>
            {descontosDoPedido(pedido).map((l) => (
                <>
                  <dt>{l.rotulo}</dt>
                  <dd>−{reais(l.centavos)}</dd>
                </>
              ))}
            <dt>Total</dt>
            <dd>{pedido.total_centavos === 0 ? 'Grátis' : reais(pedido.total_centavos)}</dd>
          </dl>
          <p class="nota">
            Problema com o arquivo? <a href={ir(base, '/contato')}>Fale com a loja</a> informando o pedido nº {pedido.numero}.
          </p>
        </div>
      </Bloco>
    </Vitrine>,
  )
})

// A página do pedido pergunta aqui, de tempos em tempos, se o pagamento caiu.
// Mesma regra da página: consulta o Mercado Pago no máximo a cada 15 s.
app.get('/pedido/:token/situacao', async (c) => {
  let pedido = await pedidoPorToken(c.env, c.get('loja').id, c.req.param('token'))
  if (!pedido) return c.json({ status: null }, 404)
  if (pedido.status === 'pendente' && pedido.total_centavos > 0) {
    const ultima = pedido.verificado_em ? Date.parse(pedido.verificado_em) : 0
    if (Date.now() - ultima > 15_000) {
      try {
        pedido = await sincronizarPedido(c.env, pedido)
      } catch (e) {
        registrar('erro', 'pedido', { contexto: 'situacao', erro: e })
      }
    }
  }
  c.header('Cache-Control', 'no-store')
  return c.json({ status: pedido.status })
})

app.get('/pedido/:token/baixar/:item', async (c) => {
  if (c.req.method === 'HEAD') return c.body(null, 204) // antivírus e prévia de link não gastam download
  const loja = c.get('loja')
  const pedido = await pedidoPorToken(c.env, loja.id, c.req.param('token'))
  if (!pedido || pedido.status !== 'pago') return naoEncontrado(c)
  const item = await c.env.DB.prepare(
    `SELECT i.*, p.arquivo_key AS atual_key, p.arquivo_nome AS atual_nome
       FROM pedido_itens i LEFT JOIN produtos p ON p.id = i.produto_id
      WHERE i.id = ? AND i.pedido_id = ?`,
  )
    .bind(c.req.param('item'), pedido.id)
    .first<{ id: string; downloads: number; limite_downloads: number | null; arquivo_key: string | null; arquivo_nome: string | null; atual_key: string | null; atual_nome: string | null }>()
  if (!item) return naoEncontrado(c)
  if (item.limite_downloads != null && item.downloads >= item.limite_downloads) return limiteAtingido(c)
  // Vale o arquivo de agora (a lojista pode ter corrigido); se sumiu, o da compra.
  let key = item.atual_key ?? item.arquivo_key
  let nome = item.atual_key ? item.atual_nome : item.arquivo_nome
  let obj = key ? await c.env.ARQUIVOS.get(key) : null
  if (!obj && item.arquivo_key && item.arquivo_key !== key) {
    key = item.arquivo_key
    nome = item.arquivo_nome
    obj = await c.env.ARQUIVOS.get(key)
  }
  if (!obj) return telaMensagem(c, 'Arquivo indisponível', 'O arquivo não está disponível agora. Fale com a loja informando o número do pedido.', 404)

  // Só conta o download que de fato começou, e conta e confere o limite numa
  // operação só: dois cliques ao mesmo tempo não passam do limite.
  const conta = await c.env.DB.prepare(
    'UPDATE pedido_itens SET downloads = downloads + 1 WHERE id = ? AND (limite_downloads IS NULL OR downloads < limite_downloads)',
  )
    .bind(item.id)
    .run()
  if (!conta.meta.changes) {
    await obj.body.cancel()
    return limiteAtingido(c)
  }
  return respostaDeArquivo(c.env, loja, pedido, obj, key!, nome)
})

/**
 * Entrega o arquivo. PDF de loja com carimbo ligado sai com o nome, o e-mail e
 * o pedido da compradora no rodapé de cada página (src/lib/carimbo-pdf.ts);
 * se o carimbo não der certo por qualquer motivo, sai o original.
 */
async function respostaDeArquivo(env: Env, loja: Loja, pedido: Pedido, obj: R2ObjectBody, key: string, nome: string | null) {
  const arquivo = (nome ?? 'arquivo').replace(/["\\\r\n]/g, '')
  const ehPdf = /\.pdf$/i.test(arquivo) || obj.httpMetadata?.contentType === 'application/pdf'
  const carimbo =
    ehPdf && loja.carimbo_pdf
      ? await carimbarPdf(env.ARQUIVOS, key, obj.size, { nome: pedido.cliente_nome, email: pedido.cliente_email, pedido: pedido.numero, loja: loja.nome })
      : null
  return new Response(carimbo ? emSequencia(obj.body, carimbo) : obj.body, {
    headers: {
      'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream',
      'Content-Length': String(obj.size + (carimbo?.length ?? 0)),
      'Content-Disposition': `attachment; filename="${arquivo.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(arquivo)}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex',
    },
  })
}

/** Os arquivos a mais de cada item comprado, com quantas vezes cada um já foi baixado. */
async function extrasDosItens(env: Env, itens: PedidoItem[]): Promise<Map<string, (ArquivoExtra & { baixados: number })[]>> {
  const m = new Map<string, (ArquivoExtra & { baixados: number })[]>()
  const comProduto = itens.filter((i) => i.produto_id)
  if (!comProduto.length) return m
  const r = await env.DB.prepare(
    `SELECT a.*, i.id AS item_id, COALESCE(d.downloads, 0) AS baixados
       FROM pedido_itens i JOIN produto_arquivos a ON a.produto_id = i.produto_id
       LEFT JOIN downloads_extras d ON d.item_id = i.id AND d.arquivo_id = a.id
      WHERE i.id IN (${comProduto.map(() => '?').join(',')})
      ORDER BY a.ordem, a.criado_em`,
  )
    .bind(...comProduto.map((i) => i.id))
    .all<ArquivoExtra & { baixados: number; item_id: string }>()
  for (const a of r.results) m.set(a.item_id, [...(m.get(a.item_id) ?? []), a])
  return m
}

const NOTAS: Record<number, string> = { 5: 'Amei', 4: 'Gostei', 3: 'Razoável', 2: 'Não gostei', 1: 'Ruim' }

// Só quem comprou avalia: o link do pedido é a prova. Uma avaliação por item.
app.post('/pedido/:token/avaliar/:item', async (c) => {
  const loja = c.get('loja')
  const base = c.get('base')
  const pedido = await pedidoPorToken(c.env, loja.id, c.req.param('token'))
  if (!pedido || pedido.status !== 'pago') return naoEncontrado(c)
  const item = await c.env.DB.prepare('SELECT * FROM pedido_itens WHERE id = ? AND pedido_id = ?').bind(c.req.param('item'), pedido.id).first<PedidoItem>()
  if (!item?.produto_id) return naoEncontrado(c)
  const f = await c.req.parseBody()
  const nota = Math.round(Number(f.nota))
  if (!(nota >= 1 && nota <= 5)) return c.redirect(ir(base, `/pedido/${pedido.token}#avaliar`))
  const texto = campo(f.texto, 1000).replace(/\s+\n/g, '\n')
  await c.env.DB.prepare(
    `INSERT INTO avaliacoes (id, loja_id, produto_id, item_id, nome, nota, texto, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (item_id) DO NOTHING`,
  )
    .bind(gerarId(), loja.id, item.produto_id, item.id, nomePublico(pedido.cliente_nome), nota, texto, new Date().toISOString())
    .run()
  return c.redirect(ir(base, `/pedido/${pedido.token}?avaliado=1#avaliar`))
})

// Arquivo a mais de um kit. O limite de downloads vale para cada arquivo.
app.get('/pedido/:token/baixar/:item/:arquivo', async (c) => {
  if (c.req.method === 'HEAD') return c.body(null, 204) // antivírus e prévia de link não gastam download
  const loja = c.get('loja')
  const pedido = await pedidoPorToken(c.env, loja.id, c.req.param('token'))
  if (!pedido || pedido.status !== 'pago') return naoEncontrado(c)
  const item = await c.env.DB.prepare('SELECT * FROM pedido_itens WHERE id = ? AND pedido_id = ?').bind(c.req.param('item'), pedido.id).first<PedidoItem>()
  if (!item?.produto_id) return naoEncontrado(c)
  const a = await c.env.DB.prepare('SELECT * FROM produto_arquivos WHERE id = ? AND produto_id = ?').bind(c.req.param('arquivo'), item.produto_id).first<ArquivoExtra>()
  if (!a) return naoEncontrado(c)
  const obj = await c.env.ARQUIVOS.get(a.arquivo_key)
  if (!obj) return telaMensagem(c, 'Arquivo indisponível', 'O arquivo não está disponível agora. Fale com a loja informando o número do pedido.', 404)
  // Conta e confere o limite numa operação só, como no arquivo principal.
  const conta = await c.env.DB.prepare(
    `INSERT INTO downloads_extras (item_id, arquivo_id, downloads) VALUES (?1, ?2, 1)
       ON CONFLICT (item_id, arquivo_id) DO UPDATE SET downloads = downloads + 1 WHERE ?3 IS NULL OR downloads < ?3`,
  )
    .bind(item.id, a.id, item.limite_downloads)
    .run()
  if (!conta.meta.changes) {
    await obj.body.cancel()
    return limiteAtingido(c)
  }
  return respostaDeArquivo(c.env, loja, pedido, obj, a.arquivo_key, a.arquivo_nome)
})

// ── meus pedidos (sem senha: o link vai para o e-mail) ─────────────────────

function TelaMeusPedidos({ msg }: { c?: C; msg?: { tipo: 'ok' | 'erro'; texto: string } }) {
  return (
    <Bloco>
      <div class="estreito">
        <h1 class="titulo-pagina">Meus pedidos</h1>
        <p class="lead">Comprou aqui e perdeu o e-mail com os arquivos? Escreva o e-mail usado na compra e mandamos os links de novo.</p>
        {msg && (
          <AvisoLoja tipo={msg.tipo} papel={msg.tipo === 'erro' ? 'alert' : 'status'}>
            {msg.texto}
          </AvisoLoja>
        )}
        <form method="post" class="formulario" data-enviando="Enviando…">
          <label>
            <span>E-mail da compra</span>
            <input name="email" type="email" required maxlength={200} autocomplete="email" autocapitalize="none" spellcheck={false} />
          </label>
          <button class="btn btn--largo">Enviar meus links</button>
        </form>
      </div>
    </Bloco>
  )
}

app.get('/meus-pedidos', (c) => pagina(c, { titulo: 'Meus pedidos', indexar: false, secao: '/meus-pedidos' }, <TelaMeusPedidos c={c} />))

app.post('/meus-pedidos', async (c) => {
  const loja = c.get('loja')
  const email = campo((await c.req.parseBody()).email, 200).toLowerCase()
  if (!emailValido(email)) return pagina(c, { titulo: 'Meus pedidos', indexar: false }, <TelaMeusPedidos c={c} msg={{ tipo: 'erro', texto: 'E-mail inválido.' }} />, 422)
  if (!c.env.RESEND_API_KEY) {
    return pagina(
      c,
      { titulo: 'Meus pedidos', indexar: false },
      <TelaMeusPedidos c={c} msg={{ tipo: 'erro', texto: 'O envio automático está indisponível. Fale com a loja pela página de contato.' }} />,
    )
  }
  const chave = `meus:${loja.id}:${email}`
  if ((await tentativasRecentes(c.env, chave)) < 3) {
    await registrarTentativa(c.env, chave)
    const r = await c.env.DB.prepare(`SELECT * FROM pedidos WHERE loja_id = ? AND cliente_email = ? AND status = 'pago' ORDER BY criado_em DESC LIMIT 20`)
      .bind(loja.id, email)
      .all<Pedido>()
    if (r.results.length) {
      const url = urlDaLoja(c.env, loja)
      await enviarEmail(c.env, {
        para: email,
        nomeRemetente: loja.nome,
        responderPara: loja.email_contato || undefined,
        assunto: `Seus pedidos na ${loja.nome}`,
        html: moldeEmail({
          cor: loja.cor_marca,
          titulo: 'Seus arquivos',
          paragrafos: r.results.map(
            (p) => `<a href="${escaparHtml(`${url}/pedido/${p.token}`)}">Pedido nº ${p.numero}</a> · ${dataHoraBR(p.criado_em)} · ${reais(p.total_centavos)}`,
          ),
          rodape: `${escaparHtml(loja.nome)} · Você recebeu este e-mail porque pediu os links na loja.`,
        }),
      })
    }
  }
  return pagina(
    c,
    { titulo: 'Meus pedidos', indexar: false },
    <TelaMeusPedidos c={c} msg={{ tipo: 'ok', texto: 'Se houver compras com esse e-mail, os links chegam em alguns minutos. Confira o spam.' }} />,
  )
})

// ── páginas institucionais ─────────────────────────────────────────────────

const INSTITUCIONAIS: Record<string, { titulo: string; corpo: (l: Loja, base: string) => any }> = {
  'politica-de-privacidade': { titulo: 'Política de privacidade', corpo: (l, b) => <Privacidade l={l} base={b} /> },
  'politica-de-reembolso': { titulo: 'Política de reembolso', corpo: (l, b) => <Reembolso l={l} base={b} /> },
  'termos-de-uso': { titulo: 'Termos de uso', corpo: (l, b) => <Termos l={l} base={b} /> },
  contato: { titulo: 'Contato', corpo: (l, b) => <Contato l={l} base={b} /> },
}

// ── páginas criadas pela lojista ───────────────────────────────────────────

/** Linha "[banners]" no texto da página marca onde entram os banners dela. */
const MARCA_BANNERS = /^\s*\[banners\]\s*$/im

app.get('/pagina/:slug', async (c) => {
  const l = c.get('loja')
  const base = c.get('base')
  const pg = await c.env.DB.prepare('SELECT * FROM paginas WHERE loja_id = ? AND slug = ? AND publicada = 1').bind(l.id, c.req.param('slug')).first<Pagina>()
  if (!pg) return naoEncontrado(c)
  const { pagina: bs } = await bannersDe(c, ['pagina'], pg.id)
  const partes = pg.conteudo.split(MARCA_BANNERS)
  const antes = partes[0] ?? ''
  const depois = partes.length > 1 ? partes.slice(1).join('\n\n') : null
  return pagina(
    c,
    { titulo: pg.titulo, descricao: resumir(pg.conteudo.replace(MARCA_BANNERS, '')), canonica: absoluta(c, `/pagina/${pg.slug}`), secao: `/pagina/${pg.slug}` },
    <Bloco>
      <article class="texto">
        <h1>{pg.titulo}</h1>
        <TextoRico texto={antes} />
        {depois === null ? (
          <GradeBanners banners={bs} base={base} />
        ) : (
          <>
            <GradeBanners banners={bs} base={base} />
            <TextoRico texto={depois} />
          </>
        )}
      </article>
    </Bloco>,
  )
})

app.get('/sobre', (c) => {
  const l = c.get('loja')
  if (!l.sobre.trim()) return naoEncontrado(c)
  return pagina(
    c,
    { titulo: `Sobre a ${l.nome}`, descricao: resumir(l.sobre), canonica: absoluta(c, '/sobre'), secao: '/sobre' },
    <Bloco>
      <article class="texto">
        <h1>Sobre a {l.nome}</h1>
        <TextoRico texto={l.sobre} />
        <h2>Como funciona a compra</h2>
        <p>
          Você escolhe o material, paga por Pix, cartão ou boleto, e recebe o arquivo na hora em que o pagamento é confirmado. Não tem frete, porque não tem entrega
          física.
        </p>
        <p>
          <a href={ir(c.get('base'), '/contato')}>Fale com a gente</a>
        </p>
      </article>
    </Bloco>,
  )
})

app.get('/:pagina{politica-de-privacidade|politica-de-reembolso|termos-de-uso|contato}', (c) => {
  const p = INSTITUCIONAIS[c.req.param('pagina')]!
  const l = c.get('loja')
  return pagina(
    c,
    { titulo: p.titulo, canonica: absoluta(c, `/${c.req.param('pagina')}`), secao: `/${c.req.param('pagina')}` },
    <Bloco>
      <article class="texto">
        <h1>{p.titulo}</h1>
        {p.corpo(l, c.get('base'))}
      </article>
    </Bloco>,
  )
})

// ── para o Google ──────────────────────────────────────────────────────────

app.get('/robots.txt', (c) => {
  const s = situacao(c.get('loja'))
  const corpo = s.noAr
    ? `User-agent: *\nDisallow: /carrinho\nDisallow: /pedido/\nDisallow: /meus-pedidos\nSitemap: ${absoluta(c, '/sitemap.xml')}\n`
    : 'User-agent: *\nDisallow: /\n'
  return c.text(corpo)
})

app.get('/sitemap.xml', async (c) => {
  const loja = c.get('loja')
  const [ps, cats, pgs] = await Promise.all([
    c.env.DB.prepare(`SELECT slug, atualizado_em FROM produtos WHERE ${VITRINE}`).bind(loja.id).all<{ slug: string; atualizado_em: string }>(),
    categorias(c),
    c.env.DB.prepare('SELECT slug, atualizada_em FROM paginas WHERE loja_id = ? AND publicada = 1').bind(loja.id).all<{ slug: string; atualizada_em: string }>(),
  ])
  const urls = [
    { loc: absoluta(c, '/'), mod: loja.atualizada_em },
    { loc: absoluta(c, '/produtos') },
    ...cats.map((k) => ({ loc: absoluta(c, `/categoria/${k.slug}`) })),
    ...ps.results.map((p) => ({ loc: absoluta(c, `/produto/${p.slug}`), mod: p.atualizado_em })),
    ...(loja.sobre ? [{ loc: absoluta(c, '/sobre') }] : []),
    ...pgs.results.map((x) => ({ loc: absoluta(c, `/pagina/${x.slug}`), mod: x.atualizada_em })),
    { loc: absoluta(c, '/contato') },
  ]
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `<url><loc>${escaparHtml(u.loc)}</loc>${u.mod ? `<lastmod>${u.mod.slice(0, 10)}</lastmod>` : ''}</url>`)
    .join('\n')}\n</urlset>`
  return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8' })
})

/** Recado de página inteira, com saída para os produtos. */
function telaMensagem(c: C, titulo: string, texto: string, status: number) {
  const base = c.get('base')
  return pagina(
    c,
    { titulo, indexar: false },
    <Bloco>
      <div class="vazio">
        <h1>{titulo}</h1>
        <p>{texto}</p>
        <div class="vazio__botoes">
          <a class="btn" href={ir(base, '/produtos')}>
            Ver os produtos
          </a>
          <a class="btn btn--secundario" href={ir(base, '/contato')}>
            Falar com a loja
          </a>
        </div>
      </div>
    </Bloco>,
    status,
  )
}

function naoEncontrado(c: C) {
  return telaMensagem(c, 'Página não encontrada', 'O endereço pode ter mudado ou o produto saiu da loja.', 404)
}

function limiteAtingido(c: C) {
  return telaMensagem(c, 'Limite de downloads atingido', 'Este arquivo já foi baixado o número de vezes permitido. Fale com a loja informando o número do pedido.', 403)
}

app.notFound(async (c) => {
  // Endereço do site antigo da loja (ex.: /produtos/?produto=...): leva para o novo.
  const loja = c.get('loja')
  if (loja && (c.req.method === 'GET' || c.req.method === 'HEAD')) {
    try {
      const para = await destinoAntigo(c.env, loja.id, new URL(c.req.url))
      if (para) return c.redirect(`${c.get('base')}${para}`, 301)
    } catch (e) {
      registrar('erro', 'redirecionamento', { erro: e })
    }
  }
  return naoEncontrado(c as C)
})

export default app
