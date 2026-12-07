/** Administração: estado de cada loja e filtros da lista (src/lib/admin.ts). */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { estadoDaLoja, filtrarLojas } from '../src/lib/admin'
import type { Loja } from '../src/tipos'

const dia = 86_400_000
const em = (dias: number) => new Date(Date.now() + dias * dia).toISOString()

function loja(extra: Partial<Loja> & { email_dono?: string }): Loja & { email_dono: string } {
  return {
    id: 'l',
    nome: 'Loja',
    slug: 'loja',
    dominio: null,
    aberta: 1,
    isenta: 0,
    teste_ate: em(-1),
    assinatura_status: null,
    assinatura_valida_ate: null,
    assinatura_cancelada: 0,
    assinatura_atrasada_desde: null,
    email_dono: 'dona@exemplo.com',
    ...extra,
  } as Loja & { email_dono: string }
}

describe('estadoDaLoja', () => {
  it('separa teste, assinante, atrasada, casa, cancelada e vencida', () => {
    assert.equal(estadoDaLoja(loja({ teste_ate: em(3) })), 'teste')
    assert.equal(estadoDaLoja(loja({ assinatura_status: 'active', assinatura_valida_ate: em(20) })), 'assinante')
    assert.equal(estadoDaLoja(loja({ assinatura_status: 'past_due', assinatura_atrasada_desde: em(-1) })), 'atrasada')
    assert.equal(estadoDaLoja(loja({ isenta: 1 })), 'casa')
    assert.equal(estadoDaLoja(loja({ assinatura_status: 'active', assinatura_cancelada: 1, assinatura_valida_ate: em(5) })), 'cancelada')
    assert.equal(estadoDaLoja(loja({})), 'vencida')
    assert.equal(estadoDaLoja(loja({ teste_ate: em(3), aberta: 0 })), 'fechada')
  })
})

describe('filtrarLojas', () => {
  const lojas = [
    loja({ id: 'a', nome: 'Ateliê da Carla', slug: 'carla', teste_ate: em(2) }),
    loja({ id: 'b', nome: 'Sala Criativa', slug: 'sala', assinatura_status: 'active', assinatura_valida_ate: em(10), email_dono: 'bia@gmail.com' }),
    loja({ id: 'c', nome: 'Mundo das Sílabas', slug: 'silabas', assinatura_status: 'past_due', assinatura_atrasada_desde: em(-1) }),
    loja({ id: 'd', nome: 'Velha', slug: 'velha' }),
  ]
  const ids = (l: { id: string }[]) => l.map((x) => x.id)

  it('aba junta os estados certos', () => {
    assert.deepEqual(ids(filtrarLojas(lojas, '', '')), ['a', 'b', 'c', 'd'])
    assert.deepEqual(ids(filtrarLojas(lojas, 'assinantes', '')), ['b', 'c'])
    assert.deepEqual(ids(filtrarLojas(lojas, 'teste', '')), ['a'])
    assert.deepEqual(ids(filtrarLojas(lojas, 'atrasadas', '')), ['c'])
    assert.deepEqual(ids(filtrarLojas(lojas, 'fora', '')), ['d'])
  })

  it('busca sem acento por nome, endereço e e-mail', () => {
    assert.deepEqual(ids(filtrarLojas(lojas, '', 'atelie')), ['a'])
    assert.deepEqual(ids(filtrarLojas(lojas, '', 'SILABAS')), ['c'])
    assert.deepEqual(ids(filtrarLojas(lojas, '', 'bia@')), ['b'])
    assert.deepEqual(ids(filtrarLojas(lojas, 'teste', 'sala')), [])
  })
})
