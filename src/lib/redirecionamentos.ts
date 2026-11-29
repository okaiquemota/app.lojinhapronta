/**
 * Endereços antigos de lojas que vieram de outro site. A vitrine só consulta
 * quando nenhuma rota atende (app.notFound), e responde 301 para o novo.
 */
import type { Env } from '../tipos'

// Parâmetros que redes sociais e anúncios penduram no link: não mudam a página.
const RASTREIO = /^(utm_.+|fbclid|gclid|igshid|mc_cid|mc_eid|_ga|srsltid)$/i

/**
 * Caminho + consulta, sem os parâmetros de rastreio e em ordem, para o mesmo
 * link antigo bater com ou sem "?fbclid=..." do Instagram. A mesma função
 * gera a chave na importação e na busca.
 */
export function chaveRedirecionamento(caminho: string, consulta = ''): string {
  const p = new URLSearchParams(consulta)
  const pares = [...p].filter(([k]) => !RASTREIO.test(k)).sort(([a], [b]) => a.localeCompare(b))
  const q = new URLSearchParams(pares).toString()
  const c = caminho.replace(/\/index\.html$/i, '/') || '/'
  return q ? `${c}?${q}` : c
}

/**
 * Destino do endereço antigo, ou null. Procura o endereço com a consulta e,
 * se não achar, só o caminho: /produtos/?produto=um-que-saiu cai no destino de
 * /produtos/. Só caminhos internos (nada de //outro.site).
 */
export async function destinoAntigo(env: Env, lojaId: string, url: URL): Promise<string | null> {
  const de = chaveRedirecionamento(url.pathname, url.search)
  const soCaminho = chaveRedirecionamento(url.pathname)
  const r = await env.DB.prepare('SELECT para FROM redirecionamentos WHERE loja_id = ? AND de IN (?, ?) ORDER BY length(de) DESC LIMIT 1')
    .bind(lojaId, de, soCaminho)
    .first<{ para: string }>()
  if (!r || !r.para.startsWith('/') || r.para.startsWith('//')) return null
  return r.para
}
