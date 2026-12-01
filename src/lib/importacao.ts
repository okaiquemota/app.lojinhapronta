/**
 * Mudança de outra plataforma: lê a planilha de produtos (CSV) que a lojista
 * exportou de onde vendia antes e dá nome aos arquivos enviados de uma vez.
 *
 * Tudo aqui é puro (sem banco nem R2) para dar para testar com planilhas de
 * verdade: Nuvemshop (";" e HTML na descrição, uma linha por variação),
 * WooCommerce (WordPress) em português ou inglês, e o nosso modelo simples.
 */
import { centavosDeTexto, slugificar } from './formato'

/** Quantos produtos uma planilha pode trazer de uma vez. */
export const MAX_LINHAS_PLANILHA = 300
/** Quantos arquivos sobem num lote. */
export const MAX_ARQUIVOS_LOTE = 60
/** Tamanho máximo da planilha (CSV é texto: 2 MB são milhares de linhas). */
export const MAX_BYTES_PLANILHA = 2 * 1024 * 1024

/** Modelo que o painel oferece para baixar: uma linha de exemplo. */
export const MODELO_PLANILHA =
  'nome;preco;preco_antigo;categoria;resumo;descricao\r\n' +
  'Alfabeto ilustrado;19,90;29,90;Alfabetização;42 páginas para imprimir;Atividades com as letras do alfabeto, da A à Z.\r\n'

export type LinhaProduto = {
  linha: number
  nome: string
  preco: number
  precoDe: number | null
  categoria: string
  resumo: string
  descricao: string
}

export type ResultadoPlanilha = {
  produtos: LinhaProduto[]
  ignoradas: { linha: number; motivo: string }[]
  /** A planilha não tinha coluna de nome: provavelmente não é de produtos. */
  semColunaNome: boolean
}

/**
 * Bytes do arquivo → texto. O Excel brasileiro costuma salvar CSV em
 * Windows-1252, não em UTF-8: se o UTF-8 não fecha, lê byte a byte.
 */
export function decodificarPlanilha(bytes: ArrayBuffer | Uint8Array): string {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let texto: string
  try {
    texto = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(b)
  } catch {
    // Latin-1 cobre todas as letras acentuadas do português (0xC0 a 0xFF).
    let s = ''
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i])
    texto = s
  }
  return texto.replace(/^﻿/, '')
}

/** Separador pela primeira linha: ";" (Excel BR, Nuvemshop), "," ou tabulação. */
function separadorDe(texto: string): string {
  const primeira = texto.split(/\r?\n/, 1)[0] ?? ''
  const fora = primeira.replace(/"[^"]*"/g, '')
  const conta = (c: string) => fora.split(c).length - 1
  const opcoes = [';', ',', '\t'].map((c) => ({ c, n: conta(c) }))
  opcoes.sort((a, b) => b.n - a.n)
  return opcoes[0].n > 0 ? opcoes[0].c : ';'
}

/** CSV com aspas, aspas dobradas e quebra de linha dentro do campo. */
export function lerCsv(texto: string): string[][] {
  const sep = separadorDe(texto)
  const linhas: string[][] = []
  let linha: string[] = []
  let campo = ''
  let aspas = false
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i]
    if (aspas) {
      if (ch === '"') {
        if (texto[i + 1] === '"') {
          campo += '"'
          i++
        } else aspas = false
      } else campo += ch
      continue
    }
    if (ch === '"' && campo === '') aspas = true
    else if (ch === sep) {
      linha.push(campo)
      campo = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && texto[i + 1] === '\n') i++
      linha.push(campo)
      linhas.push(linha)
      linha = []
      campo = ''
    } else campo += ch
  }
  if (campo !== '' || linha.length) {
    linha.push(campo)
    linhas.push(linha)
  }
  return linhas.filter((l) => l.some((c) => c.trim() !== ''))
}

/** "Preço promocional" → "preco promocional": para comparar nome de coluna. */
function chave(t: string): string {
  return t
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Nomes de coluna que cada plataforma usa para a mesma coisa. */
const COLUNAS: Record<string, string[]> = {
  nome: ['nome', 'name', 'produto', 'nome do produto', 'titulo', 'title', 'product name'],
  preco: ['preco', 'price', 'regular price', 'preco normal', 'preco regular', 'valor', 'preco de venda', 'preco r'],
  promo: ['preco promocional', 'sale price', 'preco de oferta', 'preco em promocao', 'preco com desconto'],
  precoDe: ['preco antigo', 'preco de', 'preco riscado', 'compare at price', 'preco original'],
  categoria: ['categoria', 'categorias', 'category', 'categories'],
  resumo: ['resumo', 'descricao curta', 'short description', 'subtitulo', 'chamada'],
  descricao: ['descricao', 'description', 'descricao do produto', 'descricao completa', 'descricao detalhada'],
  tipo: ['tipo', 'type'],
}

function mapearColunas(cabecalho: string[]): Partial<Record<keyof typeof COLUNAS, number>> {
  const mapa: Partial<Record<keyof typeof COLUNAS, number>> = {}
  const chaves = cabecalho.map(chave)
  for (const [nome, apelidos] of Object.entries(COLUNAS) as [keyof typeof COLUNAS, string[]][]) {
    const i = chaves.findIndex((k) => apelidos.includes(k))
    if (i >= 0) mapa[nome] = i
  }
  return mapa
}

/** Descrição em HTML (Nuvemshop, WooCommerce) → texto do painel ("- " para lista). */
export function textoDeHtml(html: string): string {
  if (!/<[a-z!/][^>]*>/i.test(html)) return html.replace(/\r\n?/g, '\n').trim()
  return html
    .replace(/<\s*(script|style)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*br\s*\/?\s*>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n- ')
    .replace(/<\s*h[1-6][^>]*>/gi, '\n\n## ')
    .replace(/<\s*\/\s*(p|div|ul|ol|h[1-6])\s*>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** "Atividades > Alfabetização, Natal" → "Alfabetização": a mais específica da primeira. */
function categoriaDe(t: string): string {
  const primeira = t.split(/[,|]/)[0] ?? ''
  const partes = primeira.split('>').map((p) => p.trim()).filter(Boolean)
  return (partes[partes.length - 1] ?? '').slice(0, 60)
}

export function produtosDaPlanilha(texto: string): ResultadoPlanilha {
  const linhas = lerCsv(texto)
  const vazio: ResultadoPlanilha = { produtos: [], ignoradas: [], semColunaNome: true }
  if (!linhas.length) return vazio
  const col = mapearColunas(linhas[0])
  if (col.nome === undefined) return vazio
  const pega = (l: string[], k: keyof typeof COLUNAS) => (col[k] === undefined ? '' : (l[col[k]!] ?? '').trim())

  const produtos: LinhaProduto[] = []
  const ignoradas: ResultadoPlanilha['ignoradas'] = []
  const vistos = new Set<string>()
  for (let i = 1; i < linhas.length; i++) {
    const l = linhas[i]
    const n = i + 1 // número da linha como a planilha mostra
    const nome = pega(l, 'nome').replace(/\s+/g, ' ').slice(0, 120)
    // Nuvemshop: a variação vem numa linha a mais, sem nome. WooCommerce: tipo "variation".
    if (!nome) continue
    if (/^(variation|variacao)$/.test(chave(pega(l, 'tipo')))) continue
    if (produtos.length >= MAX_LINHAS_PLANILHA) {
      ignoradas.push({ linha: n, motivo: `passou de ${MAX_LINHAS_PLANILHA} produtos; importe o resto numa segunda planilha` })
      continue
    }
    const slug = slugificar(nome)
    if (vistos.has(slug)) {
      ignoradas.push({ linha: n, motivo: `“${nome}” já apareceu antes na planilha` })
      continue
    }
    const normal = centavosDeTexto(pega(l, 'preco'))
    const promo = centavosDeTexto(pega(l, 'promo'))
    const antigo = centavosDeTexto(pega(l, 'precoDe'))
    let preco = normal
    let precoDe = antigo && normal && antigo > normal ? antigo : null
    if (promo && normal && promo < normal) {
      preco = promo
      precoDe = normal
    } else if (promo && !normal) preco = promo
    if (preco === null) {
      ignoradas.push({ linha: n, motivo: `“${nome}” está sem preço` })
      continue
    }
    if (preco > 0 && preco < 100) {
      ignoradas.push({ linha: n, motivo: `“${nome}” custa menos de R$ 1,00, e o Mercado Pago não cobra abaixo disso` })
      continue
    }
    vistos.add(slug)
    const resumo = textoDeHtml(pega(l, 'resumo')).replace(/\s+/g, ' ').slice(0, 200)
    produtos.push({
      linha: n,
      nome,
      preco,
      precoDe,
      categoria: categoriaDe(pega(l, 'categoria')),
      resumo,
      descricao: textoDeHtml(pega(l, 'descricao')).slice(0, 6000),
    })
  }
  return { produtos, ignoradas, semColunaNome: false }
}

/** "apostila_natal-3ano (final).pdf" → "Apostila natal 3ano (final)". */
export function nomeDoArquivo(arquivo: string): string {
  const semPasta = arquivo.split(/[\\/]/).pop() ?? arquivo
  const semExt = semPasta.replace(/\.[A-Za-z0-9]{1,5}$/, '')
  const limpo = semExt.replace(/_+/g, ' ').replace(/(\S)-(?=\S)/g, '$1 ').replace(/\s+/g, ' ').trim()
  const nome = limpo || 'Produto'
  // Tudo minúsculo (comum em nome de arquivo) ganha a primeira letra maiúscula.
  const final = nome === nome.toLowerCase() ? nome.charAt(0).toUpperCase() + nome.slice(1) : nome
  return final.slice(0, 120)
}

/** Chave para casar arquivo, capa e produto: "Alfabeto-Ilustrado.pdf" = "alfabeto ilustrado.jpg" = produto "Alfabeto ilustrado". */
export function chaveDoArquivo(arquivo: string): string {
  return slugificar(nomeDoArquivo(arquivo))
}

const EXT_IMAGEM = /\.(jpe?g|png|webp)$/i

export function ehImagem(nome: string): boolean {
  return EXT_IMAGEM.test(nome)
}

export type ArquivoDoLote = { key: string; nome: string; tamanho: number; original: string }
export type GrupoDoLote = { chave: string; nome: string; arquivo: ArquivoDoLote; capa: string | null }

/**
 * Junta o lote: cada arquivo que não é imagem vira um produto; a imagem com o
 * mesmo nome vira a capa dele. Imagem sem par sobra (e é apagada).
 */
export function agruparLote(arquivos: ArquivoDoLote[], imagens: { key: string; original: string }[]): { grupos: GrupoDoLote[]; sobras: string[] } {
  const capas = new Map<string, string>()
  const sobras: string[] = []
  for (const img of imagens) {
    const k = chaveDoArquivo(img.original)
    if (capas.has(k)) sobras.push(img.key)
    else capas.set(k, img.key)
  }
  const grupos: GrupoDoLote[] = []
  const usadas = new Set<string>()
  for (const a of arquivos) {
    const k = chaveDoArquivo(a.original)
    // Dois PDFs com o mesmo nome: só o primeiro leva a capa (cada produto tem as suas imagens).
    const capa = usadas.has(k) ? null : (capas.get(k) ?? null)
    if (capa) usadas.add(k)
    grupos.push({ chave: k, nome: nomeDoArquivo(a.original), arquivo: a, capa })
  }
  for (const [k, key] of capas) if (!usadas.has(k)) sobras.push(key)
  return { grupos, sobras }
}
