/** Avaliações de quem comprou: nome público, média e estrelas. */
import type { Env } from '../tipos'

/** "Ana Paula Souza" → "Ana S.": o bastante para ser gente de verdade, sem expor o nome inteiro. */
export function nomePublico(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean)
  if (!partes.length) return 'Cliente'
  const primeiro = partes[0]!.slice(0, 30)
  const ultimo = partes.length > 1 ? partes[partes.length - 1]! : ''
  return ultimo ? `${primeiro} ${ultimo[0]!.toUpperCase()}.` : primeiro
}

/** "★★★★☆" para texto (e-mail, painel). */
export function estrelasTexto(nota: number): string {
  const n = Math.max(0, Math.min(5, Math.round(nota)))
  return '★'.repeat(n) + '☆'.repeat(5 - n)
}

export type Resumo = { media: number; total: number }

export async function resumoDoProduto(env: Env, produtoId: string): Promise<Resumo> {
  const r = await env.DB.prepare('SELECT AVG(nota) AS media, COUNT(*) AS total FROM avaliacoes WHERE produto_id = ? AND visivel = 1')
    .bind(produtoId)
    .first<{ media: number | null; total: number }>()
  return { media: r?.media ?? 0, total: r?.total ?? 0 }
}

/** Média com uma casa e vírgula: 4,7. */
export function mediaTexto(media: number): string {
  return (Math.round(media * 10) / 10).toFixed(1).replace('.', ',')
}
