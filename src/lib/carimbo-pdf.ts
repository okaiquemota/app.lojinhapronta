/**
 * Carimbo da compradora no PDF: uma linha discreta no rodapé de cada página
 * ("Comprado por Maria · maria@... · Pedido nº 12"), posta na hora do download.
 *
 * Como não pesa no Worker: o PDF original nunca é lido inteiro nem regravado.
 * Usa a "atualização incremental" do próprio formato PDF: o arquivo sai igual,
 * byte a byte, e no fim entram alguns objetos novos (a fonte, o texto do
 * carimbo e as páginas com o carimbo somado) e uma tabela nova apontando para
 * eles. Para montar isso basta ler, por pedaços do R2, o fim do arquivo, a
 * tabela de objetos e os objetos das páginas. Um PDF de 90 MB custa o mesmo
 * que um de 1 MB com o mesmo número de páginas.
 *
 * Regra de ouro: qualquer coisa estranha (PDF protegido por senha, tabela
 * quebrada, compressão que não conhecemos, demora) faz o download sair com o
 * arquivo original, sem carimbo. Nunca quebra a entrega.
 */
import { registrar } from './registro'

// ── leitura por pedaços ─────────────────────────────────────────────────────

/** Lê pedaços do arquivo. No Worker, cada pedaço é um GET com Range no R2. */
export type Leitor = { tamanho: number; ler(inicio: number, fim: number): Promise<Uint8Array> }

const BLOCO = 64 * 1024

/** Guarda os blocos já lidos: objetos vizinhos não viram outra ida ao R2. */
function comCache(fonte: Leitor): Leitor {
  const blocos = new Map<number, Promise<Uint8Array>>()
  const bloco = (n: number) => {
    let p = blocos.get(n)
    if (!p) {
      p = fonte.ler(n * BLOCO, Math.min(fonte.tamanho, (n + 1) * BLOCO))
      blocos.set(n, p)
    }
    return p
  }
  return {
    tamanho: fonte.tamanho,
    async ler(inicio, fim) {
      inicio = Math.max(0, inicio)
      fim = Math.min(fonte.tamanho, fim)
      if (fim <= inicio) return new Uint8Array(0)
      const primeiro = Math.floor(inicio / BLOCO)
      const ultimo = Math.floor((fim - 1) / BLOCO)
      const partes = await Promise.all(Array.from({ length: ultimo - primeiro + 1 }, (_, i) => bloco(primeiro + i)))
      const out = new Uint8Array(fim - inicio)
      let pos = 0
      partes.forEach((b, i) => {
        const base = (primeiro + i) * BLOCO
        const de = Math.max(inicio, base) - base
        const ate = Math.min(fim, base + b.length) - base
        out.set(b.subarray(de, ate), pos)
        pos += ate - de
      })
      return out
    },
  }
}

export function leitorDeBytes(bytes: Uint8Array): Leitor {
  return { tamanho: bytes.length, ler: async (i, f) => bytes.subarray(i, f) }
}

export function leitorDoR2(bucket: R2Bucket, key: string, tamanho: number): Leitor {
  return {
    tamanho,
    async ler(inicio, fim) {
      const obj = await bucket.get(key, { range: { offset: inicio, length: fim - inicio } })
      if (!obj) throw new Error('arquivo sumiu')
      return new Uint8Array(await obj.arrayBuffer())
    },
  }
}

/** bytes → string com 1 caractere por byte (latin1), para o analisador. */
function texto(b: Uint8Array): string {
  let s = ''
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192) as unknown as number[])
  return s
}

function bytesDe(s: string): Uint8Array {
  const b = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i) & 0xff
  return b
}

// ── valores do PDF ──────────────────────────────────────────────────────────

class Nome {
  constructor(readonly v: string) {}
}
class Ref {
  constructor(readonly n: number, readonly g: number) {}
}
/** Número, texto ou hexa guardados como vieram, para regravar sem mudar nada. */
class Bruto {
  constructor(readonly v: string) {}
}
type Dic = Map<string, Valor>
type Valor = Nome | Ref | Bruto | number | boolean | null | Valor[] | Dic

/** Chegou ao fim do pedaço lido no meio de um objeto: ler um pedaço maior. */
class FaltaTexto extends Error {}

const ESPACO = new Set([0, 9, 10, 12, 13, 32])
const DELIM = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%'])

class Analisador {
  pos: number
  constructor(
    readonly s: string,
    pos = 0,
    /** Fim real do arquivo dentro de s: depois dele, acabar não é "falta texto". */
    readonly fimDoArquivo = false,
  ) {
    this.pos = pos
  }

  private falta(): never {
    throw this.fimDoArquivo ? new Error('PDF terminou no meio de um objeto') : new FaltaTexto()
  }

  pularEspaco() {
    const s = this.s
    for (;;) {
      if (this.pos >= s.length) return
      const c = s.charCodeAt(this.pos)
      if (ESPACO.has(c)) this.pos++
      else if (c === 37) {
        // comentário até o fim da linha
        while (this.pos < s.length && s[this.pos] !== '\n' && s[this.pos] !== '\r') this.pos++
      } else return
    }
  }

  /** Próxima palavra solta (número ou palavra-chave), sem andar se for delimitador. */
  palavra(): string {
    this.pularEspaco()
    const ini = this.pos
    while (this.pos < this.s.length) {
      const ch = this.s[this.pos]
      if (ESPACO.has(ch.charCodeAt(0)) || DELIM.has(ch)) break
      this.pos++
    }
    if (this.pos >= this.s.length && !this.fimDoArquivo) this.falta()
    return this.s.slice(ini, this.pos)
  }

  espiar(n = 1): string {
    this.pularEspaco()
    if (this.pos + n > this.s.length) this.falta()
    return this.s.slice(this.pos, this.pos + n)
  }

  esperar(p: string) {
    const w = this.palavra()
    if (w !== p) throw new Error(`esperava ${p}, veio ${w.slice(0, 20)}`)
  }

  valor(): Valor {
    const c = this.espiar()
    if (c === '/') {
      const ini = this.pos++
      while (this.pos < this.s.length) {
        const ch = this.s[this.pos]
        if (ESPACO.has(ch.charCodeAt(0)) || DELIM.has(ch)) break
        this.pos++
      }
      if (this.pos >= this.s.length) this.falta()
      return new Nome(this.s.slice(ini + 1, this.pos))
    }
    if (c === '<') {
      if (this.espiar(2) === '<<') {
        this.pos += 2
        const d: Dic = new Map()
        for (;;) {
          if (this.espiar(2) === '>>') {
            this.pos += 2
            return d
          }
          const k = this.valor()
          if (!(k instanceof Nome)) throw new Error('chave de dicionário inválida')
          d.set(k.v, this.valor())
        }
      }
      const fim = this.s.indexOf('>', this.pos)
      if (fim < 0) this.falta()
      const v = new Bruto(this.s.slice(this.pos, fim + 1))
      this.pos = fim + 1
      return v
    }
    if (c === '(') {
      const ini = this.pos
      let nivel = 0
      for (;;) {
        if (this.pos >= this.s.length) this.falta()
        const ch = this.s[this.pos++]
        if (ch === '\\') this.pos++
        else if (ch === '(') nivel++
        else if (ch === ')' && --nivel === 0) break
      }
      return new Bruto(this.s.slice(ini, this.pos))
    }
    if (c === '[') {
      this.pos++
      const a: Valor[] = []
      for (;;) {
        if (this.espiar() === ']') {
          this.pos++
          return a
        }
        a.push(this.valor())
      }
    }
    const w = this.palavra()
    if (w === 'true') return true
    if (w === 'false') return false
    if (w === 'null') return null
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(w)) {
      // "12 0 R" é referência: olha adiante sem perder o lugar.
      if (/^\d+$/.test(w)) {
        const volta = this.pos
        const g = this.palavra()
        if (/^\d+$/.test(g) && this.palavra() === 'R') return new Ref(Number(w), Number(g))
        this.pos = volta
      }
      return new Bruto(w)
    }
    throw new Error(`valor inesperado: ${w.slice(0, 20)}`)
  }
}

function num(v: Valor | undefined): number {
  if (typeof v === 'number') return v
  if (v instanceof Bruto && /^[+-]?(\d+\.?\d*|\.\d+)$/.test(v.v)) return Number(v.v)
  return NaN
}

function serializar(v: Valor): string {
  if (v === null) return 'null'
  if (typeof v === 'boolean') return v ? 'true' : 'false'
  if (typeof v === 'number') return String(v)
  if (v instanceof Nome) return '/' + v.v
  if (v instanceof Ref) return `${v.n} ${v.g} R`
  if (v instanceof Bruto) return v.v
  if (Array.isArray(v)) return '[' + v.map(serializar).join(' ') + ']'
  let s = '<<'
  for (const [k, x] of v) s += `/${k} ${serializar(x)}\n`
  return s + '>>'
}

// ── tabela de objetos (xref) ────────────────────────────────────────────────

type Entrada = { tipo: 'normal'; pos: number; g: number } | { tipo: 'comprimido'; stm: number; idx: number } | { tipo: 'livre' }

type Objeto = { valor: Valor; dados?: Uint8Array }

async function inflar(dados: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate')
  const w = ds.writable.getWriter()
  w.write(dados).catch(() => {})
  w.close().catch(() => {})
  return new Uint8Array(await new Response(ds.readable).arrayBuffer())
}

/** Desfaz o "Predictor" PNG que as tabelas comprimidas costumam usar. */
function desfazerPreditor(d: Uint8Array, parms: Valor | undefined): Uint8Array {
  if (!(parms instanceof Map)) return d
  const pred = num(parms.get('Predictor'))
  if (!(pred > 1)) return d
  if (pred < 10) throw new Error('preditor TIFF não suportado')
  const cores = num(parms.get('Colors')) || 1
  const bits = num(parms.get('BitsPerComponent')) || 8
  const colunas = num(parms.get('Columns')) || 1
  const bpp = Math.max(1, Math.ceil((cores * bits) / 8))
  const linha = Math.ceil((cores * bits * colunas) / 8)
  const linhas = Math.floor(d.length / (linha + 1))
  const out = new Uint8Array(linhas * linha)
  for (let r = 0; r < linhas; r++) {
    const tipo = d[r * (linha + 1)]
    const src = r * (linha + 1) + 1
    const dst = r * linha
    for (let i = 0; i < linha; i++) {
      const x = d[src + i]
      const a = i >= bpp ? out[dst + i - bpp] : 0
      const b = r > 0 ? out[dst - linha + i] : 0
      const c = r > 0 && i >= bpp ? out[dst - linha + i - bpp] : 0
      let v: number
      if (tipo === 0) v = x
      else if (tipo === 1) v = x + a
      else if (tipo === 2) v = x + b
      else if (tipo === 3) v = x + ((a + b) >> 1)
      else if (tipo === 4) {
        const p = a + b - c
        const pa = Math.abs(p - a)
        const pb = Math.abs(p - b)
        const pc = Math.abs(p - c)
        v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
      } else throw new Error('filtro PNG desconhecido')
      out[dst + i] = v & 0xff
    }
  }
  return out
}

async function decodificar(dic: Dic, dados: Uint8Array): Promise<Uint8Array> {
  let filtro = dic.get('Filter')
  let parms = dic.get('DecodeParms')
  if (Array.isArray(filtro)) {
    if (filtro.length > 1) throw new Error('vários filtros')
    filtro = filtro[0]
    parms = Array.isArray(parms) ? parms[0] : parms
  }
  if (filtro === undefined || filtro === null) return dados
  if (!(filtro instanceof Nome) || filtro.v !== 'FlateDecode') throw new Error('filtro não suportado')
  return desfazerPreditor(await inflar(dados), parms)
}

class Documento {
  entradas = new Map<number, Entrada>()
  trailer: Dic = new Map()
  /** Onde começa a última tabela: vira o /Prev da nossa. */
  startxref = 0
  /** A última tabela é um "xref stream" (PDF 1.5+)? A nossa segue o mesmo jeito. */
  tabelaComprimida = false
  private objetos = new Map<number, Promise<Objeto>>()
  private fluxos = new Map<number, Promise<{ cab: number[]; corpo: string; first: number }>>()

  constructor(readonly leitor: Leitor) {}

  /** Lê e analisa a partir de `pos`, aumentando o pedaço até o objeto caber. */
  async analisar<T>(pos: number, fn: (a: Analisador) => T | Promise<T>, inicial = 4096): Promise<T> {
    let tam = inicial
    for (;;) {
      const fim = Math.min(this.leitor.tamanho, pos + tam)
      const s = texto(await this.leitor.ler(pos, fim))
      try {
        return await fn(new Analisador(s, 0, fim >= this.leitor.tamanho))
      } catch (e) {
        if (!(e instanceof FaltaTexto) || tam >= 16 * 1024 * 1024) throw e
        tam *= 4
      }
    }
  }

  async abrir() {
    const t = this.leitor.tamanho
    const cauda = texto(await this.leitor.ler(Math.max(0, t - 2048), t))
    const i = cauda.lastIndexOf('startxref')
    if (i < 0) throw new Error('sem startxref')
    const m = /^startxref\s+(\d+)/.exec(cauda.slice(i))
    if (!m) throw new Error('startxref ilegível')
    this.startxref = Number(m[1])
    const vistos = new Set<number>()
    let pos: number | null = this.startxref
    let primeira = true
    while (pos != null) {
      if (vistos.has(pos) || vistos.size > 200 || pos >= t) throw new Error('tabela em laço')
      vistos.add(pos)
      const { trailer, comprimida } = await this.lerTabela(pos)
      if (primeira) {
        this.trailer = trailer
        this.tabelaComprimida = comprimida
        primeira = false
      }
      // Arquivo "híbrido": a tabela comum aponta também para uma comprimida.
      const stm = num(trailer.get('XRefStm'))
      if (stm >= 0 && !vistos.has(stm)) {
        vistos.add(stm)
        await this.lerTabela(stm)
      }
      const prev = num(trailer.get('Prev'))
      pos = prev >= 0 ? prev : null
    }
  }

  /** Lê uma tabela; entradas já vistas (de tabelas mais novas) não são trocadas. */
  private async lerTabela(pos: number): Promise<{ trailer: Dic; comprimida: boolean }> {
    const inicio = texto(await this.leitor.ler(pos, pos + 32))
    if (/^\s*xref/.test(inicio)) {
      return this.analisar(
        pos,
        (a) => {
          const novas = new Map<number, Entrada>()
          a.esperar('xref')
          for (;;) {
            const w = a.palavra()
            if (w === 'trailer') break
            const ini = Number(w)
            const n = Number(a.palavra())
            if (!Number.isInteger(ini) || !Number.isInteger(n)) throw new Error('tabela ilegível')
            for (let k = 0; k < n; k++) {
              const off = Number(a.palavra())
              const g = Number(a.palavra())
              const tipo = a.palavra()
              if (!novas.has(ini + k)) novas.set(ini + k, tipo === 'n' ? { tipo: 'normal', pos: off, g } : { tipo: 'livre' })
            }
          }
          const trailer = a.valor()
          if (!(trailer instanceof Map)) throw new Error('trailer ilegível')
          for (const [k, e] of novas) if (!this.entradas.has(k)) this.entradas.set(k, e)
          return { trailer, comprimida: false }
        },
        64 * 1024,
      )
    }
    const { valor, dados } = await this.objetoEm(pos)
    if (!(valor instanceof Map) || !dados) throw new Error('tabela comprimida ilegível')
    const tipo = valor.get('Type')
    if (!(tipo instanceof Nome) || tipo.v !== 'XRef') throw new Error('não é tabela')
    const d = await decodificar(valor, dados)
    const W = valor.get('W')
    if (!Array.isArray(W) || W.length !== 3) throw new Error('W inválido')
    const [w0, w1, w2] = W.map(num)
    const idx = valor.get('Index')
    const faixas = Array.isArray(idx) ? idx.map(num) : [0, num(valor.get('Size'))]
    const passo = w0 + w1 + w2
    let p = 0
    const campo = (w: number) => {
      let v = 0
      for (let k = 0; k < w; k++) v = v * 256 + d[p++]
      return v
    }
    for (let f = 0; f + 1 < faixas.length; f += 2) {
      for (let k = 0; k < faixas[f + 1]; k++) {
        if (p + passo > d.length) throw new Error('tabela curta')
        const t = w0 ? campo(w0) : 1
        const a = campo(w1)
        const b = campo(w2)
        const n = faixas[f] + k
        if (this.entradas.has(n)) continue
        this.entradas.set(n, t === 1 ? { tipo: 'normal', pos: a, g: b } : t === 2 ? { tipo: 'comprimido', stm: a, idx: b } : { tipo: 'livre' })
      }
    }
    return { trailer: valor, comprimida: true }
  }

  /** Objeto "n g obj ... endobj" escrito no arquivo, a partir de `pos`. */
  private async objetoEm(pos: number, esperado?: number): Promise<Objeto> {
    const r = await this.analisar(pos, (a) => {
      const n = Number(a.palavra())
      a.palavra()
      a.esperar('obj')
      if (esperado != null && n !== esperado) throw new Error(`objeto ${esperado} fora do lugar`)
      const valor = a.valor()
      let dadosEm = -1
      if (valor instanceof Map) {
        a.pularEspaco()
        if (a.s.startsWith('stream', a.pos)) {
          let q = a.pos + 6
          if (a.s[q] === '\r') q++
          if (a.s[q] === '\n') q++
          dadosEm = pos + q
        } else if (a.pos + 6 > a.s.length && !a.fimDoArquivo) throw new FaltaTexto()
      }
      return { valor, dadosEm }
    })
    if (r.dadosEm < 0) return { valor: r.valor }
    const dic = r.valor as Dic
    const comp = num(await this.resolver(dic.get('Length')))
    if (!(comp >= 0) || r.dadosEm + comp > this.leitor.tamanho) throw new Error('Length inválido')
    return { valor: dic, dados: await this.leitor.ler(r.dadosEm, r.dadosEm + comp) }
  }

  objeto(n: number): Promise<Objeto> {
    let p = this.objetos.get(n)
    if (!p) {
      p = this.carregar(n)
      this.objetos.set(n, p)
    }
    return p
  }

  private async carregar(n: number): Promise<Objeto> {
    const e = this.entradas.get(n)
    if (!e || e.tipo === 'livre') return { valor: null }
    if (e.tipo === 'normal') return this.objetoEm(e.pos, n)
    const f = await this.fluxo(e.stm)
    const off = f.cab[e.idx * 2 + 1]
    if (f.cab[e.idx * 2] !== n || off == null) throw new Error('objeto comprimido fora do lugar')
    const a = new Analisador(f.corpo, f.first + off, true)
    return { valor: a.valor() }
  }

  private fluxo(n: number) {
    let p = this.fluxos.get(n)
    if (!p) {
      p = (async () => {
        const { valor, dados } = await this.objeto(n)
        if (!(valor instanceof Map) || !dados) throw new Error('ObjStm ilegível')
        const corpo = texto(await decodificar(valor, dados))
        const qtd = num(valor.get('N'))
        const first = num(valor.get('First'))
        const a = new Analisador(corpo, 0, true)
        const cab: number[] = []
        for (let i = 0; i < qtd * 2; i++) cab.push(Number(a.palavra()))
        return { cab, corpo, first }
      })()
      this.fluxos.set(n, p)
    }
    return p
  }

  async resolver(v: Valor | undefined): Promise<Valor | undefined> {
    for (let i = 0; v instanceof Ref && i < 20; i++) v = (await this.objeto(v.n)).valor
    return v
  }
}

// ── o carimbo ───────────────────────────────────────────────────────────────

/** Larguras da Helvetica (em milésimos do tamanho), códigos 32 a 126 e 160 a 255. */
const LARG_ASCII = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667,
  667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556,
  556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
]
const LARG_LATIN = [
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667,
  667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556, 556, 556,
  889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
]

/** Texto → códigos WinAnsi que a Helvetica padrão tem (acentos do português inclusos). */
function winAnsi(s: string): number[] {
  const out: number[] = []
  for (const ch of s.normalize('NFC')) {
    const c = ch.codePointAt(0)!
    if ((c >= 32 && c <= 126) || (c >= 160 && c <= 255)) out.push(c)
    else if (/\s/.test(ch)) out.push(32)
    else {
      const base = ch.normalize('NFD').replace(/[̀-ͯ]/g, '')
      const b = base.codePointAt(0) ?? 63
      out.push(base.length === 1 && b >= 32 && b <= 126 ? b : 63)
    }
  }
  return out
}

function largura(codigos: number[], tam: number): number {
  let m = 0
  for (const c of codigos) m += c <= 126 ? LARG_ASCII[c - 32] : LARG_LATIN[c - 160]
  return (m * tam) / 1000
}

function textoPdf(codigos: number[]): string {
  let s = '('
  for (const c of codigos) {
    if (c === 40 || c === 41 || c === 92) s += '\\' + String.fromCharCode(c)
    else if (c < 127) s += String.fromCharCode(c)
    else s += '\\' + c.toString(8).padStart(3, '0')
  }
  return s + ')'
}

export type DadosCarimbo = { nome: string; email: string; pedido: number | string; loja: string }

/** As partes da linha, da mais importante para a menos: sobra espaço, entram todas. */
export function partesDoCarimbo(d: DadosCarimbo): string[] {
  const limpa = (s: string) => s.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 120)
  return [
    `Comprado por ${limpa(d.nome)}`,
    limpa(d.email),
    `Pedido nº ${limpa(String(d.pedido))}`,
    limpa(d.loja),
    'Uso pessoal, proibido compartilhar',
  ].filter((p) => p && !/^\s*$/.test(p))
}

/** Linha que cabe na largura: diminui a letra até 5 pt e, se ainda faltar espaço, tira as últimas partes. */
function linhaQueCabe(partes: string[], larguraUtil: number): { codigos: number[]; tam: number } {
  for (let n = partes.length; n >= 1; n--) {
    const codigos = winAnsi(partes.slice(0, n).join('  ·  '))
    for (let tam = 7; tam >= 5; tam -= 0.5) if (largura(codigos, tam) <= larguraUtil) return { codigos, tam }
  }
  // Página estreitíssima: corta o próprio nome.
  const codigos = winAnsi(partes[0])
  while (codigos.length > 4 && largura(codigos, 5) > larguraUtil) codigos.pop()
  return { codigos, tam: 5 }
}

const FONTE = 'LPCarimboF'
const ESTADO = 'LPCarimboGS'

/**
 * Conteúdo do carimbo para uma página: linha centralizada a 9 pt da borda de
 * baixo, cinza e um pouco transparente. Respeita página girada (/Rotate) e a
 * área visível (/CropBox), para a linha sair sempre embaixo e na horizontal.
 */
function conteudoDoCarimbo(caixa: number[], giro: number, partes: string[]): string {
  const [x0, y0, x1, y1] = [Math.min(caixa[0], caixa[2]), Math.min(caixa[1], caixa[3]), Math.max(caixa[0], caixa[2]), Math.max(caixa[1], caixa[3])]
  const L = x1 - x0
  const A = y1 - y0
  const deitada = giro === 90 || giro === 270
  const largura_ = deitada ? A : L
  const m =
    giro === 90 ? [0, 1, -1, 0, x1, y0] : giro === 180 ? [-1, 0, 0, -1, x1, y1] : giro === 270 ? [0, -1, 1, 0, x0, y1] : [1, 0, 0, 1, x0, y0]
  const { codigos, tam } = linhaQueCabe(partes, Math.max(20, largura_ - 36))
  const x = (largura_ - largura(codigos, tam)) / 2
  const f = (n: number) => String(Math.round(n * 100) / 100)
  return (
    `\nq /${ESTADO} gs 0.35 g 0.35 G ${m.map(f).join(' ')} cm ` +
    `BT 0 Tr 0 Tc 0 Tw 100 Tz 0 Ts /${FONTE} ${f(tam)} Tf ${f(x)} 9 Td ${textoPdf(codigos)} Tj ET Q\n`
  )
}

function giroNormal(v: number): number {
  const g = ((Math.round(v / 90) * 90) % 360 + 360) % 360
  return Number.isFinite(g) ? g : 0
}

/**
 * Monta os bytes que vão no fim do PDF. Devolve null quando não dá para
 * carimbar com segurança (aí o download sai sem carimbo).
 */
export async function montarCarimbo(fonte: Leitor, dados: DadosCarimbo, maxPaginas = 3000): Promise<Uint8Array | null> {
  const leitor = comCache(fonte)
  if (leitor.tamanho < 64) return null
  if (!texto(await leitor.ler(0, 8)).startsWith('%PDF-')) return null
  const doc = new Documento(leitor)
  await doc.abrir()
  if (doc.trailer.has('Encrypt')) return null // protegido por senha: mexer quebraria
  const raiz = doc.trailer.get('Root')
  if (!(raiz instanceof Ref)) return null
  const catalogo = await doc.resolver(raiz)
  if (!(catalogo instanceof Map)) return null
  const paginasRef = catalogo.get('Pages')
  if (!(paginasRef instanceof Ref)) return null

  // Percorre a árvore de páginas levando o que as páginas herdam dos pais.
  type Pagina = { ref: Ref; dic: Dic; herdado: Map<string, Valor> }
  const paginas: Pagina[] = []
  const vistos = new Set<number>()
  const HERDA = ['Resources', 'MediaBox', 'CropBox', 'Rotate']
  async function visitar(ref: Ref, herdado: Map<string, Valor>, nivel: number): Promise<void> {
    if (vistos.has(ref.n) || nivel > 50) throw new Error('árvore de páginas em laço')
    vistos.add(ref.n)
    const no = (await doc.objeto(ref.n)).valor
    if (!(no instanceof Map)) throw new Error('página ilegível')
    const h = new Map(herdado)
    for (const k of HERDA) if (no.has(k)) h.set(k, no.get(k)!)
    const tipo = no.get('Type')
    const kids = await doc.resolver(no.get('Kids'))
    if (Array.isArray(kids) && !(tipo instanceof Nome && tipo.v === 'Page')) {
      const filhos = kids.filter((k): k is Ref => k instanceof Ref)
      // Pede os filhos juntos (ida ao R2 em paralelo), mas guarda na ordem.
      await Promise.all(filhos.map((k) => doc.objeto(k.n)))
      for (const k of filhos) await visitar(k, h, nivel + 1)
    } else {
      paginas.push({ ref, dic: no, herdado: h })
      if (paginas.length > maxPaginas) throw new Error('páginas demais')
    }
  }
  await visitar(paginasRef, new Map(), 0)
  if (!paginas.length) return null

  // Objetos novos começam depois do maior número que o arquivo já usa.
  let proximo = Math.max(num(doc.trailer.get('Size')) || 0, ...[...doc.entradas.keys()].map((k) => k + 1))
  const novos: { n: number; g: number; corpo: string }[] = []
  const novo = (corpo: string) => {
    const n = proximo++
    novos.push({ n, g: 0, corpo })
    return new Ref(n, 0)
  }
  const fluxo = (conteudo: string) => `<</Length ${conteudo.length}>>\nstream\n${conteudo}\nendstream`

  const fonteRef = novo('<</Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding>>')
  const estadoRef = novo('<</Type /ExtGState /ca 0.8 /CA 0.8>>')
  const abreRef = novo(fluxo('q'))
  const carimbos = new Map<string, Ref>()
  const partes = partesDoCarimbo(dados)

  for (const p of paginas) {
    const caixaV = (await doc.resolver(p.herdado.get('CropBox'))) ?? (await doc.resolver(p.herdado.get('MediaBox')))
    let caixa = Array.isArray(caixaV) ? await Promise.all(caixaV.map(async (v) => num(await doc.resolver(v)))) : []
    if (caixa.length !== 4 || caixa.some((v) => !Number.isFinite(v))) caixa = [0, 0, 612, 792]
    const giro = giroNormal(num(await doc.resolver(p.herdado.get('Rotate'))) || 0)
    // Recursos da página com a nossa fonte e a nossa transparência somadas.
    const recV = await doc.resolver(p.herdado.get('Resources'))
    const rec: Dic = recV instanceof Map ? new Map(recV) : new Map()
    const somar = async (chaveRec: string, nome: string, ref: Ref) => {
      const atual = await doc.resolver(rec.get(chaveRec))
      const m: Dic = atual instanceof Map ? new Map(atual) : new Map()
      m.set(nome, ref)
      rec.set(chaveRec, m)
    }
    await somar('Font', FONTE, fonteRef)
    await somar('ExtGState', ESTADO, estadoRef)

    // Conteúdo: "q" + o original + "Q" e o carimbo. O original fica isolado e
    // não muda a cor, a escala ou a posição do carimbo.
    const orig = p.dic.get('Contents')
    let lista: Valor[] = []
    if (orig instanceof Ref) {
      const alvo = await doc.objeto(orig.n)
      lista = Array.isArray(alvo.valor) ? alvo.valor : [orig]
    } else if (Array.isArray(orig)) lista = orig
    const temOriginal = lista.length > 0
    const chave = `${caixa.join(',')}|${giro}|${temOriginal}`
    let carimbo = carimbos.get(chave)
    if (!carimbo) {
      carimbo = novo(fluxo((temOriginal ? '\nQ' : '') + conteudoDoCarimbo(caixa, giro, partes)))
      carimbos.set(chave, carimbo)
    }
    const conteudos = temOriginal ? [abreRef, ...lista, carimbo] : [carimbo]

    const dic: Dic = new Map(p.dic)
    dic.set('Resources', rec)
    dic.set('Contents', conteudos)
    const entrada = doc.entradas.get(p.ref.n)
    novos.push({ n: p.ref.n, g: entrada?.tipo === 'normal' ? entrada.g : p.ref.g, corpo: serializar(dic) })
  }
  return escreverAtualizacao(doc, novos, proximo)
}

function escreverAtualizacao(doc: Documento, novos: { n: number; g: number; corpo: string }[], tamanhoNovo: number): Uint8Array {
  const base = doc.leitor.tamanho
  let s = '\n'
  const pos = new Map<number, { off: number; g: number }>()
  for (const o of novos) {
    pos.set(o.n, { off: base + s.length, g: o.g })
    s += `${o.n} ${o.g} obj\n${o.corpo}\nendobj\n`
  }
  const copia = ['Root', 'Info', 'ID']
    .filter((k) => doc.trailer.has(k))
    .map((k) => `/${k} ${serializar(doc.trailer.get(k)!)}`)
    .join(' ')
  // Agrupa números seguidos: cada grupo vira uma faixa da tabela.
  const nums = [...pos.keys()].sort((a, b) => a - b)
  const faixas: number[][] = []
  for (const n of nums) {
    const f = faixas[faixas.length - 1]
    if (f && f[f.length - 1] === n - 1) f.push(n)
    else faixas.push([n])
  }
  const xrefEm = base + s.length
  if (!doc.tabelaComprimida) {
    // A linha do objeto 0 (sempre livre) vem primeiro, como fazem os editores de PDF.
    s += 'xref\n0 1\n0000000000 65535 f\r\n'
    for (const f of faixas) {
      s += `${f[0]} ${f.length}\n`
      for (const n of f) s += `${String(pos.get(n)!.off).padStart(10, '0')} ${String(pos.get(n)!.g).padStart(5, '0')} n\r\n`
    }
    s += `trailer\n<</Size ${tamanhoNovo} ${copia} /Prev ${doc.startxref}>>\nstartxref\n${xrefEm}\n%%EOF\n`
    return bytesDe(s)
  }
  // Tabela comprimida (sem compressão de fato): ela mesma é um objeto.
  const propria = tamanhoNovo
  pos.set(propria, { off: xrefEm, g: 0 })
  const ultima = faixas[faixas.length - 1]
  if (ultima && ultima[ultima.length - 1] === propria - 1) ultima.push(propria)
  else faixas.push([propria])
  let linhas = ''
  for (const f of faixas)
    for (const n of f) {
      const { off, g } = pos.get(n)!
      linhas += String.fromCharCode(1, (off >>> 24) & 255, (off >>> 16) & 255, (off >>> 8) & 255, off & 255, (g >> 8) & 255, g & 255)
    }
  const index = faixas.map((f) => `${f[0]} ${f.length}`).join(' ')
  s +=
    `${propria} 0 obj\n<</Type /XRef /Size ${propria + 1} /W [1 4 2] /Index [${index}] ${copia} /Prev ${doc.startxref} /Length ${linhas.length}>>\n` +
    `stream\n${linhas}\nendstream\nendobj\nstartxref\n${xrefEm}\n%%EOF\n`
  return bytesDe(s)
}

/**
 * Para a rota de download: o corpo do original seguido do carimbo, ou null
 * para servir o original como está. Desiste em 10 s para não prender a
 * compradora esperando.
 */
export async function carimbarPdf(
  bucket: R2Bucket,
  key: string,
  tamanho: number,
  dados: DadosCarimbo,
): Promise<Uint8Array | null> {
  let relogio: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      montarCarimbo(leitorDoR2(bucket, key, tamanho), dados),
      new Promise<null>((ok) => {
        relogio = setTimeout(() => ok(null), 10_000)
      }),
    ])
  } catch (e) {
    registrar('erro', 'carimbo', { contexto: 'servindo sem carimbo', erro: e })
    return null
  } finally {
    if (relogio) clearTimeout(relogio)
  }
}

/** Junta o corpo original com os bytes do carimbo num fluxo só. */
export function emSequencia(corpo: ReadableStream<Uint8Array>, fim: Uint8Array): ReadableStream<Uint8Array> {
  const leitor = corpo.getReader()
  let acabou = false
  return new ReadableStream<Uint8Array>({
    async pull(ctl) {
      if (acabou) return
      const { done, value } = await leitor.read()
      if (!done) {
        ctl.enqueue(value)
        return
      }
      acabou = true
      ctl.enqueue(fim)
      ctl.close()
    },
    cancel(motivo) {
      return leitor.cancel(motivo)
    },
  })
}
