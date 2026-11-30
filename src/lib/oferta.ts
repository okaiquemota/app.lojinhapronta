/**
 * Oferta no carrinho (order bump): "Leve também o kit X por + R$ 9,90".
 *
 * Cada produto pode sugerir outro produto da loja, com um preço especial
 * opcional. O carrinho mostra uma oferta só, a do primeiro produto do carrinho
 * que tem uma oferta válida. A compradora marca a caixinha e o item entra no
 * mesmo pedido, no mesmo pagamento do Mercado Pago e na mesma entrega.
 *
 * A conta é sempre refeita aqui a partir do banco: o que vem do navegador é só
 * "aceitei a oferta do produto X".
 */
import type { Env, Produto } from '../tipos'

export type Oferta = {
  /** O produto oferecido. */
  produto: Produto
  /** Quanto ele custa na oferta (o preço especial, ou o normal). */
  preco: number
  /** Quem trouxe a oferta (o produto do carrinho). */
  origem: Produto
}

/** O preço que vale na oferta: o especial, se for menor que o normal. */
export function precoDaOferta(origem: Pick<Produto, 'oferta_preco_centavos'>, oferecido: Pick<Produto, 'preco_centavos'>): number {
  const especial = origem.oferta_preco_centavos
  if (especial == null || especial < 0 || especial >= oferecido.preco_centavos) return oferecido.preco_centavos
  return especial
}

/**
 * Qual oferta mostrar neste carrinho. `oferecidos` são os produtos que os itens
 * do carrinho sugerem, já filtrados pela vitrine (à venda, com arquivo).
 */
export function escolherOferta(carrinho: Produto[], oferecidos: Produto[], aceita?: string | null): Oferta | null {
  const noCarrinho = new Set(carrinho.map((p) => p.id))
  const porId = new Map(oferecidos.map((p) => [p.id, p]))
  // A oferta que a compradora já marcou vem primeiro, para a conta do pedido
  // bater com a da tela mesmo que outro produto também sugira algo.
  const ordem = aceita ? [...carrinho.filter((p) => p.oferta_produto_id === aceita), ...carrinho] : carrinho
  for (const origem of ordem) {
    const alvo = origem.oferta_produto_id
    if (!alvo || alvo === origem.id || noCarrinho.has(alvo)) continue
    const produto = porId.get(alvo)
    // Oferta grátis não faz sentido como "leve também por + R$": fica de fora.
    if (!produto || produto.preco_centavos <= 0) continue
    return { produto, preco: precoDaOferta(origem, produto), origem }
  }
  return null
}

/** A oferta do carrinho, lendo do banco os produtos sugeridos. */
export async function ofertaDoCarrinho(env: Env, lojaId: string, carrinho: Produto[], aceita?: string | null): Promise<Oferta | null> {
  const noCarrinho = new Set(carrinho.map((p) => p.id))
  const ids = [...new Set(carrinho.map((p) => p.oferta_produto_id).filter((x): x is string => !!x && !noCarrinho.has(x)))].slice(0, 30)
  if (!ids.length) return null
  const r = await env.DB.prepare(
    `SELECT * FROM produtos WHERE loja_id = ? AND ativo = 1 AND arquivado = 0 AND arquivo_key IS NOT NULL AND id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(lojaId, ...ids)
    .all<Produto>()
  return escolherOferta(carrinho, r.results, aceita)
}
