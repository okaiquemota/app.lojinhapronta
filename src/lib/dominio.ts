import type { AlvoLoja, Env, Loja } from '../tipos'
import { slugificar } from './formato'

/**
 * Subdomínios que não podem virar loja: são da plataforma, de e-mail, ou
 * confundiriam a compradora ("suporte.lojinhapronta.com.br" parecendo oficial).
 */
const RESERVADOS = new Set(
  `app www www2 api admin administrador painel dashboard loja lojas store shop
   mail email smtp imap pop ftp webmail cpanel ns ns1 ns2 dns mx
   blog ajuda help suporte support status cdn static assets img imagens arquivos
   docs doc dev teste test staging homolog beta demo exemplo
   lojinha lojinhapronta pronta oficial conta minhaconta login entrar cadastro sair
   checkout pagamento pagamentos pagar mercadopago pix boleto financeiro
   root sistema site sites contato termos privacidade seguranca security
   google facebook instagram whatsapp`.split(/\s+/).filter(Boolean),
)

export function slugValido(slug: string): string | null {
  if (slug.length < 3) return 'Use pelo menos 3 letras.'
  if (slug.length > 40) return 'Use no máximo 40 caracteres.'
  if (!/^[a-z0-9-]+$/.test(slug)) return 'Só letras sem acento, números e hífen.'
  if (slug.startsWith('-') || slug.endsWith('-')) return 'Não pode começar nem terminar com hífen.'
  if (slug.includes('--')) return 'Não use dois hífens seguidos.'
  if (RESERVADOS.has(slug)) return 'Esse endereço é reservado. Escolha outro.'
  return null
}

/**
 * Endereço tirado do nome da loja, para quem não escolheu um no cadastro.
 * Sempre devolve um endereço válido: nome curto, só com símbolos ou reservado
 * ganha "loja-" na frente. `n` > 1 acrescenta "-n" (para quando já tem dona).
 */
export function slugDoNome(nome: string, n = 1): string {
  const sufixo = n > 1 ? `-${n}` : ''
  const caber = (s: string) => s.slice(0, 40 - sufixo.length).replace(/-+$/g, '')
  let base = slugificar(nome, 40)
  if (slugValido(base)) base = slugificar(`loja-${base}`, 40)
  if (slugValido(base)) base = 'minha-loja'
  return caber(base) + sufixo
}

/**
 * Decide, pelo endereço, se a requisição é da plataforma ou de uma loja.
 *
 *   app.lojinhapronta.com.br      → plataforma
 *   kiwi.lojinhapronta.com.br     → loja "kiwi"
 *   kiwi.localhost:8787           → loja "kiwi" (desenvolvimento)
 *   *.workers.dev, localhost      → plataforma (as lojas abrem em /loja/<slug>)
 *   qualquer outro domínio        → loja com domínio próprio
 */
export function resolverHost(hostname: string, env: Env): AlvoLoja | null {
  const h = hostname.toLowerCase().replace(/\.$/, '')
  const raiz = env.DOMINIO_RAIZ.toLowerCase()

  if (h === raiz || h === `www.${raiz}` || h === `app.${raiz}`) return null
  if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.workers.dev')) return null

  if (h.endsWith(`.${raiz}`)) {
    const sub = h.slice(0, -(raiz.length + 1))
    if (sub.includes('.')) return null
    return { slug: sub, base: '' }
  }
  if (h.endsWith('.localhost')) {
    return { slug: h.slice(0, -'.localhost'.length).split('.').pop()!, base: '' }
  }
  return { dominio: h, base: '' }
}

type LojaEndereco = Pick<Loja, 'slug' | 'dominio'> & { dominio_status?: Loja['dominio_status'] }

/** O domínio próprio só vira o endereço da loja depois de pronto (apontado e com certificado). */
function dominioNoAr(loja: LojaEndereco): string | null {
  return loja.dominio && loja.dominio_status === 'ativo' ? loja.dominio : null
}

/** Endereço público da loja, para mostrar no painel e mandar em e-mail. */
export function urlDaLoja(env: Env, loja: LojaEndereco): string {
  const d = dominioNoAr(loja)
  if (d) return `https://${d}`
  if (env.SUBDOMINIOS_ATIVOS === 'sim') return `https://${loja.slug}.${env.DOMINIO_RAIZ}`
  return `${env.APP_URL}/loja/${loja.slug}`
}

/** Como o endereço aparece escrito (sem https://). */
export function enderecoVisivel(env: Env, loja: LojaEndereco): string {
  const d = dominioNoAr(loja)
  if (d) return d
  return `${loja.slug}.${env.DOMINIO_RAIZ}`
}

// Segundo nível usado no Brasil e em alguns vizinhos: "lojadaana.com.br" é a
// raiz do domínio, não um subdomínio de "com.br".
const SEGUNDO_NIVEL = new Set(
  `com.br net.br org.br art.br blog.br app.br dev.br eco.br eng.br ind.br inf.br tec.br pro.br adv.br arq.br med.br psi.br
   esp.br etc.br log.br rec.br srv.br tur.br tv.br wiki.br emp.br edu.br
   com.pt co.uk com.ar com.mx com.co`.split(/\s+/).filter(Boolean),
)

/** "lojadaana.com.br" → true; "www.lojadaana.com.br" → false. */
export function ehRaizDoDominio(d: string): boolean {
  const partes = d.split('.')
  if (partes.length === 2) return true
  return partes.length === 3 && SEGUNDO_NIVEL.has(partes.slice(1).join('.'))
}

/**
 * Limpa o que a lojista digitou e devolve o domínio a cadastrar, ou o erro.
 * A raiz (lojadaana.com.br) vira www.lojadaana.com.br: a raiz não aceita
 * CNAME na maioria dos provedores (Registro.br incluso), o www aceita.
 *
 * `semWww`: a lojista escolheu a raiz e diz que o DNS dela aceita CNAME na
 * raiz (Cloudflare, ou provedor com ALIAS/ANAME). Aí lojadaana.com.br e
 * www.lojadaana.com.br viram lojadaana.com.br; subdomínio (loja.ana.com.br)
 * fica como está.
 */
export function normalizarDominio(
  entrada: string,
  env: Pick<Env, 'DOMINIO_RAIZ'>,
  opcoes: { semWww?: boolean } = {},
): { dominio: string } | { erro: string } {
  let d = entrada.trim().toLowerCase()
  d = d.replace(/^[a-z]+:\/\//, '').replace(/[/?#].*$/, '').replace(/:\d+$/, '').replace(/\.$/, '')
  if (!d) return { erro: 'Digite o domínio, por exemplo www.sualoja.com.br.' }
  if (d.length > 253) return { erro: 'Esse domínio é comprido demais.' }
  if (/^[\d.]+$/.test(d)) return { erro: 'Use o nome do domínio, não um número de IP.' }
  const partes = d.split('.')
  const rotuloOk = (r: string) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(r)
  if (partes.length < 2 || !partes.every(rotuloOk) || !/^[a-z]{2,}$/.test(partes[partes.length - 1]!)) {
    return { erro: 'Esse domínio parece errado. Escreva só o endereço, por exemplo www.sualoja.com.br, sem acento nem espaço.' }
  }
  const raiz = env.DOMINIO_RAIZ.toLowerCase()
  if (d === raiz || d.endsWith(`.${raiz}`)) return { erro: 'Esse já é um endereço da Lojinha Pronta. Use um domínio seu.' }
  if (opcoes.semWww) {
    if (d.startsWith('www.') && ehRaizDoDominio(d.slice(4))) d = d.slice(4)
    return { dominio: d }
  }
  if (ehRaizDoDominio(d)) d = `www.${d}`
  return { dominio: d }
}

/** O que vai no campo "Nome" do registro CNAME: "www" em www.lojadaana.com.br, "@" na raiz. */
export function nomeDoRegistro(dominio: string): string {
  if (ehRaizDoDominio(dominio)) return '@'
  const partes = dominio.split('.')
  for (let i = 1; i < partes.length; i++) {
    if (ehRaizDoDominio(partes.slice(i).join('.'))) return partes.slice(0, i).join('.')
  }
  return partes[0]!
}
