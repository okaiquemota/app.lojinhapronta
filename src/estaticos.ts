/**
 * CSS, JS e ícones servidos pelo próprio Worker, embutidos no build.
 *
 * São poucos arquivos pequenos; embutir dispensa o upload separado de "assets"
 * e deixa o deploy num passo só.
 *
 * tokens.css (a escala de tipo, espaço, raio e cor) vai na frente de cada
 * folha de estilo: um pedido só, e as três superfícies falam a mesma língua.
 *
 * A versão de cada arquivo é um resumo do conteúdo, calculado quando o Worker
 * sobe. O link sai com ?v=<versão>; pedido com a versão certa pode ficar um ano
 * em cache, porque qualquer mudança no arquivo muda o endereço.
 */
import tokensCss from '../public/_lp/tokens.css'
import plataformaCss from '../public/_lp/plataforma.css'
import plataformaJs from '../public/_lp/plataforma.js.txt'
// Visual do painel da lojista (só vale dentro de .corpo-painel), depois de plataforma.css.
import painelCss from '../public/_lp/painel.css'
import lojaCss from '../public/_lp/loja.css'
import lojaJs from '../public/_lp/loja.js.txt'
import favicon from '../public/_lp/favicon.svg'
// Moldura do iPhone 17 Pro prata, a mesma dos posts do Instagram (vem do site okaiquemota.com.br), por cima das telas da apresentação.
import iphoneSvg from '../public/_lp/iphone.svg'
import iphoneTelaSvg from '../public/_lp/iphone-tela.svg'
import faviconLoja from '../public/_lp/favicon-loja.svg'
import siteCss from '../public/_lp/site.css'
import siteJs from '../public/_lp/site.js.txt'
import ogPng from '../public/_lp/og.png'
import iconePng from '../public/_lp/icone-180.png'
// A Loja do Kiwi no celular, para a apresentação (recorte do print da vitrine).
import kiwiInicioWebp from '../public/_lp/kiwi-inicio.webp'
import kiwiProdutoWebp from '../public/_lp/kiwi-produto.webp'
// As fontes da casa servidas daqui, não do Google: painel e apresentação não
// esperam domínio de fora antes de aparecer. Instrument Sans no texto e na
// interface; Bricolage Grotesque nos títulos. Variáveis (um arquivo cobre
// todos os pesos), só latim. Licença OFL em fontes/.
import instrumentSans from '../public/_lp/fontes/instrument-sans.woff2'
import bricolage from '../public/_lp/fontes/bricolage-grotesque.woff2'

const CSS = 'text/css; charset=utf-8'
const JS = 'text/javascript; charset=utf-8'
const SVG = 'image/svg+xml'
const PNG = 'image/png'
const WEBP = 'image/webp'
const WOFF2 = 'font/woff2'

/** Arquivo, família e faixa de pesos de cada fonte da casa. */
const ARQ_FONTES: Record<string, { corpo: ArrayBuffer; familia: string; pesos: string }> = {
  'instrument-sans.woff2': { corpo: instrumentSans, familia: 'Instrument Sans', pesos: '400 700' },
  'bricolage-grotesque.woff2': { corpo: bricolage, familia: 'Bricolage Grotesque', pesos: '500 800' },
}

const FONTES: Record<string, { corpo: string | ArrayBuffer; tipo: string }> = {
  ...Object.fromEntries(Object.entries(ARQ_FONTES).map(([nome, f]) => [nome, { corpo: f.corpo, tipo: WOFF2 }])),
  'plataforma.css': { corpo: `${fontesCss()}\n${tokensCss}\n${plataformaCss}\n${painelCss}`, tipo: CSS },
  'plataforma.js': { corpo: plataformaJs, tipo: JS },
  'loja.css': { corpo: `${tokensCss}\n${lojaCss}`, tipo: CSS },
  'loja.js': { corpo: lojaJs, tipo: JS },
  'site.css': { corpo: `${fontesCss()}\n${tokensCss}\n${siteCss}`, tipo: CSS },
  'site.js': { corpo: siteJs, tipo: JS },
  'favicon.svg': { corpo: favicon, tipo: SVG },
  'favicon-loja.svg': { corpo: faviconLoja, tipo: SVG },
  'iphone.svg': { corpo: iphoneSvg, tipo: SVG },
  'iphone-tela.svg': { corpo: iphoneTelaSvg, tipo: SVG },
  'og.png': { corpo: ogPng, tipo: PNG },
  'icone-180.png': { corpo: iconePng, tipo: PNG },
  'kiwi-inicio.webp': { corpo: kiwiInicioWebp, tipo: WEBP },
  'kiwi-produto.webp': { corpo: kiwiProdutoWebp, tipo: WEBP },
}

/** FNV-1a de 32 bits: rápido, síncrono e bom o bastante para versão de cache. */
function resumo(conteudo: string | ArrayBuffer): string {
  let h = 0x811c9dc5
  if (typeof conteudo === 'string') {
    for (let i = 0; i < conteudo.length; i++) {
      h ^= conteudo.charCodeAt(i)
      h = Math.imul(h, 0x01000193)
    }
  } else {
    for (const b of new Uint8Array(conteudo)) {
      h ^= b
      h = Math.imul(h, 0x01000193)
    }
  }
  return (h >>> 0).toString(36)
}

/** @font-face das fontes da casa apontando para os arquivos daqui, já com a versão no endereço. */
function fontesCss(): string {
  return Object.entries(ARQ_FONTES)
    .map(([nome, { corpo, familia, pesos }]) => {
      return `@font-face{font-family:'${familia}';font-style:normal;font-weight:${pesos};font-display:swap;src:url(/_lp/${nome}?v=${resumo(corpo)}) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}`
    })
    .join('\n')
}

const ARQUIVOS = Object.fromEntries(Object.entries(FONTES).map(([nome, a]) => [nome, { ...a, versao: resumo(a.corpo) }]))

/** Endereço de um arquivo estático, já com a versão: `/_lp/loja.css?v=1x2y3z`. */
export function urlEstatico(nome: keyof typeof FONTES & string): string {
  const a = ARQUIVOS[nome]
  return a ? `/_lp/${nome}?v=${a.versao}` : `/_lp/${nome}`
}

export function servirEstatico(nome: string, versao?: string | null): Response {
  const a = ARQUIVOS[nome]
  if (!a) return new Response('Não encontrado', { status: 404 })
  return new Response(a.corpo, {
    headers: {
      'Content-Type': a.tipo,
      // Versão certa: o conteúdo daquele endereço nunca muda. Sem versão (ou
      // uma antiga, de página em cache), guarda pouco.
      'Cache-Control': versao === a.versao ? 'public, max-age=31536000, immutable' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
