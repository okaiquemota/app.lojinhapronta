/**
 * Domínio próprio das lojas pelo Cloudflare for SaaS ("custom hostnames").
 *
 * A lojista aponta www.lojadela.com.br (CNAME) para DOMINIO_ALVO. Do nosso
 * lado, cada domínio vira um custom hostname na zona de DOMINIO_RAIZ; a
 * Cloudflare confere o apontamento, emite o certificado (validação por HTTP,
 * sozinha) e manda o tráfego para este Worker pela rota "*\/*".
 *
 * Precisa de CF_ZONE_ID (var) e CF_API_TOKEN (segredo, permissão
 * "Zone > SSL and Certificates > Edit" só nesta zona). Sem os dois, o painel
 * mostra o recurso como "em breve".
 */
import type { Env } from '../tipos'

let base = 'https://api.cloudflare.com/client/v4'
/** Só desenvolvimento/testes: Cloudflare de mentira. */
export function usarCloudflareDeTeste(url?: string) {
  if (url) base = url.replace(/\/$/, '')
}

export function cloudflarePronta(env: Env): boolean {
  return !!(env.CF_API_TOKEN && env.CF_ZONE_ID && env.DOMINIO_ALVO)
}

export type Hostname = {
  id: string
  hostname: string
  /** active | pending | moved | deleted | blocked … */
  status: string
  ssl?: { status?: string; validation_errors?: { message: string }[] }
  verification_errors?: string[]
}

type Resposta<T> = { success: boolean; errors?: { code: number; message: string }[]; result: T }

export class ErroCloudflare extends Error {
  constructor(
    message: string,
    readonly codigo?: number,
    readonly http?: number,
  ) {
    super(message)
  }
}

async function chamar<T>(env: Env, metodo: string, caminho: string, corpo?: unknown): Promise<T> {
  const r = await fetch(`${base}/zones/${env.CF_ZONE_ID}${caminho}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${env.CF_API_TOKEN}`, 'Content-Type': 'application/json' },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  })
  const j = (await r.json().catch(() => null)) as Resposta<T> | null
  if (!j || !j.success) {
    const e = j?.errors?.[0]
    throw new ErroCloudflare(e?.message ?? `Cloudflare respondeu ${r.status}`, e?.code, r.status)
  }
  return j.result
}

/** Cadastra o domínio. Se já estiver lá (tentativa anterior), devolve o existente. */
export async function criarHostname(env: Env, hostname: string): Promise<Hostname> {
  try {
    return await chamar<Hostname>(env, 'POST', '/custom_hostnames', {
      hostname,
      ssl: { method: 'http', type: 'dv', settings: { min_tls_version: '1.2' } },
    })
  } catch (e) {
    // Já cadastrado ("Duplicate custom hostname found"): quem é dona já foi
    // conferido no banco, então reaproveita o que está lá.
    const achados = await chamar<Hostname[]>(env, 'GET', `/custom_hostnames?hostname=${encodeURIComponent(hostname)}`).catch(() => [])
    const h = achados.find((x) => x.hostname === hostname)
    if (h) return h
    throw e
  }
}

export async function consultarHostname(env: Env, id: string): Promise<Hostname | null> {
  try {
    return await chamar<Hostname>(env, 'GET', `/custom_hostnames/${encodeURIComponent(id)}`)
  } catch (e) {
    // Apagado do lado da Cloudflare.
    if (e instanceof ErroCloudflare && e.http === 404) return null
    throw e
  }
}

export async function apagarHostname(env: Env, id: string): Promise<void> {
  try {
    await chamar(env, 'DELETE', `/custom_hostnames/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ErroCloudflare && e.http === 404) return
    throw e
  }
}

/** Domínio pronto: apontado e com certificado. */
export function hostnameAtivo(h: Hostname | null): boolean {
  return !!h && h.status === 'active' && h.ssl?.status === 'active'
}

/** Primeiro motivo legível de o domínio ainda não estar pronto, se a Cloudflare disser. */
export function motivoPendente(h: Hostname | null): string | null {
  if (!h) return null
  return h.verification_errors?.[0] ?? h.ssl?.validation_errors?.[0]?.message ?? null
}
