/**
 * Lembrete de pagamento: a compradora foi para o Mercado Pago, gerou o Pix ou o
 * boleto e não pagou. Até dois e-mails, na mesma régua do carrinho abandonado
 * (src/lib/recuperacao.ts): de 1 a 24 horas e de 24 a 72 horas depois do
 * pedido, com o botão para voltar ao pagamento.
 *
 * Antes de mandar, pergunta ao Mercado Pago (pode ter pago e o aviso se
 * perdido) e confere se ela não comprou de novo em outro pedido.
 */
import type { Env, Loja, Pedido } from '../tipos'
import { urlDaLoja } from './dominio'
import { enviarEmail, escaparHtml, moldeEmail } from './email'
import { agora, reais } from './formato'
import { itensDoPedido, sincronizarPedido } from './pedidos'
import { cabecalhosDescadastro, cortesDosLembretes, janelaDosLembretes, lembreteDaVez, linkDescadastro, podeReceberLembrete } from './recuperacao'
import { registrar } from './registro'

const NAO_DESCADASTRADO = `NOT EXISTS (SELECT 1 FROM descadastros d WHERE d.loja_id = p.loja_id AND d.email = p.cliente_email)`

export async function lembrarPagamentos(env: Env): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const agoraMs = Date.now()
  const j = janelaDosLembretes(agoraMs)
  const r = await env.DB.prepare(
    `SELECT p.* FROM pedidos p JOIN lojas l ON l.id = p.loja_id
      WHERE p.status = 'pendente' AND p.total_centavos > 0 AND p.lembrete2_enviado_em IS NULL
        AND p.mp_preferencia_id IS NOT NULL AND ${podeReceberLembrete('p.criado_em', 'p.lembrete_enviado_em')}
        AND p.criado_em > ? AND p.criado_em < ? AND l.lembrete_pagamento = 1 AND ${NAO_DESCADASTRADO}
        AND NOT EXISTS (SELECT 1 FROM pedidos c WHERE c.loja_id = p.loja_id AND c.cliente_email = p.cliente_email AND c.status = 'pago' AND c.criado_em >= p.criado_em)
      ORDER BY p.criado_em LIMIT 6`,
  )
    .bind(...cortesDosLembretes(agoraMs), j.de, j.ate)
    .all<Pedido>()
  let enviados = 0
  for (const p of r.results) {
    try {
      const vez = lembreteDaVez(Date.parse(p.criado_em), agoraMs, p.lembrete_enviado_em ? Date.parse(p.lembrete_enviado_em) : null, !!p.lembrete2_enviado_em)
      if (!vez) continue
      // Marca antes de mandar: cron repetido nunca manda dois.
      const coluna = vez === 1 ? 'lembrete_enviado_em' : 'lembrete2_enviado_em'
      const marcou = await env.DB.prepare(`UPDATE pedidos SET ${coluna} = ? WHERE id = ? AND ${coluna} IS NULL`).bind(agora(), p.id).run()
      if (!marcou.meta.changes) continue
      const atual = await sincronizarPedido(env, p).catch(() => p)
      if (atual.status !== 'pendente') {
        // Já estava pago (o aviso se perdeu): desfaz a marca, para o relatório
        // não contar como venda recuperada pelo lembrete.
        await env.DB.prepare(`UPDATE pedidos SET ${coluna} = NULL WHERE id = ?`).bind(p.id).run()
        continue
      }
      const loja = await env.DB.prepare('SELECT * FROM lojas WHERE id = ?').bind(p.loja_id).first<Loja>()
      if (!loja) continue
      if (await enviarLembrete(env, loja, atual, vez)) enviados++
    } catch (e) {
      registrar('erro', 'lembrete', { contexto: `pedido ${p.id}`, erro: e })
    }
  }
  return enviados
}

async function enviarLembrete(env: Env, loja: Loja, p: Pedido, vez: 1 | 2): Promise<boolean> {
  const itens = await itensDoPedido(env, p.id)
  const link = `${urlDaLoja(env, loja)}/pedido/${p.token}`
  const sair = linkDescadastro(env, loja, 'p', p.token)
  const primeiro = escaparHtml(p.cliente_nome.split(' ')[0] ?? '')
  const nomeLoja = escaparHtml(loja.nome)
  return enviarEmail(env, {
    para: p.cliente_email,
    nomeRemetente: loja.nome,
    responderPara: loja.email_contato || undefined,
    assunto: vez === 1 ? `Seu pedido na ${loja.nome} está esperando o pagamento` : `Último lembrete: seu pedido na ${loja.nome}`,
    cabecalhos: cabecalhosDescadastro(sair),
    html: moldeEmail({
      cor: loja.cor_marca,
      titulo: vez === 1 ? 'Falta só o pagamento' : 'Seu pedido ainda está aqui',
      paragrafos: [
        vez === 1
          ? `Oi, ${primeiro}! Seu pedido nº ${p.numero} na <strong>${nomeLoja}</strong> ainda não foi pago:`
          : `Oi, ${primeiro}! Ontem lembramos do seu pedido nº ${p.numero} na <strong>${nomeLoja}</strong>, e ele continua esperando o pagamento:`,
        itens.map((i) => `• ${escaparHtml(i.nome)}`).join('<br>'),
        `Total: <strong>${reais(p.total_centavos)}</strong>. Assim que o pagamento cair, os arquivos chegam neste e-mail. Pix confirma em segundos.`,
        vez === 1 ? 'Se já pagou, pode ignorar esta mensagem.' : 'Se teve algum problema para pagar, é só responder este e-mail. Se já pagou, pode ignorar.',
      ],
      botao: { texto: 'Pagar agora', url: link },
      rodape: `${nomeLoja} · Você recebeu este e-mail porque fez um pedido na loja. Mandamos no máximo dois lembretes. <a href="${escaparHtml(sair)}" style="color:#5b6468">Não quero mais receber</a>`,
    }),
  })
}

/**
 * Três dias depois da compra: "o que achou?". Um e-mail por pedido, só se nada
 * dele foi avaliado ainda. Janela de 3 a 10 dias, para quem comprou antes desta
 * função existir não receber um e-mail fora de hora.
 */
export async function pedirAvaliacoes(env: Env): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const agoraMs = Date.now()
  const r = await env.DB.prepare(
    `SELECT p.* FROM pedidos p JOIN lojas l ON l.id = p.loja_id
      WHERE p.status = 'pago' AND p.avaliacao_pedida_em IS NULL AND l.pedir_avaliacao = 1 AND ${NAO_DESCADASTRADO}
        AND p.pago_em > ? AND p.pago_em < ?
        AND NOT EXISTS (SELECT 1 FROM avaliacoes a JOIN pedido_itens i ON i.id = a.item_id WHERE i.pedido_id = p.id)
      ORDER BY p.pago_em LIMIT 10`,
  )
    .bind(new Date(agoraMs - 10 * 86_400_000).toISOString(), new Date(agoraMs - 3 * 86_400_000).toISOString())
    .all<Pedido>()
  let enviados = 0
  for (const p of r.results) {
    try {
      const marcou = await env.DB.prepare('UPDATE pedidos SET avaliacao_pedida_em = ? WHERE id = ? AND avaliacao_pedida_em IS NULL').bind(agora(), p.id).run()
      if (!marcou.meta.changes) continue
      const loja = await env.DB.prepare('SELECT * FROM lojas WHERE id = ?').bind(p.loja_id).first<Loja>()
      if (!loja) continue
      const itens = await itensDoPedido(env, p.id)
      const sair = linkDescadastro(env, loja, 'p', p.token)
      const ok = await enviarEmail(env, {
        para: p.cliente_email,
        nomeRemetente: loja.nome,
        responderPara: loja.email_contato || undefined,
        assunto: `O que achou do material da ${loja.nome}?`,
        cabecalhos: cabecalhosDescadastro(sair),
        html: moldeEmail({
          cor: loja.cor_marca,
          titulo: 'Conte o que achou',
          paragrafos: [
            `Oi, ${escaparHtml(p.cliente_nome.split(' ')[0] ?? '')}! Já deu para usar o que você comprou na <strong>${escaparHtml(loja.nome)}</strong>?`,
            itens.map((i) => `• ${escaparHtml(i.nome)}`).join('<br>'),
            'Leva um minuto: escolha as estrelas e, se quiser, deixe um comentário. Ajuda muito quem faz o material e quem ainda vai comprar.',
          ],
          botao: { texto: 'Avaliar', url: `${urlDaLoja(env, loja)}/pedido/${p.token}#avaliar` },
          rodape: `${escaparHtml(loja.nome)} · Pedido nº ${p.numero}. Só mandamos este pedido de avaliação uma vez. <a href="${escaparHtml(sair)}" style="color:#5b6468">Não quero mais receber</a>`,
        }),
      })
      if (ok) enviados++
    } catch (e) {
      registrar('erro', 'avaliacao', { contexto: `pedido ${p.id}`, erro: e })
    }
  }
  return enviados
}
