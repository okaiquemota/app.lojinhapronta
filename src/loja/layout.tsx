import type { Child, PropsWithChildren } from 'hono/jsx'
import { raw } from 'hono/html'
import type { Banner, Env, Loja, Produto } from '../tipos'
import { linkWhatsapp, lista, reais } from '../lib/formato'
import { urlImagem } from '../lib/lojas'
import { urlEstatico } from '../estaticos'
import { cssDoTema, temaDaLoja, urlFontes } from '../lib/tema'

export type Meta = {
  titulo: string
  descricao?: string
  imagem?: string
  canonica?: string
  indexar?: boolean
  jsonld?: object
  /** Sem JS, recarrega a página sozinha a cada N segundos (pedido esperando o Pix). */
  atualizar?: number
  /** Eventos de medição desta página (Google Analytics e Meta Pixel), disparados pelo loja.js. */
  eventos?: EventoMedicao[]
  /** Item do menu aceso: '/', '/produtos', '/sobre', '/contato', '/meus-pedidos'. */
  secao?: string
}

/**
 * Um evento de medição. `ga` e `meta` são os nomes padrão de cada um
 * (view_item/ViewContent, begin_checkout/InitiateCheckout, purchase/Purchase).
 * `unico` impede que recarregar a página conte a compra duas vezes.
 */
export type EventoMedicao = { ga: string; meta: string; valor: number; ids: string[]; itens?: { id: string; nome: string; preco: number }[]; unico?: string }

/** Link interno da vitrine, respeitando o modo (subdomínio ou /loja/<slug>). */
export const ir = (base: string, caminho: string) => (caminho === '/' ? base || '/' : `${base}${caminho}`)

function Icone({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" class="ic">
      <path d={d} />
    </svg>
  )
}

const ICONES = {
  busca: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-3.6-3.6',
  sacola: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2',
  check: 'M4 12l5 5L20 6',
  cartao: 'M3 7h18v10H3zM3 11h18',
  baixar: 'M12 4v10m0 0l-4-4m4 4l4-4M5 19h14',
  seguir: 'M9 18l6-6-6-6',
  fechar: 'M6 6l12 12M18 6L6 18',
  alerta: 'M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01',
  ok: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 12l3 3 5-6',
  email: 'M3 6h18v12H3zM3 7l9 6 9-6',
  externo: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  pessoa: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  abaixo: 'M6 9l6 6 6-6',
  anterior: 'M15 18l-6-6 6-6',
  carrinho: 'M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h9.2a1 1 0 0 0 1-.8L20 8H6.2M10 20h.01M17 20h.01',
  categoria: 'M4 5h6v6H4zM14 5h6v6h-6zM4 15h6v6H4zM14 15h6v6h-6z',
  impressora: 'M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-2M7 14h10v6H7z',
  cadeado: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  instagram: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM17.5 6.5h.01',
}

const ZAP_PATH =
  'M16 3a13 13 0 0 0-11.2 19.6L3 29l6.6-1.7A13 13 0 1 0 16 3zm0 23.6c-2 0-4-.5-5.7-1.6l-.4-.2-3.9 1 1-3.8-.3-.4A10.6 10.6 0 1 1 16 26.6zm5.8-7.9c-.3-.2-1.9-.9-2.2-1-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.2-.7.1a8.7 8.7 0 0 1-4.3-3.8c-.3-.5.3-.5.9-1.6.1-.2 0-.4 0-.5l-1-2.4c-.3-.6-.5-.5-.7-.5h-.6a1.2 1.2 0 0 0-.9.4 3.6 3.6 0 0 0-1.1 2.7 6.3 6.3 0 0 0 1.3 3.3 14.4 14.4 0 0 0 5.5 4.9c2 .9 2.8.9 3.9.8a3.3 3.3 0 0 0 2.1-1.5 2.7 2.7 0 0 0 .2-1.5c0-.2-.3-.3-.5-.4z'

/** Ícone do WhatsApp (marca deles), para botões. */
export function IconeZap() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" class="ic ic--cheio">
      <path d={ZAP_PATH} />
    </svg>
  )
}

/** As cores e o tema da loja, escritos no <head>: todo o resto do visual sai deles. */
export function CoresDaLoja({ loja }: { loja: Loja }) {
  const fontes = urlFontes(temaDaLoja(loja))
  return (
    <>
      {fontes && <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin="anonymous" />}
      {fontes && <link rel="stylesheet" href={fontes} />}
      <style>{raw(cssDoTema(loja))}</style>
    </>
  )
}

/** Ícone da aba: o quadrado que a lojista subiu, senão a logo, senão o da plataforma. */
export function IconeDaLoja({ loja }: { loja: Loja }) {
  const icone = loja.icone_key ?? loja.logo_key
  return (
    <>
      <link rel="icon" href={icone ? urlImagem(icone) : urlEstatico('favicon-loja.svg')} />
      {loja.icone_key && <link rel="apple-touch-icon" href={urlImagem(loja.icone_key)} />}
    </>
  )
}

export type LinkPagina = { titulo: string; slug: string; no_menu: number; no_rodape: number }

export function Vitrine(
  p: PropsWithChildren<{ env: Env; loja: Loja; base: string; meta: Meta; carrinho: number; categorias?: { nome: string; slug: string }[]; paginas?: LinkPagina[] }>,
) {
  const { loja, base, meta } = p
  const tema = temaDaLoja(loja)
  const paginas = p.paginas ?? []
  const titulo = meta.titulo === loja.nome ? loja.nome : `${meta.titulo} · ${loja.nome}`
  const zap = loja.whatsapp ? linkWhatsapp(loja.whatsapp, `Oi! Vim pela loja ${loja.nome} e queria tirar uma dúvida.`) : ''
  const temSobre = loja.sobre.trim().length > 0
  const ga4 = loja.ga4 && /^G-[A-Z0-9]+$/.test(loja.ga4) ? loja.ga4 : null
  const cats = p.categorias ?? []
  const pixel = loja.meta_pixel && /^\d{10,20}$/.test(loja.meta_pixel) ? loja.meta_pixel : null
  const eventos = (ga4 || pixel) && meta.eventos?.length ? JSON.stringify(meta.eventos) : undefined
  const menu = [
    { caminho: '/', texto: 'Início' },
    { caminho: '/produtos', texto: 'Produtos' },
  ]
  const menuFim = [
    ...paginas.filter((x) => x.no_menu).map((x) => ({ caminho: `/pagina/${x.slug}`, texto: x.titulo })),
    ...(temSobre ? [{ caminho: '/sobre', texto: 'Sobre' }] : []),
    { caminho: '/contato', texto: 'Contato' },
  ]
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>{titulo}</title>
          {meta.descricao && <meta name="description" content={meta.descricao} />}
          {meta.indexar === false && <meta name="robots" content="noindex" />}
          {meta.atualizar ? (
            <noscript>
              <meta http-equiv="refresh" content={String(meta.atualizar)} />
            </noscript>
          ) : null}
          {meta.canonica && <link rel="canonical" href={meta.canonica} />}
          <meta name="theme-color" content={tema.cabecalho === 'cor' ? loja.cor_marca : '#ffffff'} />
          <meta property="og:type" content="website" />
          <meta property="og:locale" content="pt_BR" />
          <meta property="og:site_name" content={loja.nome} />
          <meta property="og:title" content={meta.titulo} />
          {meta.descricao && <meta property="og:description" content={meta.descricao} />}
          {meta.imagem && <meta property="og:image" content={meta.imagem} />}
          {meta.canonica && <meta property="og:url" content={meta.canonica} />}
          <meta name="twitter:card" content={meta.imagem ? 'summary_large_image' : 'summary'} />
          <IconeDaLoja loja={loja} />
          <link rel="stylesheet" href={urlEstatico('loja.css')} />
          <CoresDaLoja loja={loja} />
          {meta.jsonld && <script type="application/ld+json">{raw(JSON.stringify(meta.jsonld).replace(/</g, '\\u003c'))}</script>}
          {ga4 && <script async src={`https://www.googletagmanager.com/gtag/js?id=${ga4}`}></script>}
          <script src={urlEstatico('loja.js')} defer></script>
        </head>
        <body data-cabecalho={tema.cabecalho} data-rodape={tema.rodape} data-ga4={ga4 ?? undefined} data-pixel={pixel ?? undefined} data-eventos={eventos}>
          <a class="pular" href="#conteudo">
            Pular para o conteúdo
          </a>
          {loja.aviso && (
            <div class="faixa-aviso">
              {loja.aviso_link ? <a href={loja.aviso_link.startsWith('/') ? ir(base, loja.aviso_link) : loja.aviso_link}>{loja.aviso}</a> : <span>{loja.aviso}</span>}
            </div>
          )}
          <header class="cabecalho">
            <div class="cabecalho__topo envelope">
              <a class={`cabecalho__marca${loja.logo_key ? ' cabecalho__marca--logo' : ''}`} href={ir(base, '/')}>
                {loja.logo_key ? <img src={urlImagem(loja.logo_key)} alt={loja.nome} /> : <span>{loja.nome}</span>}
              </a>
              <form class="busca" role="search" method="get" action={ir(base, '/produtos')}>
                <input type="search" name="q" placeholder="Buscar na loja" aria-label="Buscar na loja" autocomplete="off" enterkeyhint="search" />
                <button type="submit" class="busca__botao" aria-label="Buscar">
                  <Icone d={ICONES.busca} />
                </button>
              </form>
              <div class="cabecalho__acoes">
                <a class="cabecalho__compras" href={ir(base, '/meus-pedidos')} aria-current={meta.secao === '/meus-pedidos' ? 'page' : undefined}>
                  <Icone d={ICONES.pessoa} />
                  <span>Minhas compras</span>
                </a>
                <a class="cabecalho__sacola" href={ir(base, '/carrinho')} aria-label={p.carrinho ? `Carrinho, ${p.carrinho} ${p.carrinho === 1 ? 'item' : 'itens'}` : 'Carrinho vazio'}>
                  <Icone d={ICONES.sacola} />
                  {p.carrinho > 0 && (
                    <span class="contador" aria-hidden="true">
                      {p.carrinho}
                    </span>
                  )}
                </a>
              </div>
            </div>
            <nav class="cabecalho__menu" aria-label="Loja">
              <ul class="envelope">
                {menu.map((m) => (
                  <li>
                    <a href={ir(base, m.caminho)} aria-current={meta.secao === m.caminho ? 'page' : undefined}>
                      {m.texto}
                    </a>
                  </li>
                ))}
                {cats.length > 0 && (
                  <li class="menu-categorias">
                    <details data-menu>
                      <summary>
                        Categorias
                        <Icone d={ICONES.abaixo} />
                      </summary>
                      <ul class="menu-categorias__lista">
                        {cats.map((k) => (
                          <li>
                            <a href={ir(base, `/categoria/${k.slug}`)}>{k.nome}</a>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                )}
                {menuFim.map((m) => (
                  <li>
                    <a href={ir(base, m.caminho)} aria-current={meta.secao === m.caminho ? 'page' : undefined}>
                      {m.texto}
                    </a>
                  </li>
                ))}
                {zap && (
                  <li>
                    <a class="cabecalho__zap" href={linkWhatsapp(loja.whatsapp, `Oi! Vim pela loja ${loja.nome} e queria fazer um pedido.`)} target="_blank" rel="noopener">
                      Compre pelo WhatsApp
                    </a>
                  </li>
                )}
              </ul>
            </nav>
          </header>

          <main class="miolo envelope" id="conteudo" tabindex={-1}>
            {p.children}
          </main>

          <footer class="rodape">
            <div class="envelope rodape__colunas">
              <div class="rodape__loja">
                <a class="rodape__nome" href={ir(base, '/')}>
                  {loja.logo_key ? <img src={urlImagem(loja.logo_key)} alt={loja.nome} loading="lazy" /> : loja.nome}
                </a>
                {loja.descricao && <p>{loja.descricao}</p>}
              </div>
              <nav aria-label="Navegação">
                <h2>Navegação</h2>
                <ul>
                  <li>
                    <a href={ir(base, '/produtos')}>Todos os produtos</a>
                  </li>
                  {temSobre && (
                    <li>
                      <a href={ir(base, '/sobre')}>Sobre</a>
                    </li>
                  )}
                  {paginas
                    .filter((x) => x.no_rodape)
                    .map((x) => (
                      <li>
                        <a href={ir(base, `/pagina/${x.slug}`)}>{x.titulo}</a>
                      </li>
                    ))}
                  <li>
                    <a href={ir(base, '/meus-pedidos')}>Minhas compras</a>
                  </li>
                  {zap && (
                    <li>
                      <a href={zap} target="_blank" rel="noopener">
                        Compre pelo WhatsApp
                      </a>
                    </li>
                  )}
                </ul>
              </nav>
              <nav aria-label="Atendimento">
                <h2>Atendimento</h2>
                <ul>
                  <li>
                    <a href={ir(base, '/contato')}>Contato</a>
                  </li>
                  {loja.instagram && (
                    <li>
                      <a href={`https://instagram.com/${loja.instagram}`} target="_blank" rel="noopener">
                        Instagram
                      </a>
                    </li>
                  )}
                  {loja.email_contato && (
                    <li>
                      <a href={`mailto:${loja.email_contato}`}>E-mail</a>
                    </li>
                  )}
                  {zap && (
                    <li>
                      <a href={zap} target="_blank" rel="noopener">
                        WhatsApp
                      </a>
                    </li>
                  )}
                </ul>
              </nav>
              <nav aria-label="Informações">
                <h2>Informações</h2>
                <ul>
                  <li>
                    <a href={ir(base, '/termos-de-uso')}>Termos de uso</a>
                  </li>
                  <li>
                    <a href={ir(base, '/politica-de-privacidade')}>Política de privacidade</a>
                  </li>
                  <li>
                    <a href={ir(base, '/politica-de-reembolso')}>Política de reembolso</a>
                  </li>
                </ul>
              </nav>
            </div>
            <div class="rodape__base envelope">
              <span>
                © {new Date().getUTCFullYear()} {loja.nome}
                {loja.documento ? ` · ${loja.documento}` : ''}. Pagamento via <strong>Mercado Pago</strong>.
              </span>
              <a href={`${p.env.SITE_URL}/?utm_source=loja&utm_medium=rodape&utm_campaign=${loja.slug}`} class="rodape__credito">
                Loja criada com <strong>Lojinha Pronta</strong>
              </a>
            </div>
          </footer>

          {zap && (
            <a class="zap" href={zap} target="_blank" rel="noopener" aria-label="Falar com a loja pelo WhatsApp">
              <svg viewBox="0 0 32 32" aria-hidden="true">
                <path d={ZAP_PATH} />
              </svg>
            </a>
          )}
        </body>
      </html>
    </>
  )
}

export function CapaProduto({ produto, grande }: { produto: Produto; loja?: Loja; grande?: boolean }) {
  const capa = lista(produto.imagens)[0]
  if (capa) return <img src={urlImagem(capa)} alt={produto.nome} loading={grande ? 'eager' : 'lazy'} />
  // Sem foto: uma "folha" desenhada com as cores da loja, em vez de buraco cinza.
  return (
    <span class="capa-vazia" aria-hidden="true">
      <span class="capa-vazia__folha">
        <span></span>
        <span></span>
        <span></span>
        <em>{produto.nome.slice(0, 40)}</em>
      </span>
    </span>
  )
}

export function CartaoProduto({ produto, loja, base }: { produto: Produto; loja: Loja; base: string }) {
  return (
    <li class="produto">
      <a href={ir(base, `/produto/${produto.slug}`)}>
        <span class="produto__capa">
          <CapaProduto produto={produto} loja={loja} />
          {produto.preco_de_centavos && produto.preco_de_centavos > produto.preco_centavos ? <span class="selo">Oferta</span> : null}
        </span>
        <span class="produto__info">
          <Preco produto={produto} />
          <span class="produto__nome">{produto.nome}</span>
          <span class="produto__entrega">
            <Icone d={ICONES.check} />
            Download na hora
          </span>
        </span>
      </a>
    </li>
  )
}

/** "R$ 9,90" com os centavos pequenos e no alto, como etiqueta de loja. */
function Valor({ centavos }: { centavos: number }) {
  const texto = reais(centavos)
  const m = /^(.*),(\d{2})$/.exec(texto)
  if (!m) return <>{texto}</>
  return (
    <>
      <span aria-hidden="true">
        {m[1]}
        <sup>{m[2]}</sup>
      </span>
      <span class="sr-only">{texto}</span>
    </>
  )
}

export function Preco({ produto, grande }: { produto: Produto; grande?: boolean }) {
  const de = produto.preco_de_centavos && produto.preco_de_centavos > produto.preco_centavos ? produto.preco_de_centavos : null
  return (
    <span class={`preco${grande ? ' preco--grande' : ''}`}>
      <strong>{produto.preco_centavos === 0 ? 'Grátis' : grande ? reais(produto.preco_centavos) : <Valor centavos={produto.preco_centavos} />}</strong>
      {de && (
        <s>
          <span class="sr-only">de </span>
          {reais(de)}
        </s>
      )}
    </span>
  )
}

/** Fileira de produtos que rola para o lado, com setas no topo do bloco. */
export function Trilho({ id, children }: PropsWithChildren<{ id: string }>) {
  return (
    <ul class="trilho" id={id} data-trilho>
      {children}
    </ul>
  )
}

export function SetasTrilho({ alvo }: { alvo: string }) {
  return (
    <span class="setas" data-setas={alvo} hidden>
      <button type="button" class="seta" data-seta="-1" aria-controls={alvo} aria-label="Voltar">
        <Icone d={ICONES.anterior} />
      </button>
      <button type="button" class="seta" data-seta="1" aria-controls={alvo} aria-label="Avançar">
        <Icone d={ICONES.seguir} />
      </button>
    </span>
  )
}

/** Link de banner: caminho da loja (/produtos) ou endereço https. Vazio = sem link. */
export function linkDoBanner(base: string, link: string): string {
  if (!link) return ''
  return link.startsWith('/') ? ir(base, link) : link
}

/** Uma imagem de banner, com a versão de celular quando houver. */
export function ImagemBanner({ b, base, prioridade }: { b: Banner; base: string; prioridade?: boolean }) {
  const img = (
    <picture>
      {b.imagem_celular_key && <source media="(max-width: 639px)" srcset={urlImagem(b.imagem_celular_key)} />}
      <img
        src={urlImagem(b.imagem_key)}
        alt={b.texto}
        loading={prioridade ? undefined : 'lazy'}
        fetchpriority={prioridade ? 'high' : undefined}
        decoding="async"
      />
    </picture>
  )
  const link = linkDoBanner(base, b.link)
  const externo = /^https?:/.test(link)
  return link ? (
    <a class="banner-img" href={link} target={externo ? '_blank' : undefined} rel={externo ? 'noopener' : undefined}>
      {img}
    </a>
  ) : (
    <div class="banner-img">{img}</div>
  )
}

/** Carrossel do topo. Um banner só vira imagem simples; com vários, o loja.js passa sozinho. */
export function Carrossel({ banners, base }: { banners: Banner[]; base: string }) {
  if (banners.length === 1) return <ImagemBanner b={banners[0]!} base={base} prioridade />
  return (
    <section class="carrossel" aria-roledescription="carrossel" aria-label="Destaques" data-carrossel>
      <ul class="carrossel__trilho" data-carrossel-trilho>
        {banners.map((b, i) => (
          <li aria-roledescription="slide" aria-label={`${i + 1} de ${banners.length}`}>
            <ImagemBanner b={b} base={base} prioridade={i === 0} />
          </li>
        ))}
      </ul>
      <button type="button" class="carrossel__seta carrossel__seta--voltar" data-carrossel-ir="-1" aria-label="Banner anterior" hidden>
        <Icone d={ICONES.anterior} />
      </button>
      <button type="button" class="carrossel__seta carrossel__seta--avancar" data-carrossel-ir="1" aria-label="Próximo banner" hidden>
        <Icone d={ICONES.seguir} />
      </button>
      <div class="carrossel__pontos" data-carrossel-pontos hidden>
        {banners.map((_, i) => (
          <button type="button" data-carrossel-ponto={String(i)} aria-label={`Ver o banner ${i + 1}`} aria-current={i === 0 ? 'true' : 'false'}></button>
        ))}
      </div>
    </section>
  )
}

/** Banners lado a lado: um ocupa a largura toda; dois, três ou quatro dividem a linha. */
export function GradeBanners({ banners, base }: { banners: Banner[]; base: string }) {
  if (!banners.length) return null
  return (
    <ul class="banners-grade" data-n={String(Math.min(banners.length, 6))}>
      {banners.map((b) => (
        <li>
          <ImagemBanner b={b} base={base} />
        </li>
      ))}
    </ul>
  )
}

/** Os três passos da compra, no pé da página inicial. */
export function ComoFunciona() {
  const passos = [
    { icone: ICONES.carrinho, titulo: 'Você compra', texto: 'Pagamento seguro por Pix, cartão ou boleto, pelo Mercado Pago.' },
    { icone: ICONES.email, titulo: 'Recebe na hora', texto: 'O link para baixar é liberado assim que o pagamento é aprovado e chega no seu e-mail.' },
    { icone: ICONES.impressora, titulo: 'Imprime e usa', texto: 'Abra no celular ou no computador e imprima quantas vezes precisar.' },
  ]
  return (
    <ol class="passos">
      {passos.map((x, i) => (
        <li>
          <span class="passos__icone">
            <Icone d={x.icone} />
          </span>
          <strong>
            {i + 1}. {x.titulo}
          </strong>
          <span>{x.texto}</span>
        </li>
      ))}
    </ol>
  )
}

export function Bloco(p: PropsWithChildren<{ titulo?: Child; class?: string; acao?: Child; id?: string }>) {
  return (
    <section class={`bloco ${p.class ?? ''}`} id={p.id}>
      {p.titulo && (
        <header class="bloco__topo">
          <h2>{p.titulo}</h2>
          {p.acao}
        </header>
      )}
      {p.children}
    </section>
  )
}

/** Aviso dentro da vitrine (erro, sucesso, informação). */
export function AvisoLoja(p: PropsWithChildren<{ tipo?: 'ok' | 'erro' | 'info'; papel?: 'alert' | 'status' }>) {
  const tipo = p.tipo ?? 'info'
  return (
    <div class={`aviso aviso--${tipo}`} role={p.papel}>
      <Icone d={tipo === 'ok' ? ICONES.ok : tipo === 'erro' ? ICONES.alerta : ICONES.info} />
      <div>{p.children}</div>
    </div>
  )
}

/** Estrelas da nota (visual); o número vai escrito para o leitor de tela. */
export function Estrelas({ nota, rotulo }: { nota: number; rotulo?: string }) {
  const n = Math.max(0, Math.min(5, Math.round(nota)))
  return (
    <span class="estrelas" role="img" aria-label={rotulo ?? `Nota ${n} de 5`}>
      <span aria-hidden="true">{'★'.repeat(n)}</span>
      <span aria-hidden="true" class="estrelas__vazias">
        {'★'.repeat(5 - n)}
      </span>
    </span>
  )
}

export { ICONES, Icone }
