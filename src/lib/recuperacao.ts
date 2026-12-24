/**
 * Recuperação de carrinho abandonado.
 *
 * A compradora escreveu o e-mail no carrinho e saiu sem pagar: até dois
 * lembretes, o primeiro de 1 a 24 horas depois e o segundo de 24 a 72 horas,
 * com o link que devolve o carrinho como estava. Se ela chegou a ir para o
 * Mercado Pago, quem cuida é o lembrete do pedido (src/lib/lembretes.ts), com a
 * mesma régua de horários.
 *
 * Tudo respeita o liga/desliga da lojista (lojas.lembrete_pagamento) e o
 * descadastro: quem clica em "não quero mais receber" não recebe mais nada
 * automático daquela loja (lembretes e pedido de avaliação).
 */
import type { Env, Loja, Produto } from '../tipos'
import { urlDaLoja } from './dominio'
import { enviarEmail, escaparHtml, moldeEmail } from './email'
import { agora, reais } from './formato'
import { situacao } from './lojas'
import { gerarId, gerarToken } from './seguranca'
import { registrar } from './registro'

export const HORA = 3_600_000

/** Carrinho guardado há mais de uma semana sem virar pedido começa outro. */
const VIDA_DO_CARRINHO = 7 * 24 * HORA

/**
 * Qual lembrete cabe agora, contando de `desdeMs` (quando o carrinho ficou
 * parado ou o pedido foi criado):
 * - 1º: de 1 a 24 horas depois;
 * - 2º: de 24 a 72 horas, só se o 1º saiu e há pelo menos 12 horas (um
 *   carrinho que pegou o 1º na 23ª hora não recebe o 2º logo em seguida).
 * Quem perdeu o 1º (loja desligada na hora, por exemplo) não ganha o 2º.
 */
export function lembreteDaVez(desdeMs: number, agoraMs: number, primeiroEmMs: number | null, segundoEnviado: boolean): 1 | 2 | null {
  const idade = agoraMs - desdeMs
  if (idade < HORA || idade >= 72 * HORA) return null
  if (primeiroEmMs == null) return idade < 24 * HORA ? 1 : null
  if (segundoEnviado || idade < 24 * HORA) return null
  return agoraMs - primeiroEmMs >= 12 * HORA ? 2 : null
}

/** Janela de busca do cron: tudo que pode receber algum lembrete agora. */
export function janelaDosLembretes(agoraMs: number): { de: string; ate: string } {
  return { de: new Date(agoraMs - 72 * HORA).toISOString(), ate: new Date(agoraMs - HORA).toISOString() }
}

/**
 * A régua de lembreteDaVez em SQL, para o limite da busca não ser gasto com
 * quem já não pode receber nada. Leva os valores de cortesDosLembretes.
 */
export function podeReceberLembrete(desde: string, primeiro: string): string {
  return `((${primeiro} IS NULL AND ${desde} > ?) OR (${desde} <= ? AND ${primeiro} <= ?))`
}
export function cortesDosLembretes(agoraMs: number): [string, string, string] {
  const umDia = new Date(agoraMs - 24 * HORA).toISOString()
  return [umDia, umDia, new Date(agoraMs - 12 * HORA).toISOString()]
}

// ── descadastro ────────────────────────────────────────────────────────────

export async function descadastrado(env: Env, lojaId: string, email: string): Promise<boolean> {
  return !!(await env.DB.prepare('SELECT 1 FROM descadastros WHERE loja_id = ? AND email = ?').bind(lojaId, email.toLowerCase()).first())
}

export async function descadastrar(env: Env, lojaId: string, email: string): Promise<void> {
  await env.DB.prepare('INSERT OR IGNORE INTO descadastros (loja_id, email, criado_em) VALUES (?, ?, ?)').bind(lojaId, email.toLowerCase(), agora()).run()
}

/** Link "não quero mais receber" do e-mail. `tipo` p = pedido, c = carrinho. */
export function linkDescadastro(env: Env, loja: Loja, tipo: 'p' | 'c', token: string): string {
  return `${urlDaLoja(env, loja)}/descadastrar/${tipo}/${token}`
}

/** Cabeçalhos que deixam o Gmail e o Outlook mostrarem "cancelar inscrição". */
export function cabecalhosDescadastro(url: string): Record<string, string> {
  return { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
}

// ── carrinho guardado ──────────────────────────────────────────────────────

export type CarrinhoAbandonado = {
  id: string
  loja_id: string
  token: string
  cliente_nome: string
  cliente_email: string
  produtos: string
  cupom: string
  oferta: string
  total_centavos: number
  criado_em: string
  atualizado_em: string
  lembrete1_em: string | null
  lembrete2_em: string | null
  voltou_em: string | null
  pedido_id: string | null
}

/**
 * Guarda (ou atualiza) o carrinho de quem escreveu o e-mail. Um carrinho aberto
 * por e-mail e loja. Depois do 1º lembrete, mexer no carrinho não reinicia a
 * contagem: ninguém recebe o mesmo lembrete duas vezes.
 */
export async function guardarCarrinho(
  env: Env,
  lojaId: string,
  d: { nome: string; email: string; produtos: string[]; cupom: string; oferta: string; total: number },
): Promise<void> {
  const email = d.email.toLowerCase()
  const t = agora()
  const aberto = await env.DB.prepare(
    `SELECT id, lembrete1_em FROM carrinhos_abandonados WHERE loja_id = ? AND cliente_email = ? AND pedido_id IS NULL AND criado_em > ?
      ORDER BY criado_em DESC LIMIT 1`,
  )
    .bind(lojaId, email, new Date(Date.now() - VIDA_DO_CARRINHO).toISOString())
    .first<{ id: string; lembrete1_em: string | null }>()
  const produtos = d.produtos.slice(0, 30).join('.')
  if (aberto) {
    await env.DB.prepare(
      `UPDATE carrinhos_abandonados SET cliente_nome = CASE WHEN ? <> '' THEN ? ELSE cliente_nome END, produtos = ?, cupom = ?, oferta = ?, total_centavos = ?,
         atualizado_em = CASE WHEN lembrete1_em IS NULL THEN ? ELSE atualizado_em END WHERE id = ?`,
    )
      .bind(d.nome, d.nome, produtos, d.cupom, d.oferta, d.total, t, aberto.id)
      .run()
    return
  }
  await env.DB.prepare(
    `INSERT INTO carrinhos_abandonados (id, loja_id, token, cliente_nome, cliente_email, produtos, cupom, oferta, total_centavos, criado_em, atualizado_em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(gerarId(), lojaId, gerarToken(18), d.nome, email, produtos, d.cupom, d.oferta, d.total, t, t)
    .run()
}

/** O carrinho virou pedido: sai da fila de lembretes. Vai no mesmo lote do pedido. */
export function fecharCarrinhos(env: Env, lojaId: string, email: string, pedidoId: string): D1PreparedStatement {
  return env.DB.prepare('UPDATE carrinhos_abandonados SET pedido_id = ? WHERE loja_id = ? AND cliente_email = ? AND pedido_id IS NULL').bind(
    pedidoId,
    lojaId,
    email.toLowerCase(),
  )
}

/** O pedido não chegou a abrir o pagamento: o carrinho volta para a fila. */
export function reabrirCarrinhos(env: Env, pedidoId: string): D1PreparedStatement {
  return env.DB.prepare('UPDATE carrinhos_abandonados SET pedido_id = NULL WHERE pedido_id = ?').bind(pedidoId)
}

export async function carrinhoPorToken(env: Env, lojaId: string, token: string): Promise<CarrinhoAbandonado | null> {
  if (!token || token.length > 60) return null
  return env.DB.prepare('SELECT * FROM carrinhos_abandonados WHERE loja_id = ? AND token = ?').bind(lojaId, token).first<CarrinhoAbandonado>()
}

// ── cron ───────────────────────────────────────────────────────────────────

/** Lembretes dos carrinhos parados. Roda de hora em hora. */
export async function lembrarCarrinhos(env: Env): Promise<number> {
  if (!env.RESEND_API_KEY) return 0
  const agoraMs = Date.now()
  const j = janelaDosLembretes(agoraMs)
  const r = await env.DB.prepare(
    `SELECT ca.* FROM carrinhos_abandonados ca JOIN lojas l ON l.id = ca.loja_id
      WHERE ca.pedido_id IS NULL AND ca.lembrete2_em IS NULL AND ca.atualizado_em > ? AND ca.atualizado_em < ?
        AND l.lembrete_pagamento = 1 AND ${podeReceberLembrete('ca.atualizado_em', 'ca.lembrete1_em')}
        AND NOT EXISTS (SELECT 1 FROM descadastros d WHERE d.loja_id = ca.loja_id AND d.email = ca.cliente_email)
      ORDER BY ca.atualizado_em LIMIT 8`,
  )
    .bind(j.de, j.ate, ...cortesDosLembretes(agoraMs))
    .all<CarrinhoAbandonado>()
  let enviados = 0
  for (const ca of r.results) {
    try {
      const vez = lembreteDaVez(Date.parse(ca.atualizado_em), agoraMs, ca.lembrete1_em ? Date.parse(ca.lembrete1_em) : null, !!ca.lembrete2_em)
      if (!vez) continue
      // Fez pedido por outro caminho (outro aparelho, outra aba): não lembra.
      const pedido = await env.DB.prepare('SELECT id FROM pedidos WHERE loja_id = ? AND cliente_email = ? AND criado_em >= ? AND status != ? ORDER BY criado_em LIMIT 1')
        .bind(ca.loja_id, ca.cliente_email, ca.criado_em, 'cancelado')
        .first<{ id: string }>()
      if (pedido) {
        await env.DB.prepare('UPDATE carrinhos_abandonados SET pedido_id = ? WHERE id = ? AND pedido_id IS NULL').bind(pedido.id, ca.id).run()
        continue
      }
      // Marca antes de mandar: cron repetido nunca manda dois.
      const coluna = vez === 1 ? 'lembrete1_em' : 'lembrete2_em'
      const marcou = await env.DB.prepare(`UPDATE carrinhos_abandonados SET ${coluna} = ? WHERE id = ? AND ${coluna} IS NULL`).bind(agora(), ca.id).run()
      if (!marcou.meta.changes) continue
      const loja = await env.DB.prepare('SELECT * FROM lojas WHERE id = ?').bind(ca.loja_id).first<Loja>()
      if (!loja || !situacao(loja).noAr) continue
      const ids = ca.produtos.split('.').filter(Boolean)
      if (!ids.length) continue
      const prods = await env.DB.prepare(
        `SELECT id, nome, preco_centavos FROM produtos WHERE loja_id = ? AND ativo = 1 AND arquivado = 0 AND id IN (${ids.map(() => '?').join(',')})`,
      )
        .bind(loja.id, ...ids)
        .all<Pick<Produto, 'id' | 'nome' | 'preco_centavos'>>()
      if (!prods.results.length) continue
      if (await enviarLembreteDeCarrinho(env, loja, ca, prods.results, vez)) enviados++
    } catch (e) {
      registrar('erro', 'carrinho', { contexto: `${ca.id}`, erro: e })
    }
  }
  return enviados
}

async function enviarLembreteDeCarrinho(env: Env, loja: Loja, ca: CarrinhoAbandonado, produtos: Pick<Produto, 'nome'>[], vez: 1 | 2): Promise<boolean> {
  const link = `${urlDaLoja(env, loja)}/carrinho/voltar/${ca.token}`
  const sair = linkDescadastro(env, loja, 'c', ca.token)
  const primeiro = escaparHtml(ca.cliente_nome.split(' ')[0] ?? '')
  const oi = primeiro ? `Oi, ${primeiro}!` : 'Oi!'
  const lista = produtos.map((p) => `• ${escaparHtml(p.nome)}`).join('<br>')
  const nomeLoja = escaparHtml(loja.nome)
  return enviarEmail(env, {
    para: ca.cliente_email,
    nomeRemetente: loja.nome,
    responderPara: loja.email_contato || undefined,
    assunto: vez === 1 ? `Você esqueceu algo no carrinho da ${loja.nome}` : `Seu carrinho na ${loja.nome} ainda está guardado`,
    cabecalhos: cabecalhosDescadastro(sair),
    html: moldeEmail({
      cor: loja.cor_marca,
      titulo: vez === 1 ? 'Sua compra ficou pela metade' : 'Ainda dá tempo',
      paragrafos: [
        vez === 1
          ? `${oi} Você separou estes materiais na <strong>${nomeLoja}</strong> e não chegou a finalizar:`
          : `${oi} Guardamos o seu carrinho na <strong>${nomeLoja}</strong>, do jeito que você deixou:`,
        lista,
        ca.total_centavos > 0 ? `Total: <strong>${reais(ca.total_centavos)}</strong>. Os arquivos chegam no seu e-mail assim que o pagamento cair. Pix confirma em segundos.` : 'Os arquivos chegam no seu e-mail logo depois de finalizar.',
        'Se teve alguma dúvida ou problema para pagar, é só responder este e-mail.',
      ],
      botao: { texto: 'Voltar ao carrinho', url: link },
      rodape: `${nomeLoja} · Você recebeu este e-mail porque escreveu seu endereço no carrinho da loja. Mandamos no máximo dois lembretes. <a href="${escaparHtml(sair)}" style="color:#5b6468">Não quero mais receber</a>`,
    }),
  })
}
