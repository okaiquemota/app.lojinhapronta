/** Contas do carrinho: cupom, promoção e Pix (src/lib/descontos.ts). */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { calcularDescontos, codigoDeCupom, descontoDaPromocao, repartir, type Cupom, type Promocao } from '../src/lib/descontos'
import { reais } from '../src/lib/formato'

const AGORA = '2026-12-01T12:00:00.000Z'

function cupom(p: Partial<Cupom> = {}): Cupom {
  return { id: 'c1', loja_id: 'l', codigo: 'BEMVINDA', tipo: 'porcentagem', valor: 10, minimo_centavos: 0, usos_max: null, usos: 0, valido_ate: null, ativo: 1, criado_em: AGORA, ...p }
}
function promo(p: Partial<Promocao> = {}): Promocao {
  return { id: 'p1', loja_id: 'l', tipo: 'leve_pague', quantidade: 3, valor: 2, valido_ate: null, ativo: 1, criado_em: AGORA, ...p }
}
const conta = (o: Partial<Parameters<typeof calcularDescontos>[0]> & { precos: number[] }) => calcularDescontos({ agora: AGORA, reais, ...o })

describe('cupom', () => {
  it('normaliza o código', () => {
    assert.equal(codigoDeCupom(' bem vinda-10 '), 'BEMVINDA-10')
    assert.equal(codigoDeCupom('Promoção'), 'PROMOCAO')
  })
  it('porcentagem e valor fixo', () => {
    assert.equal(conta({ precos: [1990, 1000], cupom: cupom() }).total, 2691)
    assert.equal(conta({ precos: [1990], cupom: cupom({ tipo: 'valor', valor: 500 }) }).total, 1490)
  })
  it('valor fixo maior que a compra deixa grátis', () => {
    const r = conta({ precos: [1000], cupom: cupom({ tipo: 'valor', valor: 5000 }) })
    assert.equal(r.total, 0)
    assert.equal(r.desconto, 1000)
  })
  it('recusa vencido, esgotado, pausado e abaixo do mínimo', () => {
    assert.match(conta({ precos: [1000], cupom: cupom({ valido_ate: '2026-11-01T00:00:00.000Z' }) }).avisoCupom ?? '', /venceu/)
    assert.match(conta({ precos: [1000], cupom: cupom({ usos_max: 5, usos: 5 }) }).avisoCupom ?? '', /máximo/)
    assert.match(conta({ precos: [1000], cupom: cupom({ ativo: 0 }) }).avisoCupom ?? '', /não está mais/)
    const r = conta({ precos: [1000], cupom: cupom({ minimo_centavos: 3000 }) })
    assert.match(r.avisoCupom ?? '', /a partir de R\$ 30,00/)
    assert.equal(r.total, 1000)
  })
})

describe('promoção', () => {
  it('leve 3, pague 2: o mais barato sai de graça', () => {
    assert.equal(descontoDaPromocao(promo(), [1000, 2000, 1500]), 1000)
    assert.equal(descontoDaPromocao(promo(), [1000, 2000]), 0)
  })
  it('leve 3, pague 2 com 6 itens: um grátis por grupo', () => {
    // do mais caro: [60,50,40] [30,20,10] → grátis 40 e 10
    assert.equal(descontoDaPromocao(promo(), [1000, 2000, 3000, 4000, 5000, 6000]), 5000)
  })
  it('progressivo a partir de N produtos', () => {
    assert.equal(descontoDaPromocao(promo({ tipo: 'progressivo', valor: 10 }), [1000, 1000, 1000]), 300)
    assert.equal(descontoDaPromocao(promo({ tipo: 'progressivo', valor: 10 }), [1000, 1000]), 0)
  })
  it('produto grátis não conta para a promoção', () => {
    assert.equal(descontoDaPromocao(promo(), [0, 1000, 2000]), 0)
  })
  it('avisa quanto falta', () => {
    const r = conta({ precos: [1000, 2000], promocoes: [promo()] })
    assert.equal(r.quase?.faltam, 1)
    assert.equal(r.total, 3000)
  })
  it('vencida ou pausada não vale', () => {
    assert.equal(conta({ precos: [1000, 1000, 1000], promocoes: [promo({ ativo: 0 })] }).desconto, 0)
    assert.equal(conta({ precos: [1000, 1000, 1000], promocoes: [promo({ valido_ate: '2026-01-01T00:00:00.000Z' })] }).desconto, 0)
  })
})

describe('cupom × promoção × Pix', () => {
  it('cupom e promoção não se somam: fica o maior', () => {
    const r = conta({ precos: [1000, 1000, 1000], promocoes: [promo()], cupom: cupom() })
    assert.equal(r.desconto, 1000)
    assert.equal(r.cupom, null)
    assert.match(r.avisoCupom ?? '', /não se somam/)
    const r2 = conta({ precos: [1000, 1000, 1000], promocoes: [promo()], cupom: cupom({ valor: 50 }) })
    assert.equal(r2.desconto, 1500)
    assert.equal(r2.cupom?.codigo, 'BEMVINDA')
  })
  it('Pix vem por cima do que sobrou', () => {
    const r = conta({ precos: [2000], cupom: cupom(), pixPct: 5, comPix: true })
    // 2000 − 10% = 1800; 5% de 1800 = 90
    assert.equal(r.total, 1710)
    assert.deepEqual(
      r.linhas.map((l) => l.rotulo),
      ['Cupom BEMVINDA', '5% no Pix'],
    )
  })
  it('sem escolher Pix, o desconto do Pix não entra', () => {
    assert.equal(conta({ precos: [2000], pixPct: 5 }).total, 2000)
  })
  it('nunca cobra entre R$ 0,01 e R$ 0,99', () => {
    const r = conta({ precos: [1000], cupom: cupom({ tipo: 'valor', valor: 950 }) })
    assert.equal(r.total, 100)
    assert.equal(r.desconto, 900)
  })
})

describe('repartir o total entre os itens', () => {
  it('soma exata e proporcional', () => {
    const p = repartir([1990, 1000, 0], 2691)
    assert.equal(p.reduce((s, x) => s + x, 0), 2691)
    assert.equal(p[2], 0)
    assert.ok(p[0]! > p[1]!)
  })
  it('sem desconto, nada muda', () => {
    assert.deepEqual(repartir([500, 700], 1200), [500, 700])
  })
  it('centavos que sobram vão para os maiores', () => {
    const p = repartir([333, 333, 334], 999)
    assert.equal(p.reduce((s, x) => s + x, 0), 999)
  })
})

describe('lembretes de carrinho e de pagamento', async () => {
  const { janelaDosLembretes, lembreteDaVez, HORA } = await import('../src/lib/recuperacao')
  const t0 = Date.parse('2026-12-01T12:00:00.000Z')
  it('busca o que ficou parado entre 1 e 72 horas atrás', () => {
    assert.deepEqual(janelaDosLembretes(t0), { de: '2026-11-28T12:00:00.000Z', ate: '2026-12-01T11:00:00.000Z' })
  })
  it('1º lembrete de 1 a 24 horas depois', () => {
    assert.equal(lembreteDaVez(t0, t0 + 30 * 60_000, null, false), null)
    assert.equal(lembreteDaVez(t0, t0 + HORA, null, false), 1)
    assert.equal(lembreteDaVez(t0, t0 + 23 * HORA, null, false), 1)
    assert.equal(lembreteDaVez(t0, t0 + 25 * HORA, null, false), null) // perdeu o 1º: não ganha o 2º
  })
  it('2º lembrete de 24 a 72 horas, com 12 horas de folga do 1º', () => {
    const primeiro = t0 + 2 * HORA
    assert.equal(lembreteDaVez(t0, t0 + 10 * HORA, primeiro, false), null)
    assert.equal(lembreteDaVez(t0, t0 + 24 * HORA, primeiro, false), 2)
    assert.equal(lembreteDaVez(t0, t0 + 24 * HORA, t0 + 23 * HORA, false), null)
    assert.equal(lembreteDaVez(t0, t0 + 35 * HORA, t0 + 23 * HORA, false), 2)
    assert.equal(lembreteDaVez(t0, t0 + 30 * HORA, primeiro, true), null)
    assert.equal(lembreteDaVez(t0, t0 + 72 * HORA, primeiro, false), null)
  })
})

describe('planilha CSV', async () => {
  const { linhaCsv, planilhaCsv, reaisCsv } = await import('../src/lib/formato')
  it('separa por ponto e vírgula e protege aspas', () => {
    assert.equal(linhaCsv(['Ana', 'a@b.com', 3, null]), 'Ana;a@b.com;3;')
    assert.equal(linhaCsv(['Kit "A"; B']), '"Kit ""A""; B"')
  })
  it('não deixa virar fórmula', () => {
    assert.equal(linhaCsv(['=HYPERLINK("x")']), `"'=HYPERLINK(""x"")"`)
    assert.equal(linhaCsv(['+55 16']), "'+55 16")
  })
  it('valor e BOM', () => {
    assert.equal(reaisCsv(1990), '19,90')
    assert.ok(planilhaCsv(['a'], [['b']]).startsWith('﻿a\r\nb'))
  })
})

describe('avaliações', async () => {
  const { nomePublico, estrelasTexto, mediaTexto } = await import('../src/lib/avaliacoes')
  it('mostra só o primeiro nome e a inicial', () => {
    assert.equal(nomePublico('Ana Paula de Souza'), 'Ana S.')
    assert.equal(nomePublico('  ana  '), 'ana')
    assert.equal(nomePublico(''), 'Cliente')
  })
  it('estrelas e média', () => {
    assert.equal(estrelasTexto(4), '★★★★☆')
    assert.equal(mediaTexto(4.666), '4,7')
  })
})

describe('relatório', async () => {
  const { nomeDoMes, ultimosMeses } = await import('../src/lib/formato')
  it('12 meses até o atual, no fuso de Brasília', () => {
    // 01/12 às 01h UTC ainda é 30/11 em Brasília
    const m = ultimosMeses(12, Date.parse('2026-12-01T01:00:00Z'))
    assert.equal(m.length, 12)
    assert.equal(m[11], '2026-11')
    assert.equal(m[0], '2025-12')
    assert.equal(nomeDoMes('2026-11'), 'nov/26')
  })
})
