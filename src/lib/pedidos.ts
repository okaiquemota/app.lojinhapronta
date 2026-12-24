/**
 * O ciclo de uma venda: pedido → Mercado Pago → confirmação → arquivo liberado.
 *
 * Regra de ouro: o arquivo só é liberado depois de CONSULTAR o pagamento na API
 * do Mercado Pago com o token da própria loja. O corpo do aviso (webhook) e os
 * parâmetros da volta do checkout servem só para dizer "vá olhar"; nunca são
 * prova de pagamento, porque qualquer um pode forjá-los.
 */
import type { Env, Loja, Pedido, PedidoItem, Produto } from '../tipos'
import { contaDaLoja } from './conta-mp'
import { urlDaLoja } from './dominio'
import { enviarEmail, escaparHtml, moldeEmail } from './email'
import { agora, reais } from './formato'
import { plano as buscarPlano } from './lojas'
import { criarPreferencia, descritorFatura, metodoDoPagamento, pagamentosDaReferencia, buscarPagamento, type Pagamento } from './mercadopago'
import { gerarId, gerarToken } from './seguranca'
import { ofertaDoCarrinho } from './oferta'
import { fecharCarrinhos, reabrirCarrinhos } from './recuperacao'
import { calcularDescontos, codigoDeCupom, type Calculo, type Cupom, type LinhaDesconto, type Promocao } from './descontos'
import { registrar } from './registro'

export class ErroVenda extends Error {}

/**
 * Tudo o que não é Pix, para o checkout com o preço do Pix. Inclui a Linha de
 * Crédito do Mercado Pago (digital_currency). O saldo da conta ("Dinheiro em
 * conta") o Mercado Pago não deixa excluir; para a lojista ele cai na hora,
 * como o Pix.
 */
const SO_PIX = [{ id: 'credit_card' }, { id: 'debit_card' }, { id: 'ticket' }, { id: 'prepaid_card' }, { id: 'atm' }, { id: 'digital_currency' }]

export async function pedidoPorToken(env: Env, lojaId: string, token: string): Promise<Pedido | null> {
  if (!token || token.length > 100) return null
  return env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? AND token = ?').bind(lojaId, token).first<Pedido>()
}

/** Os descontos que o pedido teve ("Cupom X −R$ 5,00"), para mostrar. */
export function descontosDoPedido(p: Pick<Pedido, 'descontos'>): LinhaDesconto[] {
  try {
    const v = JSON.parse(p.descontos || '[]')
    return Array.isArray(v) ? v.filter((l) => l && typeof l.rotulo === 'string' && Number.isFinite(l.centavos)) : []
  } catch {
    return []
  }
}

/** Cupom (pelo código digitado) e promoções da loja, para a conta do carrinho. */
export async function regrasDeDesconto(env: Env, lojaId: string, codigo?: string | null): Promise<{ cupom: Cupom | null; promocoes: Promocao[]; codigoInexistente: boolean }> {
  const cod = codigo ? codigoDeCupom(codigo) : ''
  const [cupom, promos] = await Promise.all([
    cod ? env.DB.prepare('SELECT * FROM cupons WHERE loja_id = ? AND codigo = ?').bind(lojaId, cod).first<Cupom>() : null,
    env.DB.prepare('SELECT * FROM promocoes WHERE loja_id = ? AND ativo = 1').bind(lojaId).all<Promocao>(),
  ])
  return { cupom: cupom ?? null, promocoes: promos.results, codigoInexistente: !!cod && !cupom }
}

/** A conta do carrinho, igual à que o pedido vai fazer. */
export async function contaDoCarrinho(env: Env, loja: Loja, precos: number[], o: { cupom?: string | null; comPix?: boolean }): Promise<Calculo & { codigoInexistente: boolean }> {
  const regras = await regrasDeDesconto(env, loja.id, o.cupom)
  const calc = calcularDescontos({ precos, cupom: regras.cupom, promocoes: regras.promocoes, pixPct: loja.desconto_pix, comPix: o.comPix, agora: agora(), reais })
  return { ...calc, codigoInexistente: regras.codigoInexistente }
}

export async function itensDoPedido(env: Env, pedidoId: string): Promise<PedidoItem[]> {
  const r = await env.DB.prepare('SELECT * FROM pedido_itens WHERE pedido_id = ? ORDER BY rowid').bind(pedidoId).all<PedidoItem>()
  return r.results
}

/**
 * Cria o pedido e devolve para onde mandar a compradora: o checkout do Mercado
 * Pago, ou direto a página do pedido quando tudo é grátis.
 *
 * `urlVitrine` é o endereço absoluto da loja como a compradora está vendo
 * (subdomínio, domínio próprio ou /loja/<slug>), para a volta do checkout cair
 * no mesmo lugar.
 */
export async function criarPedido(
  env: Env,
  loja: Loja,
  produtoIds: string[],
  cliente: { nome: string; email: string },
  urlVitrine: string,
  opcoes: { cupom?: string | null; comPix?: boolean; oferta?: string | null } = {},
): Promise<{ pedido: Pedido; destino: string }> {
  const ids = [...new Set(produtoIds)].slice(0, 50)
  if (!ids.length) throw new ErroVenda('Seu carrinho está vazio.')

  const marcas = ids.map(() => '?').join(',')
  const r = await env.DB.prepare(
    `SELECT * FROM produtos WHERE loja_id = ? AND ativo = 1 AND arquivado = 0 AND id IN (${marcas})`,
  )
    .bind(loja.id, ...ids)
    .all<Produto>()
  if (!r.results.length) throw new ErroVenda('Os produtos do carrinho não estão mais à venda.')

  // Oferta do carrinho que a compradora marcou: o preço sai do banco, nunca do navegador.
  const itens = r.results.map((p) => ({ p, preco: p.preco_centavos, oferta: 0 }))
  if (opcoes.oferta) {
    const oferta = await ofertaDoCarrinho(env, loja.id, r.results, opcoes.oferta)
    if (oferta && oferta.produto.id === opcoes.oferta) itens.push({ p: oferta.produto, preco: oferta.preco, oferta: 1 })
  }

  const comPix = !!opcoes.comPix && loja.desconto_pix > 0
  const calc = await contaDoCarrinho(env, loja, itens.map((i) => i.preco), { cupom: opcoes.cupom, comPix })
  const total = calc.total
  const conta = total > 0 ? await contaDaLoja(env, loja.id) : null
  if (total > 0 && !conta) {
    throw new ErroVenda('Esta loja ainda não ativou os pagamentos. Fale com a loja pelo WhatsApp para comprar.')
  }

  // Número sequencial por loja, atômico: "Pedido nº 1", "nº 2"…
  const seq = await env.DB.prepare('UPDATE lojas SET ultimo_pedido = ultimo_pedido + 1 WHERE id = ? RETURNING ultimo_pedido')
    .bind(loja.id)
    .first<{ ultimo_pedido: number }>()

  const pedido: Pedido = {
    id: gerarId(),
    loja_id: loja.id,
    numero: seq!.ultimo_pedido,
    token: gerarToken(24),
    cliente_nome: cliente.nome,
    cliente_email: cliente.email.toLowerCase(),
    total_centavos: total,
    taxa_centavos: 0,
    status: 'pendente',
    metodo: null,
    mp_preferencia_id: null,
    mp_pagamento_id: null,
    mp_status: null,
    criado_em: agora(),
    pago_em: null,
    verificado_em: null,
    email_enviado_em: null,
    subtotal_centavos: calc.subtotal,
    desconto_centavos: calc.desconto,
    descontos: JSON.stringify(calc.linhas),
    cupom_id: calc.cupom?.id ?? null,
    cupom_codigo: calc.cupom?.codigo ?? null,
    so_pix: comPix && calc.linhas.some((l) => l.rotulo.endsWith('no Pix')) ? 1 : 0,
    lembrete_enviado_em: null,
    lembrete2_enviado_em: null,
    avaliacao_pedida_em: null,
  }

  // Taxa da plataforma: só existe com conta conectada pelo botão (OAuth), que é
  // o único jeito de o Mercado Pago repartir o pagamento.
  if (conta?.viaOauth) {
    const p = await buscarPlano(env, loja.plano_id)
    if (p && p.taxa_venda > 0) pedido.taxa_centavos = Math.round((total * p.taxa_venda) / 100)
  }

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pedidos (id, loja_id, numero, token, cliente_nome, cliente_email, total_centavos, taxa_centavos, status, criado_em,
         subtotal_centavos, desconto_centavos, descontos, cupom_id, cupom_codigo, so_pix)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pendente', ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      pedido.id,
      loja.id,
      pedido.numero,
      pedido.token,
      pedido.cliente_nome,
      pedido.cliente_email,
      total,
      pedido.taxa_centavos,
      pedido.criado_em,
      pedido.subtotal_centavos,
      pedido.desconto_centavos,
      pedido.descontos,
      pedido.cupom_id,
      pedido.cupom_codigo,
      pedido.so_pix,
    ),
    ...itens.map(({ p, preco, oferta }) =>
      env.DB.prepare(
        `INSERT INTO pedido_itens (id, pedido_id, produto_id, nome, preco_centavos, arquivo_key, arquivo_nome, limite_downloads, oferta)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(gerarId(), pedido.id, p.id, p.nome, preco, p.arquivo_key, p.arquivo_nome, p.limite_downloads, oferta),
    ),
    // O carrinho guardado dela virou pedido: sai da fila de lembretes de carrinho.
    fecharCarrinhos(env, loja.id, pedido.cliente_email, pedido.id),
  ])

  const urlPedido = `${urlVitrine}/pedido/${pedido.token}`

  if (total === 0) {
    await marcarPago(env, pedido, { metodo: 'gratis', mpPagamentoId: null, mpStatus: null })
    return { pedido, destino: urlPedido }
  }

  const https = urlPedido.startsWith('https://')
  const cobranca: Parameters<typeof criarPreferencia>[1] = {
    // Com desconto, cada item vai com a sua parte do preço final (a soma bate
    // com o total). Item que ficou de graça não vai: o Mercado Pago recusa 0.
    items: itens
      .map(({ p }, i) => ({ id: p.id, title: p.nome.slice(0, 250), quantity: 1, unit_price: calc.precos[i]! / 100, currency_id: 'BRL' as const }))
      .filter((i) => i.unit_price > 0),
    // Preço do Pix: o checkout abre só com Pix.
    payment_methods: pedido.so_pix ? { excluded_payment_types: SO_PIX } : undefined,
    payer: { name: cliente.nome, email: pedido.cliente_email },
    external_reference: pedido.id,
    notification_url: env.APP_URL.startsWith('https://') ? `${env.APP_URL}/webhooks/mercadopago?loja=${loja.id}` : undefined,
    back_urls: { success: urlPedido, pending: urlPedido, failure: urlPedido },
    // O Mercado Pago recusa volta automática para endereço sem https.
    auto_return: https ? 'approved' : undefined,
    statement_descriptor: descritorFatura(loja.nome) || undefined,
    marketplace_fee: pedido.taxa_centavos > 0 ? pedido.taxa_centavos / 100 : undefined,
    metadata: { loja_id: loja.id, pedido_id: pedido.id },
  }
  let pref: Awaited<ReturnType<typeof criarPreferencia>>
  try {
    pref = await criarPreferencia(conta!.token, cobranca)
  } catch (e) {
    // Sem cobrança não há como pagar este pedido: cancela, para ele não ficar
    // "aguardando" nem virar lembrete, e devolve o carrinho guardado à fila.
    await env.DB.batch([
      env.DB.prepare(`UPDATE pedidos SET status = 'cancelado' WHERE id = ? AND status = 'pendente'`).bind(pedido.id),
      reabrirCarrinhos(env, pedido.id),
    ])
    throw e
  }
  await env.DB.prepare('UPDATE pedidos SET mp_preferencia_id = ? WHERE id = ?').bind(pref.id, pedido.id).run()
  pedido.mp_preferencia_id = pref.id
  return { pedido, destino: pref.init_point }
}

/**
 * Venda manual: a lojista vendeu fora da loja (Pix direto, WhatsApp) e quer
 * entregar os arquivos pelo sistema. O pedido nasce pago, sem Mercado Pago, e
 * a compradora recebe o e-mail com o link (se a lojista quiser).
 */
export async function criarVendaManual(
  env: Env,
  loja: Loja,
  produtoIds: string[],
  cliente: { nome: string; email: string },
  o: { totalCentavos: number | null; enviarEmail: boolean },
): Promise<Pedido> {
  const ids = [...new Set(produtoIds)].slice(0, 50)
  if (!ids.length) throw new ErroVenda('Escolha pelo menos um produto.')
  const r = await env.DB.prepare(
    `SELECT * FROM produtos WHERE loja_id = ? AND arquivado = 0 AND arquivo_key IS NOT NULL AND id IN (${ids.map(() => '?').join(',')})`,
  )
    .bind(loja.id, ...ids)
    .all<Produto>()
  if (!r.results.length) throw new ErroVenda('Esses produtos não têm arquivo para entregar.')
  const subtotal = r.results.reduce((s, p) => s + p.preco_centavos, 0)
  const total = o.totalCentavos == null ? subtotal : Math.max(0, o.totalCentavos)
  const desconto = Math.max(0, subtotal - total)
  const seq = await env.DB.prepare('UPDATE lojas SET ultimo_pedido = ultimo_pedido + 1 WHERE id = ? RETURNING ultimo_pedido').bind(loja.id).first<{ ultimo_pedido: number }>()
  const t = agora()
  const pedido: Pedido = {
    id: gerarId(),
    loja_id: loja.id,
    numero: seq!.ultimo_pedido,
    token: gerarToken(24),
    cliente_nome: cliente.nome,
    cliente_email: cliente.email.toLowerCase(),
    total_centavos: total,
    taxa_centavos: 0,
    status: 'pago',
    metodo: 'manual',
    mp_preferencia_id: null,
    mp_pagamento_id: null,
    mp_status: null,
    criado_em: t,
    pago_em: t,
    verificado_em: null,
    email_enviado_em: null,
    subtotal_centavos: subtotal,
    desconto_centavos: desconto,
    descontos: JSON.stringify(desconto ? [{ rotulo: 'Desconto na venda manual', centavos: desconto }] : []),
    cupom_id: null,
    cupom_codigo: null,
    so_pix: 0,
    lembrete_enviado_em: null,
    lembrete2_enviado_em: null,
    avaliacao_pedida_em: null,
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO pedidos (id, loja_id, numero, token, cliente_nome, cliente_email, total_centavos, taxa_centavos, status, metodo, criado_em, pago_em,
         subtotal_centavos, desconto_centavos, descontos)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, 'pago', 'manual', ?, ?, ?, ?, ?)`,
    ).bind(pedido.id, loja.id, pedido.numero, pedido.token, pedido.cliente_nome, pedido.cliente_email, total, t, t, subtotal, desconto, pedido.descontos),
    ...r.results.map((p) =>
      env.DB.prepare(
        `INSERT INTO pedido_itens (id, pedido_id, produto_id, nome, preco_centavos, arquivo_key, arquivo_nome, limite_downloads)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(gerarId(), pedido.id, p.id, p.nome, p.preco_centavos, p.arquivo_key, p.arquivo_nome, p.limite_downloads),
    ),
  ])
  if (o.enviarEmail) await enviarEmailsDoPedido(env, pedido.id, true)
  return pedido
}

/**
 * Pergunta ao Mercado Pago como está o pedido e aplica a resposta. Chamado pelo
 * aviso (webhook), pela volta do checkout, pela página do pedido enquanto ela
 * espera, e pelo cron — quem chegar primeiro libera o arquivo.
 */
export async function sincronizarPedido(env: Env, pedido: Pedido, pagamentoId?: string | null): Promise<Pedido> {
  if (pedido.total_centavos === 0) return pedido
  const conta = await contaDaLoja(env, pedido.loja_id)
  if (!conta) return pedido

  let pagamentos: Pagamento[]
  if (pagamentoId && /^\d{1,20}$/.test(pagamentoId)) {
    pagamentos = [await buscarPagamento(conta.token, pagamentoId)]
  } else {
    pagamentos = await pagamentosDaReferencia(conta.token, pedido.id)
  }
  const devolvido = (p: Pagamento) => p.status === 'refunded' || p.status === 'charged_back'
  // Quem pagou duas vezes e recebeu uma de volta continua com a compra: antes de
  // cortar o download, olha se há outro pagamento aprovado do mesmo pedido.
  if (pagamentoId && pagamentos.some(devolvido)) pagamentos.push(...(await pagamentosDaReferencia(conta.token, pedido.id)))
  pagamentos = pagamentos.filter((p) => p.external_reference === pedido.id)

  await env.DB.prepare('UPDATE pedidos SET verificado_em = ? WHERE id = ?').bind(agora(), pedido.id).run()

  const escolhido =
    pagamentos.find((p) => pagaOPedido(p, pedido)) ??
    pagamentos.find(devolvido) ??
    pagamentos.find((p) => p.status === 'approved') ??
    pagamentos[0]
  if (!escolhido) return pedido
  return aplicarPagamento(env, pedido, escolhido)
}

function pagaOPedido(p: Pagamento, pedido: Pedido): boolean {
  return p.status === 'approved' && p.currency_id === 'BRL' && Math.round(p.transaction_amount * 100) >= pedido.total_centavos
}

async function aplicarPagamento(env: Env, pedido: Pedido, p: Pagamento): Promise<Pedido> {
  if (pagaOPedido(p, pedido) && pedido.status === 'pendente') {
    await marcarPago(env, pedido, { metodo: metodoDoPagamento(p), mpPagamentoId: String(p.id), mpStatus: p.status })
    return { ...pedido, status: 'pago', pago_em: agora(), metodo: metodoDoPagamento(p), mp_pagamento_id: String(p.id), mp_status: p.status }
  }

  if ((p.status === 'refunded' || p.status === 'charged_back') && pedido.status !== 'reembolsado') {
    // Dinheiro devolvido, arquivo devolvido: o download para de funcionar.
    await env.DB.prepare(`UPDATE pedidos SET status = 'reembolsado', mp_status = ?, mp_pagamento_id = ? WHERE id = ?`)
      .bind(p.status, String(p.id), pedido.id)
      .run()
    return { ...pedido, status: 'reembolsado', mp_status: p.status }
  }

  if (pedido.status === 'pendente') {
    await env.DB.prepare('UPDATE pedidos SET mp_status = ?, mp_pagamento_id = ?, metodo = ? WHERE id = ?')
      .bind(p.status, String(p.id), metodoDoPagamento(p), pedido.id)
      .run()
    return { ...pedido, mp_status: p.status, mp_pagamento_id: String(p.id), metodo: metodoDoPagamento(p) }
  }
  return pedido
}

async function marcarPago(
  env: Env,
  pedido: Pedido,
  d: { metodo: string; mpPagamentoId: string | null; mpStatus: string | null },
): Promise<void> {
  // "AND status = 'pendente'" faz disto um interruptor: aviso repetido do
  // Mercado Pago não manda o e-mail duas vezes.
  const r = await env.DB.prepare(
    `UPDATE pedidos SET status = 'pago', pago_em = ?, metodo = ?, mp_pagamento_id = ?, mp_status = ?
     WHERE id = ? AND status = 'pendente'`,
  )
    .bind(agora(), d.metodo, d.mpPagamentoId, d.mpStatus, pedido.id)
    .run()
  if (r.meta.changes > 0) {
    // O cupom só conta como usado quando o pedido é pago.
    if (pedido.cupom_id) await env.DB.prepare('UPDATE cupons SET usos = usos + 1 WHERE id = ?').bind(pedido.cupom_id).run()
    await enviarEmailsDoPedido(env, pedido.id)
  }
}

/** E-mail da compradora (com o link dos arquivos) e aviso de venda para a lojista. */
export async function enviarEmailsDoPedido(env: Env, pedidoId: string, soCompradora = false): Promise<boolean> {
  const pedido = await env.DB.prepare('SELECT * FROM pedidos WHERE id = ?').bind(pedidoId).first<Pedido>()
  if (!pedido || pedido.status !== 'pago') return false
  const loja = await env.DB.prepare('SELECT * FROM lojas WHERE id = ?').bind(pedido.loja_id).first<Loja>()
  if (!loja) return false
  const dono = await env.DB.prepare('SELECT email FROM usuarios WHERE id = ?').bind(loja.dono_id).first<{ email: string }>()
  const itens = await itensDoPedido(env, pedido.id)
  const link = `${urlDaLoja(env, loja)}/pedido/${pedido.token}`
  const listaItens = [
    ...itens.map((i) => `• ${escaparHtml(i.nome)}`),
    ...descontosDoPedido(pedido).map((l) => `<span style="color:#5b6468">${escaparHtml(l.rotulo)}: −${reais(l.centavos)}</span>`),
  ].join('<br>')

  const ok = await enviarEmail(env, {
    para: pedido.cliente_email,
    nomeRemetente: loja.nome,
    responderPara: loja.email_contato || dono?.email,
    assunto: `Seu pedido nº ${pedido.numero} está liberado · ${loja.nome}`,
    html: moldeEmail({
      cor: loja.cor_marca,
      titulo: 'Pagamento confirmado. Seus arquivos estão prontos.',
      paragrafos: [
        `Oi, ${escaparHtml(pedido.cliente_nome.split(' ')[0] ?? '')}! Obrigada pela compra na <strong>${escaparHtml(loja.nome)}</strong>.`,
        listaItens,
        'Guarde este e-mail: o botão abaixo leva aos seus arquivos sempre que você precisar baixar de novo.',
      ],
      botao: { texto: 'Baixar meus arquivos', url: link },
      rodape: `Pedido nº ${pedido.numero} · ${reais(pedido.total_centavos)} · Dúvidas? Responda este e-mail.`,
    }),
  })
  if (ok) await env.DB.prepare('UPDATE pedidos SET email_enviado_em = ? WHERE id = ?').bind(agora(), pedido.id).run()

  if (!soCompradora && dono?.email) {
    await enviarEmail(env, {
      para: dono.email,
      nomeRemetente: 'Lojinha Pronta',
      assunto: `Nova venda na ${loja.nome}: ${reais(pedido.total_centavos)}`,
      html: moldeEmail({
        cor: '#124559',
        titulo: `Você vendeu ${reais(pedido.total_centavos)}!`,
        paragrafos: [
          `Pedido nº ${pedido.numero} de <strong>${escaparHtml(pedido.cliente_nome)}</strong> (${escaparHtml(pedido.cliente_email)}).`,
          listaItens,
          'O arquivo já foi entregue automaticamente. O dinheiro cai na sua conta do Mercado Pago.',
        ],
        botao: { texto: 'Ver no painel', url: `${env.APP_URL}/painel/pedidos/${pedido.id}` },
        rodape: 'Lojinha Pronta',
      }),
    })
  }
  return ok
}

/**
 * Rede de segurança do cron: compra paga cujo e-mail com os arquivos não saiu
 * (Resend fora do ar, por exemplo). Tenta de novo por até 6 horas; depois disso
 * o painel mostra "não enviado" e a lojista reenvia. Venda manual fica de fora:
 * nela, quem decide se o e-mail vai é a lojista.
 */
export async function reenviarEntregas(env: Env): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const agoraMs = Date.now()
  const r = await env.DB.prepare(
    `SELECT id FROM pedidos WHERE status = 'pago' AND email_enviado_em IS NULL AND COALESCE(metodo, '') != 'manual'
       AND pago_em > ? AND pago_em < ? ORDER BY pago_em DESC LIMIT 3`,
  )
    .bind(new Date(agoraMs - 6 * 3_600_000).toISOString(), new Date(agoraMs - 10 * 60_000).toISOString())
    .all<{ id: string }>()
  let enviados = 0
  for (const p of r.results) {
    try {
      if (await enviarEmailsDoPedido(env, p.id, true)) enviados++
    } catch (e) {
      registrar('erro', 'entrega_reenviar', { contexto: `pedido ${p.id}`, erro: e })
    }
  }
  return enviados
}

/**
 * Rede de segurança do cron: pedido pendente cujo aviso nunca chegou. Começa
 * por quem está há mais tempo sem conferir; pedido com mais de um dia (boleto)
 * é conferido a cada 6 horas. O limite cabe nas 50 chamadas externas que cada
 * rodada do Worker pode fazer, junto com os lembretes.
 */
export async function reconciliarPendentes(env: Env): Promise<number> {
  const agoraMs = Date.now()
  const r = await env.DB.prepare(
    `SELECT * FROM pedidos WHERE status = 'pendente' AND total_centavos > 0
       AND criado_em > ? AND criado_em < ? AND (verificado_em IS NULL OR verificado_em < ?)
       AND (criado_em > ? OR verificado_em IS NULL OR verificado_em < ?)
     ORDER BY verificado_em LIMIT 15`,
  )
    .bind(
      new Date(agoraMs - 5 * 86_400_000).toISOString(),
      new Date(agoraMs - 5 * 60_000).toISOString(),
      new Date(agoraMs - 30 * 60_000).toISOString(),
      new Date(agoraMs - 86_400_000).toISOString(),
      new Date(agoraMs - 6 * 3_600_000).toISOString(),
    )
    .all<Pedido>()
  let pagos = 0
  for (const p of r.results) {
    try {
      const novo = await sincronizarPedido(env, p)
      if (novo.status === 'pago') pagos++
    } catch (e) {
      registrar('erro', 'pedido_reconciliar', { contexto: `pedido ${p.id}`, erro: e })
    }
  }
  return pagos
}
