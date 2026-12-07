/** Regras da administração da plataforma: em que pé cada loja está e os filtros da lista. */
import type { Loja } from '../tipos'
import { situacao } from './lojas'

/** Em que pé a loja está, numa palavra, para filtrar e contar. */
export type Estado = 'casa' | 'assinante' | 'atrasada' | 'teste' | 'cancelada' | 'fechada' | 'vencida'

export function estadoDaLoja(l: Loja): Estado {
  const s = situacao(l)
  if (s.tipo === 'assinante') return s.isenta ? 'casa' : s.atrasada ? 'atrasada' : 'assinante'
  return s.tipo
}

/** Abas da lista de lojas e os estados que cada uma junta. */
export const FILTROS_LOJAS: { valor: string; texto: string; estados: Estado[] | null }[] = [
  { valor: '', texto: 'Todas', estados: null },
  { valor: 'assinantes', texto: 'Assinantes', estados: ['assinante', 'atrasada', 'casa'] },
  { valor: 'teste', texto: 'Em teste', estados: ['teste'] },
  { valor: 'atrasadas', texto: 'Pagamento atrasado', estados: ['atrasada'] },
  { valor: 'fora', texto: 'Canceladas e vencidas', estados: ['cancelada', 'vencida', 'fechada'] },
]

function simples(texto: string) {
  return texto.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Filtra a lista pela aba e pela busca (nome, endereço ou e-mail da dona). */
export function filtrarLojas<T extends Loja & { email_dono: string }>(lojas: T[], ver: string, q: string): T[] {
  const estados = FILTROS_LOJAS.find((f) => f.valor === ver)?.estados ?? null
  const alvo = simples(q.trim())
  return lojas.filter((l) => (!estados || estados.includes(estadoDaLoja(l))) && (!alvo || simples(`${l.nome} ${l.slug} ${l.dominio ?? ''} ${l.email_dono}`).includes(alvo)))
}

