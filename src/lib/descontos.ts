/**
 * Descontos do carrinho: promoção automática, cupom e desconto no Pix.
 *
 * Tudo aqui é conta pura (sem banco), para os testes cobrirem cada caso:
 *
 *   1. promoção automática ("leve 3, pague 2" ou "10% a partir de 3 produtos")
 *      e cupom NÃO se somam: vale o que der o maior desconto. Protege a margem
 *      da lojista de uma promoção esquecida no ar somada a um cupom de 50%.
 *   2. o desconto no Pix vem por cima, sobre o que sobrou.
 *   3. cobrança paga nunca fica entre R$ 0,01 e R$ 0,99: o Mercado Pago recusa.
 *      Se um desconto cair nessa faixa, ele encolhe até o total dar R$ 1,00.
 */

export type Cupom = {
  id: string
  loja_id: string
  codigo: string
  tipo: 'porcentagem' | 'valor'
  /** porcentagem: 1 a 100 · valor: centavos */
  valor: number
  minimo_centavos: number
  usos_max: number | null
  usos: number
  valido_ate: string | null
  ativo: number
  criado_em: string
}

export type Promocao = {
  id: string
  loja_id: string
  tipo: 'leve_pague' | 'progressivo'
  /** Quantos produtos no carrinho para valer. */
  quantidade: number
  /** leve_pague: quantos ela paga · progressivo: % de desconto */
  valor: number
  valido_ate: string | null
  ativo: number
  criado_em: string
}

export type LinhaDesconto = { rotulo: string; centavos: number }

export type Calculo = {
  subtotal: number
  linhas: LinhaDesconto[]
  desconto: number
  total: number
  /** Cupom que entrou na conta. */
  cupom: Cupom | null
  /** Por que o cupom digitado não entrou (vencido, mínimo, promoção melhor…). */
  avisoCupom: string | null
  /** Promoção que entrou na conta. */
  promocao: Promocao | null
  /** Promoção que está quase valendo: "falta 1 produto para…". */
  quase: { promocao: Promocao; faltam: number } | null
  /** Quanto fica cada item (mesma ordem da entrada), para mandar ao Mercado Pago. */
  precos: number[]
}

export const MINIMO_COBRANCA = 100

export function nomeDaPromocao(p: Pick<Promocao, 'tipo' | 'quantidade' | 'valor'>): string {
  if (p.tipo === 'leve_pague') return `Leve ${p.quantidade}, pague ${p.valor}`
  return `${p.valor}% de desconto a partir de ${p.quantidade} produtos`
}

export function nomeDoCupom(c: Pick<Cupom, 'tipo' | 'valor'>, reais: (n: number) => string): string {
  return c.tipo === 'porcentagem' ? `${c.valor}% de desconto` : `${reais(c.valor)} de desconto`
}

/** Normaliza o código como a lojista e a compradora digitam: "fundadora 10" → "FUNDADORA10". */
export function codigoDeCupom(texto: string): string {
  return String(texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 30)
}

function vigente(o: { ativo: number; valido_ate: string | null }, agoraIso: string): boolean {
  return !!o.ativo && (!o.valido_ate || o.valido_ate >= agoraIso)
}

/** Por que o cupom não vale para este carrinho, ou null se vale. */
export function motivoCupomInvalido(c: Cupom, subtotal: number, agoraIso: string, reais: (n: number) => string): string | null {
  if (!c.ativo) return `O cupom ${c.codigo} não está mais valendo.`
  if (c.valido_ate && c.valido_ate < agoraIso) return `O cupom ${c.codigo} venceu.`
  if (c.usos_max != null && c.usos >= c.usos_max) return `O cupom ${c.codigo} já foi usado o número máximo de vezes.`
  if (c.minimo_centavos > 0 && subtotal < c.minimo_centavos) return `O cupom ${c.codigo} vale para compras a partir de ${reais(c.minimo_centavos)}.`
  return null
}

/** Quanto a promoção desconta destes preços (0 se não vale). */
export function descontoDaPromocao(p: Promocao, precos: number[]): number {
  const pagos = precos.filter((x) => x > 0).sort((a, b) => b - a)
  if (pagos.length < p.quantidade) return 0
  if (p.tipo === 'progressivo') {
    const pct = Math.max(0, Math.min(100, p.valor))
    return Math.round((pagos.reduce((s, x) => s + x, 0) * pct) / 100)
  }
  // Leve N, pague M: do mais caro para o mais barato, em grupos de N; em cada
  // grupo, os (N − M) mais baratos saem de graça.
  const gratis = p.quantidade - Math.max(1, Math.min(p.quantidade - 1, p.valor))
  let soma = 0
  for (let g = 0; (g + 1) * p.quantidade <= pagos.length; g++) {
    const grupo = pagos.slice(g * p.quantidade, (g + 1) * p.quantidade)
    soma += grupo.slice(grupo.length - gratis).reduce((s, x) => s + x, 0)
  }
  return soma
}

/** Reparte o total entre os itens, na proporção do preço, sem perder centavo. */
export function repartir(precos: number[], total: number): number[] {
  const subtotal = precos.reduce((s, x) => s + x, 0)
  if (subtotal <= 0) return precos.map(() => 0)
  if (total >= subtotal) return [...precos]
  const base = precos.map((p) => Math.floor((p * total) / subtotal))
  let sobra = total - base.reduce((s, x) => s + x, 0)
  // Os centavos que sobraram vão para os itens mais caros, um para cada.
  const ordem = precos.map((p, i) => [p, i] as const).sort((a, b) => b[0] - a[0])
  for (let k = 0; sobra > 0; k = (k + 1) % ordem.length) {
    const i = ordem[k]![1]
    if (precos[i]! > 0) {
      base[i]!++
      sobra--
    }
  }
  return base
}

export function calcularDescontos(o: {
  precos: number[]
  cupom?: Cupom | null
  promocoes?: Promocao[]
  /** % de desconto no Pix da loja (0 = sem). */
  pixPct?: number
  /** A compradora escolheu pagar com Pix. */
  comPix?: boolean
  agora: string
  reais: (n: number) => string
}): Calculo {
  const subtotal = o.precos.reduce((s, x) => s + x, 0)
  const promos = (o.promocoes ?? []).filter((p) => vigente(p, o.agora))
  const nPagos = o.precos.filter((x) => x > 0).length

  let promocao: Promocao | null = null
  let dPromo = 0
  for (const p of promos) {
    const d = descontoDaPromocao(p, o.precos)
    if (d > dPromo) {
      dPromo = d
      promocao = p
    }
  }
  let quase: Calculo['quase'] = null
  if (!promocao) {
    const proxima = promos.filter((p) => p.quantidade > nPagos).sort((a, b) => a.quantidade - b.quantidade)[0]
    if (proxima) quase = { promocao: proxima, faltam: proxima.quantidade - nPagos }
  }

  let cupom: Cupom | null = null
  let avisoCupom: string | null = null
  let dCupom = 0
  if (o.cupom) {
    avisoCupom = motivoCupomInvalido(o.cupom, subtotal, o.agora, o.reais)
    if (!avisoCupom) {
      dCupom = o.cupom.tipo === 'porcentagem' ? Math.round((subtotal * Math.min(100, o.cupom.valor)) / 100) : Math.min(o.cupom.valor, subtotal)
      if (dCupom > dPromo) {
        cupom = o.cupom
        promocao = null
      } else if (dPromo > 0) {
        avisoCupom = `A promoção “${nomeDaPromocao(promocao!)}” já dá um desconto maior que o cupom ${o.cupom.codigo}. Os dois não se somam.`
      }
    }
  }

  const linhas: LinhaDesconto[] = []
  if (cupom) linhas.push({ rotulo: `Cupom ${cupom.codigo}`, centavos: dCupom })
  else if (promocao) linhas.push({ rotulo: nomeDaPromocao(promocao), centavos: dPromo })

  const pixPct = Math.max(0, Math.min(50, Math.round(o.pixPct ?? 0)))
  if (o.comPix && pixPct > 0) {
    const resto = subtotal - (linhas[0]?.centavos ?? 0)
    const dPix = Math.round((resto * pixPct) / 100)
    if (dPix > 0) linhas.push({ rotulo: `${pixPct}% no Pix`, centavos: dPix })
  }

  let desconto = linhas.reduce((s, l) => s + l.centavos, 0)
  let total = subtotal - desconto
  if (total < 0) {
    linhas[linhas.length - 1]!.centavos += total
    total = 0
  }
  if (total > 0 && total < MINIMO_COBRANCA && subtotal >= MINIMO_COBRANCA) {
    // Abaixo de R$ 1,00 o Mercado Pago não cobra: o último desconto encolhe.
    const falta = MINIMO_COBRANCA - total
    for (let i = linhas.length - 1, f = falta; i >= 0 && f > 0; i--) {
      const tira = Math.min(f, linhas[i]!.centavos)
      linhas[i]!.centavos -= tira
      f -= tira
    }
    total = MINIMO_COBRANCA
  }
  const finais = linhas.filter((l) => l.centavos > 0)
  desconto = finais.reduce((s, l) => s + l.centavos, 0)
  total = subtotal - desconto

  return { subtotal, linhas: finais, desconto, total, cupom, avisoCupom, promocao: cupom ? null : promocao, quase, precos: repartir(o.precos, total) }
}
