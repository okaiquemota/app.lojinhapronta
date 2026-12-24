/**
 * O ciclo da venda com um banco de verdade (SQLite em memória, com as mesmas
 * migrações da produção) e o Mercado Pago, o Resend, o Stripe e a Cloudflare de
 * mentira: pagamento em dobro, checkout que não abre, e-mail que não sai,
 * lembretes, mensalidade e domínio próprio.
 */
import { beforeEach, afterEach, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { criarPedido, enviarEmailsDoPedido, pedidoPorToken, reconciliarPendentes, reenviarEntregas, sincronizarPedido } from '../src/lib/pedidos'
import { lembrarPagamentos } from '../src/lib/lembretes'
import { guardarCarrinho, lembrarCarrinhos } from '../src/lib/recuperacao'
import { assinaturaValendo } from '../src/lib/assinaturas'
import { cadastrarDominio, revisarDominios } from '../src/lib/dominio-proprio'
import { cifrar } from '../src/lib/seguranca'
import type { Env, Loja, Pedido } from '../src/tipos'

type Consulta = { sql: string; args: any[] }

/** O pedaço do D1 que o sistema usa, por cima do SQLite do Node. */
function bancoDeTeste() {
  const db = new DatabaseSync(':memory:')
  for (const f of readdirSync('migrations').sort()) db.exec(readFileSync(`migrations/${f}`, 'utf8'))
  const rodar = ({ sql, args }: Consulta) => {
    const s = db.prepare(sql)
    if (/^\s*select|returning/i.test(sql)) return { results: s.all(...args), meta: { changes: 0 } }
    return { results: [], meta: { changes: Number(s.run(...args).changes) } }
  }
  const comando = (sql: string, args: any[] = []): any => ({
    sql,
    args,
    bind: (...a: any[]) => comando(sql, a),
    first: async () => rodar({ sql, args }).results[0] ?? null,
    all: async () => rodar({ sql, args }),
    run: async () => rodar({ sql, args }),
  })
  return { db, DB: { prepare: (sql: string) => comando(sql), batch: async (cs: Consulta[]) => cs.map(rodar) } as unknown as D1Database }
}

const HORA = 3_600_000
const atras = (ms: number) => new Date(Date.now() - ms).toISOString()

let db: DatabaseSync
let env: Env
let loja: Loja
let emails: { to: string[]; subject: string; headers?: Record<string, string> }[]
let pagamentos: any[]
let mpFora: boolean
let resendFora: boolean
let hostnames: Record<string, any>
let assinatura: any
let chamadas: string[]
const fetchDeVerdade = globalThis.fetch

const responder = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })

async function fetchFalso(alvo: any, init?: any): Promise<Response> {
  const url = new URL(String(alvo))
  const metodo = init?.method ?? 'GET'
  chamadas.push(`${metodo} ${url.hostname}${url.pathname}`)
  if (url.hostname === 'api.resend.com') {
    if (resendFora) return responder({ message: 'fora do ar' }, 500)
    emails.push(JSON.parse(init.body))
    return responder({ id: 'e1' })
  }
  if (url.hostname === 'api.mercadopago.com') {
    if (mpFora) return responder({ message: 'internal error' }, 500)
    if (url.pathname === '/checkout/preferences') return responder({ id: 'pref-1', init_point: 'https://mp.exemplo/pagar' }, 201)
    if (url.pathname === '/v1/payments/search') {
      const ref = url.searchParams.get('external_reference')
      return responder({ results: pagamentos.filter((p) => p.external_reference === ref) })
    }
    const p = pagamentos.find((x) => url.pathname === `/v1/payments/${x.id}`)
    return p ? responder(p) : responder({ message: 'not found' }, 404)
  }
  if (url.hostname === 'api.stripe.com') return assinatura ? responder(assinatura) : responder({ error: { message: 'No such subscription' } }, 404)
  if (url.hostname === 'api.cloudflare.com') {
    const id = url.pathname.split('/').pop()!
    if (metodo === 'POST') {
      const { hostname } = JSON.parse(init.body)
      if (hostname.includes('recusado')) return responder({ success: false, errors: [{ code: 1, message: 'recusado' }] }, 400)
      const novo = { id: `h-${hostname}`, hostname, status: 'pending', ssl: { status: 'initializing' } }
      hostnames[novo.id] = novo
      return responder({ success: true, result: novo })
    }
    if (id === 'custom_hostnames') return responder({ success: true, result: [] })
    const h = hostnames[id]
    if (!h) return responder({ success: false, errors: [{ code: 1436, message: 'não achado' }] }, 404)
    if (metodo === 'DELETE') delete hostnames[id]
    return responder({ success: true, result: h })
  }
  throw new Error(`chamada inesperada: ${url}`)
}

const lerLoja = () => db.prepare('SELECT * FROM lojas').get() as unknown as Loja
const lerPedido = (id: string) => db.prepare('SELECT * FROM pedidos WHERE id = ?').get(id) as unknown as Pedido
const mudar = (sql: string, ...args: any[]) => db.prepare(sql).run(...args)
const pagamento = (id: number, pedido: Pedido, status = 'approved', extra = {}) => ({
  id,
  status,
  status_detail: '',
  external_reference: pedido.id,
  transaction_amount: pedido.total_centavos / 100,
  currency_id: 'BRL',
  payment_type_id: 'bank_transfer',
  payment_method_id: 'pix',
  ...extra,
})
const comprar = async (email = 'ana@exemplo.com') =>
  (await criarPedido(env, loja, ['p1'], { nome: 'Ana Souza', email }, 'https://kiwi.lojinhapronta.com.br')).pedido

beforeEach(async () => {
  const b = bancoDeTeste()
  db = b.db
  env = {
    DB: b.DB,
    DOMINIO_RAIZ: 'lojinhapronta.com.br',
    APP_URL: 'https://app.lojinhapronta.com.br',
    SUBDOMINIOS_ATIVOS: 'sim',
    SEGREDO_APP: 'um-segredo-de-teste-com-mais-de-32-caracteres',
    RESEND_API_KEY: 're_teste',
    EMAIL_REMETENTE: 'loja@exemplo.com',
    STRIPE_SECRET_KEY: 'sk_test',
    CF_ZONE_ID: 'zona',
    CF_API_TOKEN: 'token',
    DOMINIO_ALVO: 'lojas.exemplo.com',
  } as Env
  const t = atras(0)
  mudar('INSERT INTO usuarios (id, email, nome, senha_hash, criado_em) VALUES (?, ?, ?, ?, ?)', 'u1', 'dona@exemplo.com', 'Dona', 'x', t)
  mudar('INSERT INTO lojas (id, dono_id, slug, nome, teste_ate, criada_em, atualizada_em) VALUES (?, ?, ?, ?, ?, ?, ?)', 'l1', 'u1', 'kiwi', 'Loja do Kiwi', atras(-5 * 24 * HORA), t, t)
  mudar('INSERT INTO lojas_mp (loja_id, mp_user_id, access_token, conectado_em) VALUES (?, ?, ?, ?)', 'l1', '9', await cifrar(env, 'TOKEN'), t)
  mudar(
    'INSERT INTO produtos (id, loja_id, nome, slug, preco_centavos, arquivo_key, arquivo_nome, ativo, criado_em, atualizado_em) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)',
    'p1', 'l1', 'Apostila', 'apostila', 1990, 'l1/a.pdf', 'a.pdf', t, t,
  )
  loja = lerLoja()
  emails = []
  pagamentos = []
  hostnames = {}
  assinatura = null
  chamadas = []
  mpFora = resendFora = false
  globalThis.fetch = fetchFalso as typeof fetch
})
afterEach(() => {
  globalThis.fetch = fetchDeVerdade
  db.close()
})

describe('pagamento e reembolso', () => {
  it('paga, entrega uma vez só e o reembolso corta o acesso', async () => {
    const p = await comprar()
    pagamentos = [pagamento(1, p)]
    await sincronizarPedido(env, p, '1')
    await sincronizarPedido(env, p, '1')
    assert.equal(lerPedido(p.id).status, 'pago')
    assert.equal(emails.filter((e) => e.to[0] === 'ana@exemplo.com').length, 1)

    pagamentos = [pagamento(1, p, 'refunded')]
    await sincronizarPedido(env, lerPedido(p.id), '1')
    assert.equal(lerPedido(p.id).status, 'reembolsado')
  })

  it('pagou duas vezes e recebeu uma de volta: a compra continua valendo', async () => {
    const p = await comprar()
    pagamentos = [pagamento(1, p)]
    await sincronizarPedido(env, p, '1')
    pagamentos = [pagamento(1, p), pagamento(2, p, 'refunded')]
    await sincronizarPedido(env, lerPedido(p.id), '2')
    assert.equal(lerPedido(p.id).status, 'pago')

    // Devolveu a primeira em vez da segunda: ainda há uma paga.
    pagamentos = [pagamento(1, p, 'refunded'), pagamento(2, p)]
    await sincronizarPedido(env, lerPedido(p.id), '1')
    assert.equal(lerPedido(p.id).status, 'pago')

    // Devolveu as duas: aí sim acaba.
    pagamentos = [pagamento(1, p, 'refunded'), pagamento(2, p, 'refunded')]
    await sincronizarPedido(env, lerPedido(p.id), '2')
    assert.equal(lerPedido(p.id).status, 'reembolsado')
  })

  it('valor menor ou de outro pedido não libera nada', async () => {
    const p = await comprar()
    pagamentos = [pagamento(1, p, 'approved', { transaction_amount: 1 })]
    await sincronizarPedido(env, p, '1')
    assert.equal(lerPedido(p.id).status, 'pendente')
    pagamentos = [pagamento(2, p, 'approved', { external_reference: 'outro' })]
    await sincronizarPedido(env, p, '2')
    assert.equal(lerPedido(p.id).status, 'pendente')
  })
})

describe('checkout que não abre', () => {
  it('cancela o pedido e devolve o carrinho guardado à fila de lembretes', async () => {
    await guardarCarrinho(env, 'l1', { nome: 'Ana', email: 'ana@exemplo.com', produtos: ['p1'], cupom: '', oferta: '', total: 1990 })
    mpFora = true
    await assert.rejects(comprar())
    const p = db.prepare('SELECT * FROM pedidos').get() as unknown as Pedido
    assert.equal(p.status, 'cancelado')
    assert.equal((db.prepare('SELECT pedido_id FROM carrinhos_abandonados').get() as any).pedido_id, null)

    // Duas horas depois: um lembrete do carrinho, nenhum do pedido sem pagamento.
    mpFora = false
    mudar('UPDATE pedidos SET criado_em = ?', atras(2 * HORA))
    mudar('UPDATE carrinhos_abandonados SET criado_em = ?, atualizado_em = ?', atras(2 * HORA + 60_000), atras(2 * HORA + 60_000))
    assert.equal(await lembrarPagamentos(env), 0)
    assert.equal(await lembrarCarrinhos(env), 1)
  })
})

describe('entrega por e-mail', () => {
  it('tenta de novo quando o e-mail não saiu, e só enquanto não sair', async () => {
    const p = await comprar()
    pagamentos = [pagamento(1, p)]
    resendFora = true
    await sincronizarPedido(env, p, '1')
    assert.equal(lerPedido(p.id).email_enviado_em, null)
    resendFora = false
    assert.equal(await reenviarEntregas(env), 0, 'acabou de pagar: o primeiro envio ainda pode estar saindo')
    mudar('UPDATE pedidos SET pago_em = ?', atras(HORA))
    assert.equal(await reenviarEntregas(env), 1)
    assert.equal(await reenviarEntregas(env), 0)
    assert.deepEqual(emails.map((e) => e.to[0]), ['ana@exemplo.com'])
  })

  it('venda manual sem e-mail continua sem e-mail', async () => {
    const p = await comprar()
    mudar("UPDATE pedidos SET status = 'pago', metodo = 'manual', pago_em = ? WHERE id = ?", atras(HORA), p.id)
    assert.equal(await reenviarEntregas(env), 0)
    assert.equal(await enviarEmailsDoPedido(env, p.id, true), true)
  })
})

describe('tarefas de hora em hora', () => {
  it('confere os pedidos pendentes sem deixar os antigos para trás e dentro do limite', async () => {
    for (let i = 0; i < 25; i++) await comprar(`c${i}@exemplo.com`)
    mudar('UPDATE pedidos SET criado_em = ?', atras(HORA))
    chamadas = []
    await reconciliarPendentes(env)
    assert.equal(chamadas.length, 15)
    await reconciliarPendentes(env)
    assert.equal((db.prepare('SELECT COUNT(*) AS n FROM pedidos WHERE verificado_em IS NULL').get() as any).n, 0)
  })

  it('manda o primeiro e o segundo lembrete, e nenhum para quem comprou de novo', async () => {
    const p = await comprar()
    mudar('UPDATE pedidos SET criado_em = ?', atras(2 * HORA))
    assert.equal(await lembrarPagamentos(env), 1)
    assert.equal(await lembrarPagamentos(env), 0)
    mudar('UPDATE pedidos SET criado_em = ?, lembrete_enviado_em = ?', atras(26 * HORA), atras(20 * HORA))
    assert.equal(await lembrarPagamentos(env), 1)
    assert.equal(await lembrarPagamentos(env), 0)

    mudar('UPDATE pedidos SET criado_em = ?, lembrete_enviado_em = NULL, lembrete2_enviado_em = NULL', atras(2 * HORA))
    const outro = await comprar()
    mudar("UPDATE pedidos SET status = 'pago', pago_em = ? WHERE id = ?", atras(0), outro.id)
    assert.equal(await lembrarPagamentos(env), 0)
    assert.equal((await pedidoPorToken(env, 'l1', p.token))!.lembrete_enviado_em, null)
  })
})

describe('mensalidade', () => {
  it('sabe que já existe assinatura em dia, para não abrir outra', async () => {
    assert.equal(await assinaturaValendo(env, loja), false)
    mudar("UPDATE lojas SET assinatura_id = 'sub_1', assinatura_status = 'active'")
    assinatura = { id: 'sub_1', status: 'active', customer: 'cus_1', cancel_at_period_end: false, metadata: { loja_id: 'l1' }, items: { data: [] } }
    assert.equal(await assinaturaValendo(env, lerLoja()), true)
    assinatura.status = 'canceled'
    assert.equal(await assinaturaValendo(env, lerLoja()), false)
  })
})

describe('domínio próprio', () => {
  const ligar = (status: string, ssl = 'active') => {
    hostnames = { h1: { id: 'h1', hostname: 'www.kiwi.com.br', status, ssl: { status: ssl } } }
    mudar("UPDATE lojas SET isenta = 1, plano_id = (SELECT id FROM planos WHERE dominio_proprio = 1 LIMIT 1), dominio = 'www.kiwi.com.br', dominio_status = 'ativo', dominio_cf_id = 'h1'")
  }
  it('domínio que deixou de apontar para cá volta ao subdomínio', async () => {
    ligar('moved')
    assert.equal((await revisarDominios(env)).caidos, 1)
    assert.equal(lerLoja().dominio_status, 'pendente')
  })
  it('certificado em renovação não derruba o domínio', async () => {
    ligar('active', 'pending_validation')
    assert.equal((await revisarDominios(env)).caidos, 0)
    assert.equal(lerLoja().dominio_status, 'ativo')
  })
  it('troca recusada pela Cloudflare mantém o domínio que funcionava', async () => {
    ligar('active')
    await assert.rejects(cadastrarDominio(env, lerLoja(), 'www.recusado.com.br'))
    assert.ok(hostnames.h1)
    assert.equal(lerLoja().dominio, 'www.kiwi.com.br')
    await cadastrarDominio(env, lerLoja(), 'www.nova.com.br')
    assert.equal(hostnames.h1, undefined)
    assert.equal(lerLoja().dominio, 'www.nova.com.br')
  })
})
