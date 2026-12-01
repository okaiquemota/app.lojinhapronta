import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { leitorDeBytes, montarCarimbo, partesDoCarimbo } from '../src/lib/carimbo-pdf'

const dados = { nome: 'Maria José', email: 'maria@exemplo.com', pedido: 42, loja: 'Loja da Prô' }
const latin = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
const txt = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('')
const juntar = (...p: Uint8Array[]) => {
  const out = new Uint8Array(p.reduce((s, x) => s + x.length, 0))
  let i = 0
  for (const x of p) (out.set(x, i), (i += x.length))
  return out
}

/** PDF simples com tabela comum: n páginas, a última girada 90°. */
function pdfComum(paginas: number, extraTrailer = ''): Uint8Array {
  let s = '%PDF-1.4\n'
  const pos: number[] = []
  const obj = (n: number, corpo: string) => {
    pos[n] = s.length
    s += `${n} 0 obj\n${corpo}\nendobj\n`
  }
  const conteudo = 'BT /F1 12 Tf 72 700 Td (Ola) Tj ET'
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>')
  const kids = Array.from({ length: paginas }, (_, i) => `${5 + i} 0 R`).join(' ')
  obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${paginas} /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> >>`)
  obj(3, `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`)
  obj(4, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  for (let i = 0; i < paginas; i++) obj(5 + i, `<< /Type /Page /Parent 2 0 R /Contents 3 0 R${i === paginas - 1 ? ' /Rotate 90' : ''} >>`)
  const total = 5 + paginas
  const xref = s.length
  s += `xref\n0 ${total}\n0000000000 65535 f \n`
  for (let n = 1; n < total; n++) s += `${String(pos[n]).padStart(10, '0')} 00000 n \n`
  s += `trailer\n<< /Size ${total} /Root 1 0 R ${extraTrailer}>>\nstartxref\n${xref}\n%%EOF\n`
  return latin(s)
}

/** PDF 1.5: páginas dentro de um ObjStm e tabela comprimida com preditor PNG. */
function pdfComprimido(): Uint8Array {
  let s = '%PDF-1.5\n'
  const pos: number[] = []
  const obj = (n: number, corpo: string) => {
    pos[n] = s.length
    s += `${n} 0 obj\n${corpo}\nendobj\n`
  }
  const conteudo = 'BT /F1 12 Tf 72 700 Td (Ola) Tj ET'
  obj(5, `<< /Length ${conteudo.length} >>\nstream\n${conteudo}\nendstream`)
  obj(6, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 /MediaBox [0 0 595 842] >>',
    '<< /Type /Page /Parent 2 0 R /Contents [5 0 R] /Resources << /Font << /F1 6 0 R >> >> >>',
  ]
  let cab = ''
  let corpo = ''
  objs.forEach((o, i) => {
    cab += `${i + 1} ${corpo.length} `
    corpo += o + '\n'
  })
  const z = txt(deflateSync(latin(cab + corpo)))
  obj(7, `<< /Type /ObjStm /N 3 /First ${cab.length} /Filter /FlateDecode /Length ${z.length} >>\nstream\n${z}\nendstream`)
  const xref = s.length
  const linhas: number[][] = [[0, 0, 0, 0, 0, 0xff, 0xff]]
  for (let i = 0; i < 3; i++) linhas.push([2, 0, 0, 0, 7, 0, i])
  linhas.push([0, 0, 0, 0, 0, 0, 0])
  for (const n of [5, 6, 7, 8]) {
    const p = n === 8 ? xref : pos[n]
    linhas.push([1, (p >>> 24) & 255, (p >>> 16) & 255, (p >>> 8) & 255, p & 255, 0, 0])
  }
  // Preditor PNG "Up": cada linha guarda a diferença para a de cima.
  const cru: number[] = []
  linhas.forEach((l, r) => cru.push(2, ...l.map((v, i) => (v - (r ? linhas[r - 1][i] : 0)) & 255)))
  const zx = txt(deflateSync(Uint8Array.from(cru)))
  s += `8 0 obj\n<< /Type /XRef /Size 9 /W [1 4 2] /Root 1 0 R /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 7 >> /Length ${zx.length} >>\nstream\n${zx}\nendstream\nendobj\nstartxref\n${xref}\n%%EOF\n`
  return latin(s)
}

describe('carimbo da compradora no PDF', () => {
  it('carimba todas as páginas de um PDF com tabela comum', async () => {
    const pdf = pdfComum(3)
    const extra = await montarCarimbo(leitorDeBytes(pdf), dados)
    assert.ok(extra)
    const t = txt(extra!)
    assert.match(t, /Comprado por Maria Jos\\351/)
    assert.match(t, /maria@exemplo\.com/)
    // As 3 páginas regravadas com o mesmo número, e o original intacto como /Prev.
    for (const n of [5, 6, 7]) assert.match(t, new RegExp(`\\n${n} 0 obj\\n`))
    assert.match(t, /\/Prev \d+/)
    assert.match(t, /xref\n0 1\n0000000000 65535 f/)
    // Página girada ganha um carimbo próprio (outra orientação).
    assert.equal((t.match(/BT 0 Tr/g) ?? []).length, 2)
  })

  it('aceita carimbar de novo um PDF já carimbado (atualização sobre atualização)', async () => {
    const pdf = pdfComum(2)
    const um = juntar(pdf, (await montarCarimbo(leitorDeBytes(pdf), dados))!)
    const dois = await montarCarimbo(leitorDeBytes(um), { ...dados, nome: 'Outra Pessoa' })
    assert.ok(dois)
    assert.match(txt(dois!), /Outra Pessoa/)
  })

  it('lê páginas dentro de ObjStm com tabela comprimida e responde no mesmo formato', async () => {
    const pdf = pdfComprimido()
    const extra = await montarCarimbo(leitorDeBytes(pdf), dados)
    assert.ok(extra)
    const t = txt(extra!)
    assert.match(t, /\n3 0 obj\n/)
    assert.match(t, /\/Type \/XRef/)
    assert.match(t, /\/Contents \[\d+ 0 R 5 0 R \d+ 0 R\]/)
    // E a versão carimbada também abre de novo.
    assert.ok(await montarCarimbo(leitorDeBytes(juntar(pdf, extra!)), dados))
  })

  it('não mexe em PDF protegido por senha nem em arquivo que não é PDF', async () => {
    assert.equal(await montarCarimbo(leitorDeBytes(pdfComum(1, '/Encrypt 9 0 R ')), dados), null)
    assert.equal(await montarCarimbo(leitorDeBytes(latin('PK\x03\x04'.padEnd(200, 'x'))), dados), null)
  })

  it('PDF quebrado dá erro (a rota então entrega o original)', async () => {
    const pdf = pdfComum(1)
    const quebrado = latin(txt(pdf).replace(/startxref\n\d+/, 'startxref\n12'))
    await assert.rejects(montarCarimbo(leitorDeBytes(quebrado), dados))
  })

  it('a linha não leva quebras de linha vindas do nome', () => {
    const p = partesDoCarimbo({ ...dados, nome: 'Ana\nBeatriz' })
    assert.equal(p[0], 'Comprado por Ana Beatriz')
  })
})
