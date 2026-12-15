// Verificação diária (rodada pelo GitHub Actions, ver verificacao-diaria.yml).
// Confere se as páginas abrem, o tamanho do banco e o vencimento do domínio.
// Se algo precisar de atenção, manda um e-mail e sai com erro (execução vermelha).
//
// Uso: node ferramentas/rotina/verificacao.mjs [/tmp/banco-info.json]

import { readFileSync, writeFileSync } from 'node:fs'
import { alertar, linkExecucao } from './alerta.mjs'

// Site, painel, uma loja por subdomínio e uma por domínio próprio (Cloudflare for SaaS).
export const PAGINAS = [
  'https://lojinhapronta.com.br/',
  'https://app.lojinhapronta.com.br/entrar',
  'https://kiwi.lojinhapronta.com.br/',
  'https://lojadokiwi.com.br/',
]
export const DOMINIO = 'lojinhapronta.com.br'
const DIAS_AVISO_DOMINIO = 30

async function abre(url) {
  let ultimo = ''
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const r = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(20_000), headers: { 'User-Agent': 'lojinha-verificacao/1.0' } })
      if (r.status < 400) return null
      ultimo = `respondeu ${r.status}`
    } catch (e) {
      ultimo = `não respondeu (${e.cause?.code || e.name || e})`
    }
    await new Promise((ok) => setTimeout(ok, 5_000 * tentativa))
  }
  return ultimo
}

// Lê a saída de `wrangler d1 info --json` (pode vir com texto antes do JSON).
export function tamanhoBanco(texto) {
  const i = texto.indexOf('{')
  if (i < 0) return null
  try {
    const info = JSON.parse(texto.slice(i))
    const bytes = Number(info.database_size ?? info.file_size)
    return Number.isFinite(bytes) && bytes > 0 ? bytes : null
  } catch {
    return null
  }
}

// Data de vencimento pelo RDAP do Registro.br (público, sem chave).
export function vencimentoRdap(rdap) {
  const ev = (rdap?.events || []).find((e) => e.eventAction === 'expiration')
  return ev?.eventDate ? new Date(ev.eventDate) : null
}

async function main() {
  const problemas = []
  const notas = []

  for (const url of PAGINAS) {
    const erro = await abre(url)
    if (erro) problemas.push(`${url} ${erro}`)
    else notas.push(`ok: ${url}`)
  }

  const limiteMb = Number(process.env.LIMITE_BANCO_MB || 500)
  let texto = ''
  try { texto = readFileSync(process.argv[2] || '/tmp/banco-info.json', 'utf8') } catch {}
  const bytes = tamanhoBanco(texto)
  if (bytes == null) {
    problemas.push('Não deu para ler o tamanho do banco (wrangler d1 info falhou; confira os secrets da Cloudflare).')
  } else {
    const mb = bytes / 1024 / 1024
    const pct = (mb / limiteMb) * 100
    notas.push(`banco: ${mb.toFixed(1)} MB de ${limiteMb} MB (${pct.toFixed(0)}%)`)
    if (pct >= 80) problemas.push(`O banco está com ${mb.toFixed(1)} MB, ${pct.toFixed(0)}% do limite de ${limiteMb} MB do plano.`)
  }

  try {
    const r = await fetch(`https://rdap.registro.br/domain/${DOMINIO}`, { signal: AbortSignal.timeout(20_000) })
    const vence = r.ok ? vencimentoRdap(await r.json()) : null
    if (!vence) notas.push(`domínio: não deu para ler o vencimento (RDAP ${r.status})`)
    else {
      const dias = Math.floor((vence.getTime() - Date.now()) / 86_400_000)
      notas.push(`domínio: vence em ${vence.toISOString().slice(0, 10)} (${dias} dias)`)
      if (dias <= DIAS_AVISO_DOMINIO) problemas.push(`O domínio ${DOMINIO} vence em ${dias} dias (${vence.toISOString().slice(0, 10)}). Renove no Registro.br.`)
    }
  } catch (e) {
    notas.push(`domínio: RDAP não respondeu (${e.name})`)
  }

  for (const n of notas) console.log(n)
  if (!problemas.length) {
    console.log('Tudo certo.')
    return
  }
  for (const p of problemas) console.log(`::error::${p}`)
  const link = linkExecucao()
  await alertar(
    problemas.length === 1 ? 'Um ponto precisa de atenção' : `${problemas.length} pontos precisam de atenção`,
    `<p>A verificação diária da Lojinha Pronta encontrou:</p><ul>${problemas.map((p) => `<li>${p}</li>`).join('')}</ul>` +
      (link ? `<p><a href="${link}">Abrir a execução no GitHub</a></p>` : ''),
  )
  writeFileSync('/tmp/lojinha-alertado', '1')
  process.exit(1)
}

if (import.meta.url === `file://${process.argv[1]}`) await main()
