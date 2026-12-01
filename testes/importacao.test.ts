/**
 * Mudança de outra plataforma: planilhas como as plataformas exportam de
 * verdade e o nome dos arquivos enviados de uma vez.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { agruparLote, chaveDoArquivo, decodificarPlanilha, lerCsv, MODELO_PLANILHA, nomeDoArquivo, produtosDaPlanilha, textoDeHtml } from '../src/lib/importacao'

describe('lerCsv', () => {
  it('aspas, aspas dobradas, separador e quebra de linha dentro do campo', () => {
    const t = 'nome;descricao\r\n"Kit; Natal";"Linha 1\nLinha ""2"""\r\nSimples;ok\r\n'
    assert.deepEqual(lerCsv(t), [
      ['nome', 'descricao'],
      ['Kit; Natal', 'Linha 1\nLinha "2"'],
      ['Simples', 'ok'],
    ])
  })

  it('descobre a vírgula como separador', () => {
    assert.deepEqual(lerCsv('Name,Regular price\n"Alfabeto, ilustrado",19.90'), [
      ['Name', 'Regular price'],
      ['Alfabeto, ilustrado', '19.90'],
    ])
  })
})

describe('decodificarPlanilha', () => {
  it('UTF-8 com BOM', () => {
    const b = new TextEncoder().encode('\uFEFFnome;preço\nAlfabetização;10')
    assert.equal(decodificarPlanilha(b), 'nome;preço\nAlfabetização;10')
  })

  it('CSV do Excel brasileiro (Windows-1252) não vira lixo', () => {
    // "preço" e "Alfabetização" em Latin-1
    const b = new Uint8Array([...Buffer.from('nome;pre'), 0xe7, 0x6f, ...Buffer.from('\nAlfabetiza'), 0xe7, 0xe3, 0x6f, ...Buffer.from(';10')])
    assert.equal(decodificarPlanilha(b), 'nome;preço\nAlfabetização;10')
  })
})

describe('produtosDaPlanilha', () => {
  it('lê o nosso modelo', () => {
    const r = produtosDaPlanilha(MODELO_PLANILHA)
    assert.equal(r.semColunaNome, false)
    assert.deepEqual(r.produtos, [
      {
        linha: 2,
        nome: 'Alfabeto ilustrado',
        preco: 1990,
        precoDe: 2990,
        categoria: 'Alfabetização',
        resumo: '42 páginas para imprimir',
        descricao: 'Atividades com as letras do alfabeto, da A à Z.',
      },
    ])
  })

  it('Nuvemshop: ";", HTML na descrição, preço promocional e linha de variação sem nome', () => {
    const t = [
      '"Identificador URL";"Nome";"Categorias";"Nome da variação 1";"Valor da variação 1";"Preço";"Preço promocional";"Descrição"',
      '"kit-natal";"Kit de Natal";"Datas > Natal";"Formato";"PDF";"25.00";"19.90";"<p>Kit com <strong>30</strong> páginas.</p><ul><li>Cartões</li><li>Enfeites</li></ul>"',
      '"kit-natal";"";"";"Formato";"Impresso";"45.00";"";""',
      '"bingo";"Bingo das sílabas";"Jogos";"";"";"12.00";"";""',
    ].join('\n')
    const r = produtosDaPlanilha(t)
    assert.equal(r.produtos.length, 2)
    assert.equal(r.produtos[0].nome, 'Kit de Natal')
    assert.equal(r.produtos[0].preco, 1990)
    assert.equal(r.produtos[0].precoDe, 2500)
    assert.equal(r.produtos[0].categoria, 'Natal')
    assert.equal(r.produtos[0].descricao, 'Kit com 30 páginas.\n\n- Cartões\n- Enfeites')
    assert.equal(r.produtos[1].preco, 1200)
    assert.equal(r.produtos[1].precoDe, null)
  })

  it('WooCommerce em inglês: pula variação e pega a descrição curta como resumo', () => {
    const t = [
      'ID,Type,Name,Short description,Description,Sale price,Regular price,Categories',
      '10,simple,Caderno de caligrafia,"<p>60 páginas</p>","Texto longo",,"15,00","Escrita, Alfabetização"',
      '11,variation,Caderno de caligrafia - A4,,,,"15,00",',
    ].join('\n')
    const r = produtosDaPlanilha(t)
    assert.equal(r.produtos.length, 1)
    assert.equal(r.produtos[0].resumo, '60 páginas')
    assert.equal(r.produtos[0].preco, 1500)
    assert.equal(r.produtos[0].categoria, 'Escrita')
  })

  it('aceita "R$ 19,90" e "1.234,56"', () => {
    const r = produtosDaPlanilha('Produto;Valor\nA;R$ 19,90\nB;1.234,56\nC;0')
    assert.deepEqual(
      r.produtos.map((p) => p.preco),
      [1990, 123456, 0],
    )
  })

  it('deixa de fora e explica: sem preço, abaixo de R$ 1,00 e repetido', () => {
    const r = produtosDaPlanilha('nome;preco\nA;\nB;0,50\nC;10\nC;12')
    assert.deepEqual(
      r.produtos.map((p) => p.nome),
      ['C'],
    )
    assert.deepEqual(
      r.ignoradas.map((x) => x.linha),
      [2, 3, 5],
    )
    assert.match(r.ignoradas[0].motivo, /sem preço/)
    assert.match(r.ignoradas[1].motivo, /R\$ 1,00/)
    assert.match(r.ignoradas[2].motivo, /já apareceu/)
  })

  it('planilha sem coluna de nome não é de produtos', () => {
    assert.equal(produtosDaPlanilha('email;telefone\na@b.c;123').semColunaNome, true)
    assert.equal(produtosDaPlanilha('').semColunaNome, true)
  })
})

describe('textoDeHtml', () => {
  it('tira script e entidades, mantém parágrafos', () => {
    assert.equal(textoDeHtml('<p>Oi&nbsp;você</p><script>alert(1)</script><p>A &amp; B</p>'), 'Oi você\n\nA & B')
  })
  it('texto sem HTML passa igual', () => {
    assert.equal(textoDeHtml('  linha 1\r\nlinha 2 '), 'linha 1\nlinha 2')
  })
})

describe('arquivos de uma vez', () => {
  it('nome do produto a partir do nome do arquivo', () => {
    assert.equal(nomeDoArquivo('apostila_natal-3ano.pdf'), 'Apostila natal 3ano')
    assert.equal(nomeDoArquivo('Kit Páscoa - Educação Infantil.pdf'), 'Kit Páscoa - Educação Infantil')
    assert.equal(nomeDoArquivo('C:\\fakepath\\Bingo.zip'), 'Bingo')
  })

  it('arquivo, capa e produto da planilha casam pelo nome', () => {
    assert.equal(chaveDoArquivo('Alfabeto-Ilustrado.pdf'), 'alfabeto-ilustrado')
    assert.equal(chaveDoArquivo('alfabeto ilustrado.JPG'), 'alfabeto-ilustrado')
  })

  it('foto de mesmo nome vira capa; foto sem par sobra', () => {
    const a = (original: string) => ({ key: `arq/l/${original}`, nome: original, tamanho: 10, original })
    const { grupos, sobras } = agruparLote(
      [a('alfabeto.pdf'), a('bingo.pdf'), a('Alfabeto.zip')],
      [
        { key: 'img/1', original: 'alfabeto.jpg' },
        { key: 'img/2', original: 'sem-par.png' },
      ],
    )
    assert.deepEqual(
      grupos.map((g) => [g.nome, g.capa]),
      [
        ['Alfabeto', 'img/1'],
        ['Bingo', null],
        ['Alfabeto', null],
      ],
    )
    assert.deepEqual(sobras, ['img/2'])
  })
})
