#!/usr/bin/env node
/**
 * Aplica a aparência de uma loja a partir de uma pasta com aparencia.json e as
 * imagens: logo, ícone da aba, tema, banners, páginas e endereços antigos.
 * É o "preencher pelo painel" de uma vez, para a loja da casa (Kiwi) ou para
 * montar a loja de uma cliente.
 *
 *   node ferramentas/aparencia-loja.mjs --loja kiwi --pasta ferramentas/lojas/kiwi --local
 *   node ferramentas/aparencia-loja.mjs --loja kiwi --pasta ferramentas/lojas/kiwi --remote [--simular]
 *
 * Rodar de novo é seguro: o nome de cada imagem é o resumo do conteúdo, cada
 * banner tem id fixo (lugar + imagem) e a página é atualizada pelo endereço.
 * Banner que saiu do aparencia.json não é apagado: pause ou exclua no painel.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

const BUCKET = 'lojinha-pronta-arquivos'
const TIPOS = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif' }
const LUGARES = ['carrossel', 'meio', 'fim', 'produtos', 'pagina']

function argumentos(lista) {
  const a = { loja: null, pasta: null, modo: null, simular: false }
  for (let i = 0; i < lista.length; i++) {
    const v = lista[i]
    if (v === '--loja') a.loja = lista[++i]
    else if (v === '--pasta') a.pasta = lista[++i]
    else if (v === '--local' || v === '--remote') a.modo = v
    else if (v === '--simular') a.simular = true
    else throw new Error(`Argumento desconhecido: ${v}`)
  }
  if (!a.loja || !a.pasta || !a.modo) throw new Error('Uso: aparencia-loja.mjs --loja <endereço> --pasta <pasta> (--local | --remote) [--simular]')
  return a
}

const sql = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(Math.trunc(v)) : `'${String(v).replace(/'/g, "''")}'`)
const uuid = (texto) => {
  const h = createHash('sha256').update(texto).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}
const wrangler = (args) => execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] })
function consultar(modo, comando) {
  const saida = wrangler(['d1', 'execute', 'DB', modo, '--json', '--command', comando])
  return JSON.parse(saida.slice(saida.indexOf('[')))[0]?.results ?? []
}

async function main() {
  const a = argumentos(process.argv.slice(2))
  const cfg = JSON.parse(readFileSync(path.join(a.pasta, 'aparencia.json'), 'utf8'))
  const [loja] = consultar(a.modo, `SELECT id FROM lojas WHERE slug = ${sql(a.loja)}`)
  if (!loja) throw new Error(`Loja "${a.loja}" não existe.`)
  const envios = new Map()

  /** Imagem da pasta → chave img/<loja>/<uuid>.<ext> no R2 (sobe uma vez só). */
  const imagem = (nome) => {
    if (!nome) return null
    const arquivo = path.join(a.pasta, nome)
    if (!existsSync(arquivo)) throw new Error(`Imagem ${nome} não está na pasta.`)
    const ext = path.extname(nome).slice(1).toLowerCase()
    if (!TIPOS[ext]) throw new Error(`${nome}: use WEBP, PNG, JPG ou GIF.`)
    const key = `img/${loja.id}/${uuid(readFileSync(arquivo))}.${ext === 'jpeg' ? 'jpg' : ext}`
    envios.set(key, { arquivo, tipo: TIPOS[ext] })
    return key
  }

  const t = new Date().toISOString()
  const cmds = []
  const sets = []
  if (cfg.logo) sets.push(`logo_key = ${sql(imagem(cfg.logo))}`)
  if (cfg.icone) sets.push(`icone_key = ${sql(imagem(cfg.icone))}`)
  if (cfg.tema) sets.push(`tema = ${sql(JSON.stringify(cfg.tema))}`)
  for (const k of ['descricao', 'whatsapp', 'instagram', 'cor_marca', 'cor_destaque', 'chamada_titulo', 'chamada_texto', 'aviso', 'aviso_link']) {
    if (typeof cfg[k] === 'string') sets.push(`${k} = ${sql(cfg[k])}`)
  }
  if (sets.length) cmds.push(`UPDATE lojas SET ${sets.join(', ')}, atualizada_em = ${sql(t)} WHERE id = ${sql(loja.id)};`)

  for (const [i, p] of (cfg.paginas ?? []).entries()) {
    cmds.push(
      `INSERT INTO paginas (id, loja_id, titulo, slug, conteudo, no_menu, no_rodape, publicada, ordem, criada_em, atualizada_em) VALUES (` +
        [uuid(`${loja.id}/pagina/${p.slug}`), loja.id, p.titulo, p.slug, p.conteudo ?? ''].map(sql).join(', ') +
        `, ${p.no_menu ?? 1}, ${p.no_rodape ?? 1}, ${p.publicada ?? 1}, ${p.ordem ?? i}, ${sql(t)}, ${sql(t)})` +
        ` ON CONFLICT (loja_id, slug) DO UPDATE SET titulo = excluded.titulo, conteudo = excluded.conteudo, no_menu = excluded.no_menu,` +
        ` no_rodape = excluded.no_rodape, publicada = excluded.publicada, ordem = excluded.ordem, atualizada_em = excluded.atualizada_em;`,
    )
  }

  for (const [i, b] of (cfg.banners ?? []).entries()) {
    if (!LUGARES.includes(b.posicao)) throw new Error(`Banner ${b.imagem}: lugar "${b.posicao}" não existe (${LUGARES.join(', ')}).`)
    const paginaId = b.posicao === 'pagina' ? `(SELECT id FROM paginas WHERE loja_id = ${sql(loja.id)} AND slug = ${sql(b.pagina)})` : 'NULL'
    cmds.push(
      `INSERT OR REPLACE INTO banners (id, loja_id, posicao, pagina_id, imagem_key, imagem_celular_key, link, texto, ordem, ativo, criado_em) VALUES (` +
        `${sql(uuid(`${loja.id}/${b.posicao}/${b.pagina ?? ''}/${b.imagem}`))}, ${sql(loja.id)}, ${sql(b.posicao)}, ${paginaId}, ${sql(imagem(b.imagem))}, ${sql(imagem(b.celular))}, ` +
        `${sql(b.link ?? '')}, ${sql(b.texto ?? '')}, ${b.ordem ?? i + 1}, 1, ${sql(t)});`,
    )
  }

  for (const [de, para] of cfg.redirecionamentos ?? []) {
    cmds.push(`INSERT INTO redirecionamentos (loja_id, de, para) VALUES (${sql(loja.id)}, ${sql(de)}, ${sql(para)}) ON CONFLICT (loja_id, de) DO UPDATE SET para = excluded.para;`)
  }

  const script = cmds.join('\n') + '\n'
  if (a.simular) {
    console.log(`Enviaria ${envios.size} imagens:`)
    for (const k of envios.keys()) console.log(`  ${k}`)
    console.log('\nE rodaria no banco:\n' + script)
    return
  }
  // Imagens primeiro: o banco nunca aponta para imagem que não subiu.
  for (const [key, e] of envios) {
    wrangler(['r2', 'object', 'put', `${BUCKET}/${key}`, '--file', e.arquivo, '--content-type', e.tipo, a.modo])
    console.log(`  ↑ ${key}`)
  }
  const arq = path.join(mkdtempSync(path.join(tmpdir(), 'aparencia-')), 'aparencia.sql')
  writeFileSync(arq, script)
  wrangler(['d1', 'execute', 'DB', a.modo, '--file', arq, '--yes'])
  console.log(`\nPronto: aparência da loja "${a.loja}" aplicada (${cmds.length} comandos, ${envios.size} imagens).`)
}

main().catch((e) => {
  console.error(`\nErro: ${e.message}`)
  process.exit(1)
})
