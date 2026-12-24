/**
 * Lojinha Pronta — um Worker só para a plataforma inteira.
 *
 *   app.lojinhapronta.com.br        painel, cadastro, assinatura, avisos do MP
 *   <loja>.lojinhapronta.com.br     vitrine da loja
 *   dominiodaloja.com.br            vitrine da loja (domínio próprio)
 *   …/loja/<slug>/…                 vitrine pelo caminho, enquanto não há DNS
 *   …/i/<loja>/<arquivo>            imagens públicas, em qualquer endereço
 *   …/_lp/<arquivo>                 CSS, JS e ícones, em qualquer endereço
 */
import { Hono } from 'hono'
import type { Env } from './tipos'
import publico from './plataforma/publico'
import painel from './plataforma/painel'
import admin from './plataforma/admin'
import webhooks from './webhooks'
import vitrine from './loja'
import { resolverHost } from './lib/dominio'
import { servirImagem } from './lib/arquivos'
import { servirEstatico } from './estaticos'
import { renovarTokensVencendo } from './lib/conta-mp'
import { reconciliarPendentes, reenviarEntregas } from './lib/pedidos'
import { lembrarPagamentos, pedirAvaliacoes } from './lib/lembretes'
import { lembrarCarrinhos } from './lib/recuperacao'
import { reconciliarAssinaturas } from './lib/assinaturas'
import { usarApiDeTeste } from './lib/mercadopago'
import { usarStripeDeTeste } from './lib/stripe'
import { usarCloudflareDeTeste } from './lib/cloudflare'
import { revisarDominios } from './lib/dominio-proprio'
import { cabecalhosPlataforma } from './lib/cabecalhos'
import { PaginaErro } from './plataforma/layout'
import { etapa, registrar, registroDeRequisicao, type VarsRegistro } from './lib/registro'

const plataforma = new Hono<{ Bindings: Env; Variables: VarsRegistro }>()

plataforma.use('*', registroDeRequisicao)
plataforma.use('*', cabecalhosPlataforma)

// Formulário enviado de outro site não age em nome de quem está logado.
plataforma.use('*', async (c, next) => {
  if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !c.req.path.startsWith('/webhooks/')) {
    const origem = c.req.header('origin')
    if (origem && origem !== new URL(c.req.url).origin) return c.text('Origem não permitida', 403)
  }
  await next()
})

plataforma.route('/', publico)
plataforma.route('/painel', painel)
plataforma.route('/admin', admin)
plataforma.route('/webhooks', webhooks)
plataforma.notFound((c) =>
  c.html(<PaginaErro titulo="Página não encontrada" texto="O endereço pode ter mudado ou o item foi excluído." />, 404),
)
plataforma.onError((e, c) => {
  const codigo = c.get('codigo')
  registrar('erro', 'erro_plataforma', { codigo, metodo: c.req.method, caminho: new URL(c.req.url).pathname, erro: e })
  return c.html(<PaginaErro titulo="Algo deu errado" texto="O erro foi do nosso lado. Tente de novo em instantes." codigo={codigo} />, 500)
})

vitrine.onError((e, c) => {
  registrar('erro', 'erro_vitrine', { metodo: c.req.method, caminho: new URL(c.req.url).pathname, loja: c.req.header('x-lp-slug') ?? c.req.header('x-lp-dominio'), erro: e })
  return c.text('Algo deu errado do nosso lado. Tente de novo em instantes.', 500)
})

/** Repassa a requisição para a vitrine dizendo qual loja e qual prefixo de link. */
function paraVitrine(req: Request, caminho: string, alvo: { slug?: string; dominio?: string; base: string }, env: Env, ctx: ExecutionContext) {
  const url = new URL(req.url)
  url.pathname = caminho || '/'
  const headers = new Headers(req.headers)
  for (const h of ['x-lp-slug', 'x-lp-dominio', 'x-lp-base']) headers.delete(h)
  if (alvo.slug) headers.set('x-lp-slug', alvo.slug)
  if (alvo.dominio) headers.set('x-lp-dominio', alvo.dominio)
  headers.set('x-lp-base', alvo.base)
  return vitrine.fetch(new Request(url, { method: req.method, headers, body: req.body, redirect: 'manual' }), env, ctx)
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    usarApiDeTeste(env.MP_API_TESTE)
    usarStripeDeTeste(env.STRIPE_API_TESTE)
    usarCloudflareDeTeste(env.CF_API_TESTE)
    const url = new URL(req.url)

    if (url.pathname.startsWith('/_lp/')) return servirEstatico(url.pathname.slice(5), url.searchParams.get('v'))
    if (url.pathname.startsWith('/i/')) return servirImagem(env, url.pathname.slice(3), req)

    // Domínio principal: www vai para a raiz; a raiz mostra a apresentação, e o
    // resto (cadastro, entrar, painel) mora em app., onde fica a sessão.
    const host = url.hostname.toLowerCase()
    const raiz = env.DOMINIO_RAIZ.toLowerCase()
    if (host === `www.${raiz}`) return Response.redirect(`https://${raiz}${url.pathname}${url.search}`, 301)
    if (host === raiz && url.pathname === '/robots.txt') {
      return new Response(`User-agent: *\nAllow: /\n\nSitemap: https://${raiz}/sitemap.xml\n`, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
    }
    if (host === raiz && url.pathname === '/sitemap.xml') {
      const paginas = [`https://${raiz}/`, `${env.APP_URL}/termos`, `${env.APP_URL}/privacidade`]
      const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${paginas.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`
      return new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
    }
    if (host === raiz && url.pathname !== '/') return Response.redirect(`${env.APP_URL}${url.pathname}${url.search}`, 301)

    const alvo = resolverHost(url.hostname, env)
    if (alvo) {
      // A vitrine num subdomínio não tem painel: /painel ali é página de loja.
      return paraVitrine(req, url.pathname, alvo, env, ctx)
    }

    const m = url.pathname.match(/^\/loja\/([a-z0-9-]{3,40})(\/.*)?$/)
    if (m) {
      const slug = m[1]!
      // Com os subdomínios ligados, o endereço antigo leva ao novo.
      if (env.SUBDOMINIOS_ATIVOS === 'sim' && req.method === 'GET') {
        return Response.redirect(`https://${slug}.${env.DOMINIO_RAIZ}${m[2] ?? '/'}${url.search}`, 301)
      }
      return paraVitrine(req, m[2] ?? '/', { slug, base: `/loja/${slug}` }, env, ctx)
    }

    return plataforma.fetch(req, env, ctx)
  },

  // Roda de hora em hora. A conferência de pedidos e os lembretes de carrinho
  // e de pagamento rodam sempre; a faxina, os tokens e as assinaturas, uma vez por dia
  // (às 6h UTC), e os domínios às 7h UTC.
  async scheduled(evento: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    usarApiDeTeste(env.MP_API_TESTE)
    usarStripeDeTeste(env.STRIPE_API_TESTE)
    usarCloudflareDeTeste(env.CF_API_TESTE)
    ctx.waitUntil(
      (async () => {
        // Cada tarefa roda isolada (etapa): uma que falha não impede as outras.
        const inicio = Date.now()
        const hora = new Date(evento.scheduledTime).getUTCHours()
        const r: Record<string, unknown> = { hora }
        r.pedidos_pagos_achados = await etapa('reconciliar_pendentes', () => reconciliarPendentes(env))
        r.entregas_reenviadas = await etapa('reenviar_entregas', () => reenviarEntregas(env))
        r.lembretes_pagamento = await etapa('lembrar_pagamentos', () => lembrarPagamentos(env))
        r.lembretes_carrinho = await etapa('lembrar_carrinhos', () => lembrarCarrinhos(env))
        // Pedido de avaliação das 13h às 16h UTC (10h às 13h em Brasília): e-mail de
        // manhã, não de madrugada, em lotes pequenos.
        if (hora >= 13 && hora <= 16) r.pedidos_de_avaliacao = await etapa('pedir_avaliacoes', () => pedirAvaliacoes(env))
        if (hora === 6) {
          const agora = new Date().toISOString()
          r.faxina = await etapa('faxina', async () => {
            await env.DB.batch([
              env.DB.prepare('DELETE FROM sessoes WHERE expira_em < ?').bind(agora),
              env.DB.prepare('DELETE FROM redefinicoes_senha WHERE expira_em < ?').bind(agora),
              env.DB.prepare('DELETE FROM tentativas_login WHERE criado_em < ?').bind(new Date(Date.now() - 86_400_000).toISOString()),
              env.DB.prepare('DELETE FROM avisos_mp WHERE criado_em < ?').bind(new Date(Date.now() - 90 * 86_400_000).toISOString()),
              // Carrinho que não virou compra: o e-mail não fica guardado para sempre.
              env.DB.prepare('DELETE FROM carrinhos_abandonados WHERE pedido_id IS NULL AND atualizado_em < ?').bind(new Date(Date.now() - 90 * 86_400_000).toISOString()),
            ])
            return 'ok'
          })
          r.tokens_renovados = await etapa('renovar_tokens_mp', () => renovarTokensVencendo(env))
          r.assinaturas_conferidas = await etapa('reconciliar_assinaturas', () => reconciliarAssinaturas(env))
        }
        // Uma hora depois, para não dividir com a faxina o limite de chamadas da rodada.
        if (hora === 7) {
          const dominios = await etapa('revisar_dominios', () => revisarDominios(env))
          r.dominios_ativados = dominios?.ativados ?? null
          r.dominios_caidos = dominios?.caidos ?? null
          r.dominios_removidos = dominios?.removidos ?? null
        }
        // null = a etapa falhou (o erro já foi registrado em cron_falhou).
        const falhas = Object.entries(r).filter(([, v]) => v === null).map(([k]) => k)
        registrar(falhas.length ? 'aviso' : 'info', 'cron', { ...r, falhas: falhas.length ? falhas : undefined, ms: Date.now() - inicio })
      })(),
    )
  },
} satisfies ExportedHandler<Env>
