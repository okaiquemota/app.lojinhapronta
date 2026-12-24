/**
 * Domínio próprio da loja: cadastrar, conferir e tirar. O banco guarda o
 * domínio e o estado; a Cloudflare (src/lib/cloudflare.ts) faz o resto.
 *
 * O domínio só vira o endereço oficial da loja (links do painel, e-mails,
 * volta do pagamento) quando fica 'ativo'. Até lá, tudo segue no subdomínio.
 */
import type { Env, Loja } from '../tipos'
import { agora } from './formato'
import { apagarHostname, consultarHostname, criarHostname, hostnameAtivo, motivoPendente } from './cloudflare'
import { podeTerDominio } from './lojas'
import { registrar } from './registro'

export class ErroDominio extends Error {}

async function salvar(env: Env, lojaId: string, dominio: string | null, status: Loja['dominio_status'], cfId: string | null) {
  await env.DB.prepare('UPDATE lojas SET dominio = ?, dominio_status = ?, dominio_cf_id = ?, atualizada_em = ? WHERE id = ?')
    .bind(dominio, status, cfId, agora(), lojaId)
    .run()
}

/** Cadastra (ou troca) o domínio da loja. Devolve se já ficou pronto. */
export async function cadastrarDominio(env: Env, loja: Loja, dominio: string): Promise<{ ativo: boolean }> {
  // www.x e x são o mesmo domínio para a vitrine (lojaPorDominio).
  const semWww = dominio.replace(/^www\./, '')
  const outra = await env.DB.prepare('SELECT id FROM lojas WHERE id != ? AND (dominio = ? OR dominio = ?)')
    .bind(loja.id, semWww, `www.${semWww}`)
    .first<{ id: string }>()
  if (outra) throw new ErroDominio('Esse domínio já está em uso por outra loja. Se ele é seu, fale com o suporte.')

  // Primeiro o novo, depois o antigo: se a Cloudflare recusar o novo, a loja
  // continua no domínio que já funcionava.
  const h = await criarHostname(env, dominio)
  const ativo = hostnameAtivo(h)
  await salvar(env, loja.id, dominio, ativo ? 'ativo' : 'pendente', h.id)
  if (loja.dominio_cf_id && loja.dominio_cf_id !== h.id) {
    await apagarHostname(env, loja.dominio_cf_id).catch((e) => registrar('erro', 'dominio', { detalhe: `${loja.id}: apagar o antigo`, erro: e }))
  }
  return { ativo }
}

/** Pergunta à Cloudflare como está o domínio e atualiza o banco. */
export async function conferirDominio(env: Env, loja: Loja): Promise<{ ativo: boolean; motivo: string | null }> {
  if (!loja.dominio || !loja.dominio_cf_id) return { ativo: false, motivo: null }
  const h = await consultarHostname(env, loja.dominio_cf_id)
  if (!h) {
    // Sumiu do lado da Cloudflare: cadastra de novo, para a lojista não ficar presa.
    const novo = await criarHostname(env, loja.dominio)
    const ativo = hostnameAtivo(novo)
    await salvar(env, loja.id, loja.dominio, ativo ? 'ativo' : 'pendente', novo.id)
    return { ativo, motivo: motivoPendente(novo) }
  }
  const ativo = hostnameAtivo(h)
  const status = ativo ? 'ativo' : 'pendente'
  if (status !== loja.dominio_status) await salvar(env, loja.id, loja.dominio, status, h.id)
  return { ativo, motivo: ativo ? null : motivoPendente(h) }
}

export async function removerDominio(env: Env, loja: Loja): Promise<void> {
  if (loja.dominio_cf_id) await apagarHostname(env, loja.dominio_cf_id)
  await salvar(env, loja.id, null, null, null)
}

/**
 * Cron diário: confere os domínios pendentes (a lojista pode ter apontado e
 * não voltado ao painel), tira o domínio de quem saiu do plano que dá direito e
 * confere os ativos: domínio que deixou de apontar para cá volta a 'pendente',
 * e a loja atende no subdomínio em vez de mandar todo mundo para um endereço
 * morto. Só o certificado em renovação não derruba.
 */
export async function revisarDominios(env: Env): Promise<{ ativados: number; caidos: number; removidos: number }> {
  const r = await env.DB.prepare('SELECT * FROM lojas WHERE dominio IS NOT NULL').all<Loja>()
  let ativados = 0
  let caidos = 0
  let removidos = 0
  for (const loja of r.results) {
    try {
      if (!(await podeTerDominio(env, loja))) {
        await removerDominio(env, loja)
        removidos++
      } else if (loja.dominio_status !== 'ativo') {
        if ((await conferirDominio(env, loja)).ativo) ativados++
      } else if (loja.dominio_cf_id && (await consultarHostname(env, loja.dominio_cf_id))?.status !== 'active') {
        if (!(await conferirDominio(env, loja)).ativo) caidos++
      }
    } catch (e) {
      registrar('erro', 'dominio', { detalhe: loja.id, erro: e })
    }
  }
  return { ativados, caidos, removidos }
}
