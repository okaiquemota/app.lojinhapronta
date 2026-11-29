/**
 * Lembrete de pagamento: a "recuperação de carrinho" de quem vende PDF. A
 * compradora gerou o Pix ou o boleto e não pagou: um e-mail só, de 1 a 24 horas
 * depois, com o botão para voltar ao pagamento.
 *
 * Antes de mandar, pergunta ao Mercado Pago (pode ter pago e o aviso se
 * perdido) e confere se ela não comprou de novo em outro pedido.
 */
import type { Env, Loja, Pedido } from '../tipos'
import { urlDaLoja } from './dominio'
import { enviarEmail, escaparHtml, moldeEmail } from './email'
import { agora, reais } from './formato'
import { itensDoPedido, sincronizarPedido } from './pedidos'

const HORA = 3_600_000

/** Quais pedidos pendentes estão na janela do lembrete. */
export function janelaDoLembrete(agoraMs: number): { de: string; ate: string } {
  return { de: new Date(agoraMs - 24 * HORA).toISOString(), ate: new Date(agoraMs - HORA).toISOString() }
}

export async function lembrarPagamentos(env: Env): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const j = janelaDoLembrete(Date.now())
  const r = await env.DB.prepare(
    `SELECT p.* FROM pedidos p JOIN lojas l ON l.id = p.loja_id
      WHERE p.status = 'pendente' AND p.total_centavos > 0 AND p.lembrete_enviado_em IS NULL
        AND p.criado_em > ? AND p.criado_em < ? AND l.lembrete_pagamento = 1
      ORDER BY p.criado_em LIMIT 50`,
  )
    .bind(j.de, j.ate)
    .all<Pedido>()
  let enviados = 0
  for (const p of r.results) {
    try {
      // Marca antes de mandar: cron repetido nunca manda dois.
      const marcou = await env.DB.prepare('UPDATE pedidos SET lembrete_enviado_em = ? WHERE id = ? AND lembrete_enviado_em IS NULL').bind(agora(), p.id).run()
      if (!marcou.meta.changes) continue
      const atual = await sincronizarPedido(env, p).catch(() => p)
      if (atual.status !== 'pendente') continue
      const comprouDepois = await env.DB.prepare(
        `SELECT 1 FROM pedidos WHERE loja_id = ? AND cliente_email = ? AND status = 'pago' AND criado_em >= ? LIMIT 1`,
      )
        .bind(p.loja_id, p.cliente_email, p.criado_em)
        .first()
      if (comprouDepois) continue
      const loja = await env.DB.prepare('SELECT * FROM lojas WHERE id = ?').bind(p.loja_id).first<Loja>()
      if (!loja) continue
      if (await enviarLembrete(env, loja, atual)) enviados++
    } catch (e) {
      console.error(`[lembrete] pedido ${p.id}:`, e)
    }
  }
  return enviados
}

async function enviarLembrete(env: Env, loja: Loja, p: Pedido): Promise<boolean> {
  const itens = await itensDoPedido(env, p.id)
  const link = `${urlDaLoja(env, loja)}/pedido/${p.token}`
  const primeiro = escaparHtml(p.cliente_nome.split(' ')[0] ?? '')
  return enviarEmail(env, {
    para: p.cliente_email,
    nomeRemetente: loja.nome,
    responderPara: loja.email_contato || undefined,
    assunto: `Seu pedido na ${loja.nome} está esperando o pagamento`,
    html: moldeEmail({
      cor: loja.cor_marca,
      titulo: 'Falta só o pagamento',
      paragrafos: [
        `Oi, ${primeiro}! Seu pedido nº ${p.numero} na <strong>${escaparHtml(loja.nome)}</strong> ainda não foi pago:`,
        itens.map((i) => `• ${escaparHtml(i.nome)}`).join('<br>'),
        `Total: <strong>${reais(p.total_centavos)}</strong>. Assim que o pagamento cair, os arquivos chegam neste e-mail. Pix confirma em segundos.`,
        'Se já pagou, pode ignorar esta mensagem.',
      ],
      botao: { texto: 'Pagar agora', url: link },
      rodape: `${escaparHtml(loja.nome)} · Você recebeu este e-mail porque fez um pedido na loja. Só mandamos este lembrete uma vez.`,
    }),
  })
}
