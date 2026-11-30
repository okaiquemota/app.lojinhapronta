#!/usr/bin/env node
/**
 * Importa os produtos próprios de uma loja feita pela "fábrica" (repo
 * app.lojadokiwi) para uma loja que já existe na Lojinha Pronta.
 *
 *   node ferramentas/importar-loja.mjs --loja kiwi --origem ../app.lojadokiwi --local
 *   node ferramentas/importar-loja.mjs --loja kiwi --origem ../app.lojadokiwi --remote
 *   node ferramentas/importar-loja.mjs ... --so planner-2027      (um produto só)
 *   node ferramentas/importar-loja.mjs ... --simular              (mostra o que faria)
 *   node ferramentas/importar-loja.mjs ... --so-novos             (só os que ainda não estão na loja)
 *
 * A loja precisa existir antes (cadastro normal). O script:
 *   - cria as categorias que os produtos usam (ou só renomeia, se já existem);
 *   - sobe capa e galeria para img/<loja>/<hash em forma de uuid>.webp e o PDF para
 *     arq/<loja>/<produto>-<hash>/<nome.pdf>. O nome leva o hash do conteúdo:
 *     a imagem é servida com cache "immutable", e um PDF novo não pode
 *     sobrescrever a cópia que os pedidos antigos guardam;
 *   - cria ou atualiza cada produto pelo endereço (slug = id da fábrica), então
 *     rodar de novo é seguro e é como a tarefa semanal publica produto novo.
 *
 * O PDF vem de fabrica/saida/ (fica fora do Git). Se não estiver lá, com
 * --remote ele é baixado do cofre antigo (bucket lojadokiwi-produtos).
 *
 * Produtos parceiros (link da Kiwify, sem arquivo) não entram: a plataforma
 * não vende produto sem arquivo.
 *
 * Também grava os endereços do site antigo (tabela redirecionamentos), para o
 * link velho do Google e do WhatsApp levar à página nova: produto próprio vai
 * para o produto, parceiro e categoria sem produto vão para /produtos.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import vm from 'node:vm'

const BUCKET = 'lojinha-pronta-arquivos'
const COFRE_ANTIGO = 'lojadokiwi-produtos'
const LIMITE_DOWNLOADS = 30

// ───────────────────────────────────────────── argumentos

function argumentos(lista) {
  const a = { loja: null, origem: null, modo: null, so: null, simular: false, soNovos: false }
  for (let i = 0; i < lista.length; i++) {
    const v = lista[i]
    if (v === '--loja') a.loja = lista[++i]
    else if (v === '--origem') a.origem = lista[++i]
    else if (v === '--so') a.so = lista[++i]
    else if (v === '--local' || v === '--remote') a.modo = v
    else if (v === '--simular') a.simular = true
    else if (v === '--so-novos') a.soNovos = true
    else throw new Error(`Argumento desconhecido: ${v}`)
  }
  if (!a.loja || !a.origem || !a.modo) {
    throw new Error('Uso: importar-loja.mjs --loja <endereço> --origem <pasta do repo> (--local | --remote) [--so <id> | --so-novos] [--simular]')
  }
  return a
}

// ───────────────────────────────────────────── conversões (exportadas para os testes)

export function sql(v) {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'number') return String(Math.trunc(v))
  return `'${String(v).replace(/'/g, "''")}'`
}

/** "diaDosNamorados" → "dia-dos-namorados"; "cristao" → "cristao". */
export function slugCategoria(chave) {
  return chave
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * As seções da página de produto da Kiwi viram o texto simples da plataforma
 * (src/lib/texto.tsx): "## " é subtítulo e "- " é item de lista.
 */
export function descricaoPlataforma(p) {
  const partes = []
  if (p.descricaoDetalhada || p.descricao) partes.push(p.descricaoDetalhada || p.descricao)
  const secoes = [
    ['O que vem no arquivo', p.itens],
    ['Ideal para', p.idealPara],
    // O botão da vitrine da plataforma se chama "Comprar agora".
    ['Como usar', p.comoUsar?.map((l) => l.replace(/Clique em "[^"]*"/, 'Clique em "Comprar agora"'))],
    ['Observações', p.observacoes],
  ]
  for (const [titulo, itens] of secoes) {
    if (Array.isArray(itens) && itens.length) partes.push(`## ${titulo}\n${itens.map((i) => `- ${i}`).join('\n')}`)
  }
  return partes.join('\n\n').slice(0, 6000)
}

export function resumoPlataforma(p) {
  const r = p.subtitulo || ''
  return r.slice(0, 200)
}

/** Mesma regra de src/lib/redirecionamentos.ts (o teste confere que batem). */
const RASTREIO = /^(utm_.+|fbclid|gclid|igshid|mc_cid|mc_eid|_ga|srsltid)$/i
export function chaveRedirecionamento(caminho, consulta = '') {
  const pares = [...new URLSearchParams(consulta)].filter(([k]) => !RASTREIO.test(k)).sort(([a], [b]) => a.localeCompare(b))
  const q = new URLSearchParams(pares).toString()
  const c = caminho.replace(/\/index\.html$/i, '/') || '/'
  return q ? `${c}?${q}` : c
}

/** Endereço do produto no site antigo (criarSlug do script.js da Kiwi). */
export function slugAntigo(p) {
  return String(p.slug || `${p.nome}-${p.subtitulo}`)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/**
 * Pares [endereço antigo, endereço novo] do site da fábrica.
 * `proprios`: produtos importados ({ id, site }); `parceiros`: os do produtos.js;
 * `categorias`: chave → nome, do produtos.js.
 */
export function redirecionamentosAntigos({ proprios, parceiros, categorias }) {
  const pares = new Map([
    ['/produtos/', '/produtos'],
    ['/duvidas/', '/contato'],
    ['/termos-de-uso/', '/termos-de-uso'],
    ['/pedido/', '/meus-pedidos'],
  ])
  const comProduto = new Set(proprios.map((p) => p.site.categoria))
  for (const chave of new Set([...Object.keys(categorias), ...comProduto])) {
    pares.set(chaveRedirecionamento('/produtos/', `cat=${chave}`), comProduto.has(chave) ? `/categoria/${slugCategoria(chave)}` : '/produtos')
  }
  for (const p of parceiros) pares.set(chaveRedirecionamento('/produtos/', `produto=${slugAntigo(p)}`), '/produtos')
  for (const p of proprios) pares.set(chaveRedirecionamento('/produtos/', `produto=${slugAntigo(p.site)}`), `/produto/${p.id}`)
  return [...pares]
}

const hash = (buf) => createHash('sha256').update(buf).digest('hex').slice(0, 16)

/** Nome da imagem no formato de UUID: é o único que a vitrine serve (servirImagem). */
const hashUuid = (buf) => {
  const h = createHash('sha256').update(buf).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`
}

function tipoImagem(arquivo) {
  const ext = path.extname(arquivo).slice(1).toLowerCase()
  return { ext: ext === 'jpeg' ? 'jpg' : ext, tipo: { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }[ext] }
}

// ───────────────────────────────────────────── wrangler

function wrangler(args, opcoes = {}) {
  return execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], ...opcoes })
}

function consultar(modo, comando) {
  const saida = wrangler(['d1', 'execute', 'DB', modo, '--json', '--command', comando])
  const json = JSON.parse(saida.slice(saida.indexOf('[')))
  return json[0]?.results ?? []
}

// ───────────────────────────────────────────── principal

/** Catálogo do site antigo (produtos.js): categorias e produtos parceiros. */
function lerSiteAntigo(origem) {
  const arq = path.join(origem, 'produtos.js')
  if (!existsSync(arq)) return { categorias: {}, parceiros: [] }
  const ctx = { window: {} }
  vm.runInNewContext(readFileSync(arq, 'utf8'), ctx)
  return { categorias: ctx.window.categoriasLojadoKiwi || {}, parceiros: ctx.window.produtosLojadoKiwi || [] }
}

async function main() {
  const a = argumentos(process.argv.slice(2))
  const origem = path.resolve(a.origem)
  const catalogo = JSON.parse(readFileSync(path.join(origem, 'fabrica', 'catalogo.json'), 'utf8'))
  const antigo = lerSiteAntigo(origem)
  const nomesCategorias = antigo.categorias

  const [loja] = consultar(a.modo, `SELECT id FROM lojas WHERE slug = ${sql(a.loja)}`)
  if (!loja) throw new Error(`Loja "${a.loja}" não existe ${a.modo === '--local' ? 'no banco local' : 'em produção'}. Crie pelo cadastro antes.`)
  const lojaId = loja.id

  const existentes = new Map(
    consultar(a.modo, `SELECT id, slug FROM produtos WHERE loja_id = ${sql(lojaId)}`).map((r) => [r.slug, r.id]),
  )

  const temp = mkdtempSync(path.join(tmpdir(), 'importar-'))
  const envios = [] // { key, arquivo, tipo }
  const comandos = []
  const categoriasUsadas = new Map()
  const t = new Date().toISOString()

  // --so-novos: só o que ainda não existe na loja. É o modo da rodada diária:
  // traz o produto novo da semana sem desfazer o que a lojista mudou no painel.
  const ids = Object.keys(catalogo.produtos).filter((id) => (!a.so || id === a.so) && (!a.soNovos || !existentes.has(id)))
  if (!ids.length) {
    if (a.soNovos) {
      console.log('Nenhum produto novo: a loja já tem todos os do catálogo.')
      return
    }
    throw new Error(a.so ? `Produto "${a.so}" não está no catalogo.json.` : 'catalogo.json sem produtos.')
  }

  for (const id of ids) {
    const c = catalogo.produtos[id]
    const p = c.site
    const arquivo = c.arquivos?.[0]
    if (!arquivo) {
      console.log(`  - ${id}: sem PDF no catálogo, pulado`)
      continue
    }

    // PDF: da saída da fábrica ou do cofre antigo.
    let pdf = path.join(origem, arquivo.local)
    if (!existsSync(pdf)) {
      if (a.modo !== '--remote') throw new Error(`${id}: PDF não encontrado em ${arquivo.local}. Rode a fábrica (node fabrica/construir.mjs ${id}) ou use --remote para baixar do cofre antigo.`)
      pdf = path.join(temp, arquivo.nome)
      wrangler(['r2', 'object', 'get', `${COFRE_ANTIGO}/${arquivo.chave}`, '--file', pdf, '--remote'])
    }
    const bytesPdf = readFileSync(pdf)
    const keyPdf = `arq/${lojaId}/${id}-${hash(bytesPdf)}/${arquivo.nome}`
    envios.push({ key: keyPdf, arquivo: pdf, tipo: 'application/pdf' })

    // Capa primeiro, depois a galeria.
    const imagens = []
    for (const rel of [p.imagem, ...(p.galeria || [])].filter(Boolean)) {
      const caminho = path.join(origem, rel)
      if (!existsSync(caminho)) throw new Error(`${id}: imagem ${rel} não existe.`)
      const { ext, tipo } = tipoImagem(caminho)
      if (!tipo) throw new Error(`${id}: imagem ${rel} precisa ser WEBP, PNG ou JPG.`)
      const key = `img/${lojaId}/${hashUuid(readFileSync(caminho))}.${ext}`
      envios.push({ key, arquivo: caminho, tipo })
      imagens.push(key)
    }

    const catSlug = slugCategoria(p.categoria)
    categoriasUsadas.set(catSlug, nomesCategorias[p.categoria]?.nome || p.categoriaNome || p.categoria)
    const categoriaId = `(SELECT id FROM categorias WHERE loja_id = ${sql(lojaId)} AND slug = ${sql(catSlug)})`

    const campos = {
      nome: p.nome,
      resumo: resumoPlataforma(p),
      descricao: descricaoPlataforma(p),
      preco_centavos: c.precoCentavos,
      imagens: JSON.stringify(imagens),
      arquivo_key: keyPdf,
      arquivo_nome: arquivo.nome,
      arquivo_tamanho: bytesPdf.length,
      limite_downloads: LIMITE_DOWNLOADS,
      destaque: p.mostrarNaInicial ? 1 : 0,
    }

    const atual = existentes.get(id)
    if (atual) {
      const sets = Object.entries(campos).map(([k, v]) => `${k} = ${sql(v)}`)
      comandos.push(
        `UPDATE produtos SET ${sets.join(', ')}, categoria_id = ${categoriaId}, ativo = 1, arquivado = 0, atualizado_em = ${sql(t)} WHERE id = ${sql(atual)};`,
      )
      console.log(`  ~ ${id}: atualiza`)
    } else {
      const cols = ['id', 'loja_id', 'categoria_id', 'slug', ...Object.keys(campos), 'ativo', 'criado_em', 'atualizado_em']
      const vals = [sql(randomUUID()), sql(lojaId), categoriaId, sql(id), ...Object.values(campos).map(sql), '1', sql(t), sql(t)]
      comandos.push(`INSERT INTO produtos (${cols.join(', ')}) VALUES (${vals.join(', ')});`)
      console.log(`  + ${id}: novo`)
    }
  }

  // Categorias antes dos produtos (o produto procura a categoria pelo endereço).
  const cats = [...categoriasUsadas].map(
    ([slug, nome], i) =>
      `INSERT INTO categorias (id, loja_id, nome, slug, ordem) VALUES (${sql(randomUUID())}, ${sql(lojaId)}, ${sql(nome)}, ${sql(slug)}, ${i + 1})` +
      ` ON CONFLICT (loja_id, slug) DO UPDATE SET nome = excluded.nome;`,
  )
  // Endereços do site antigo: só com o catálogo inteiro, para nenhum produto
  // próprio cair em /produtos por não estar nesta rodada.
  const redirs = a.so || a.soNovos
    ? []
    : redirecionamentosAntigos({
        proprios: ids.filter((id) => catalogo.produtos[id].arquivos?.length).map((id) => ({ id, site: catalogo.produtos[id].site })),
        parceiros: antigo.parceiros,
        categorias: nomesCategorias,
      }).map(
        ([de, para]) =>
          `INSERT INTO redirecionamentos (loja_id, de, para) VALUES (${sql(lojaId)}, ${sql(de)}, ${sql(para)}) ON CONFLICT (loja_id, de) DO UPDATE SET para = excluded.para;`,
      )
  const script = [...cats, ...comandos, ...redirs].join('\n') + '\n'

  if (a.simular) {
    console.log(`\nEnviaria ${envios.length} arquivos para o R2:`)
    for (const e of envios) console.log(`  ${e.key}`)
    console.log('\nE rodaria no banco:\n' + script)
    return
  }

  // Arquivos primeiro: um produto ativo apontando para PDF que não subiu venderia sem entregar.
  for (const e of envios) {
    wrangler(['r2', 'object', 'put', `${BUCKET}/${e.key}`, '--file', e.arquivo, '--content-type', e.tipo, a.modo])
    console.log(`  ↑ ${e.key}`)
  }
  const arqSql = path.join(temp, 'importar.sql')
  writeFileSync(arqSql, script)
  wrangler(['d1', 'execute', 'DB', a.modo, '--file', arqSql, '--yes'])
  console.log(`\nPronto: ${comandos.length} produto(s) e ${redirs.length} endereço(s) antigo(s) na loja "${a.loja}".`)
}

// Só roda quando chamado direto (os testes importam as conversões, empacotadas).
if (path.basename(process.argv[1] || '') === 'importar-loja.mjs') {
  main().catch((e) => {
    console.error(`\nErro: ${e.message}`)
    process.exit(1)
  })
}
