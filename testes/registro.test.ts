import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { codigoDaRequisicao, descreverErro, etapa, registrar } from '../src/lib/registro'
import { termoDeBusca } from '../src/lib/formato'

/** Guarda o que foi para o console durante `fn`. */
async function capturar(fn: () => unknown | Promise<unknown>): Promise<string[]> {
  const linhas: string[] = []
  const orig = { log: console.log, warn: console.warn, error: console.error }
  console.log = console.warn = console.error = (s: string) => linhas.push(s)
  try {
    await fn()
  } finally {
    Object.assign(console, orig)
  }
  return linhas
}

describe('registrar', () => {
  it('escreve uma linha JSON com nível, evento e dados, sem campos vazios', async () => {
    const [linha] = await capturar(() => registrar('info', 'teste', { loja: 'l1', nada: undefined, n: 3 }))
    assert.deepEqual(JSON.parse(linha!), { nivel: 'info', evento: 'teste', loja: 'l1', n: 3 })
  })
  it('transforma Error em nome, mensagem e pilha', async () => {
    const [linha] = await capturar(() => registrar('erro', 'falha', { erro: new TypeError('quebrou') }))
    const o = JSON.parse(linha!)
    assert.equal(o.erro.nome, 'TypeError')
    assert.equal(o.erro.mensagem, 'quebrou')
    assert.ok(o.erro.pilha.includes('quebrou'))
  })
})

describe('descreverErro', () => {
  it('aceita qualquer coisa lançada', () => {
    assert.deepEqual(descreverErro('texto'), { nome: 'Desconhecido', mensagem: 'texto' })
  })
})

describe('codigoDaRequisicao', () => {
  it('usa o começo do cf-ray, em maiúsculas', () => {
    const r = new Request('https://x/', { headers: { 'cf-ray': '8f2a1b3c4d5e6f70-GRU' } })
    assert.equal(codigoDaRequisicao(r), '8F2A1B3C')
  })
  it('sem cf-ray, sorteia 8 letras e números', () => {
    assert.match(codigoDaRequisicao(new Request('https://x/')), /^[0-9A-F]{8}$/)
  })
})

describe('etapa', () => {
  it('devolve o resultado da tarefa', async () => {
    assert.equal(await etapa('ok', async () => 7), 7)
  })
  it('engole o erro, registra e devolve null para as outras seguirem', async () => {
    let r: unknown = 'antes'
    const linhas = await capturar(async () => {
      r = await etapa('quebra', async () => {
        throw new Error('fora do ar')
      })
    })
    assert.equal(r, null)
    const o = JSON.parse(linhas[0]!)
    assert.equal(o.evento, 'cron_falhou')
    assert.equal(o.etapa, 'quebra')
    assert.equal(o.erro.mensagem, 'fora do ar')
  })
})

describe('termoDeBusca', () => {
  it('envolve em % e tira os curingas digitados', () => {
    assert.equal(termoDeBusca('ana'), '%ana%')
    assert.equal(termoDeBusca('50%_off\\'), '%50off%')
  })
})
