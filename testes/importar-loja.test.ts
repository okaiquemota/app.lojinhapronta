/**
 * Conversão do catálogo da fábrica (Loja do Kiwi) para o formato da plataforma.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
// @ts-ignore: script em JavaScript puro, fora do src/
import { chaveRedirecionamento as chaveImportacao, descricaoPlataforma, redirecionamentosAntigos, resumoPlataforma, slugAntigo, slugCategoria, sql } from '../ferramentas/importar-loja.mjs'
import { chaveRedirecionamento } from '../src/lib/redirecionamentos'

describe('importar loja', () => {
  it('endereço de categoria a partir da chave da Kiwi', () => {
    assert.equal(slugCategoria('diaDosNamorados'), 'dia-dos-namorados')
    assert.equal(slugCategoria('cristao'), 'cristao')
    assert.equal(slugCategoria('arteDecoracao'), 'arte-decoracao')
  })

  it('seções viram subtítulo e lista do texto da plataforma', () => {
    const d = descricaoPlataforma({
      descricaoDetalhada: 'Texto longo.',
      itens: ['A', 'B'],
      comoUsar: ['Clique em "Comprar e baixar agora" e pague.'],
      observacoes: [],
    })
    assert.equal(d, 'Texto longo.\n\n## O que vem no arquivo\n- A\n- B\n\n## Como usar\n- Clique em "Comprar agora" e pague.')
  })

  it('sem descrição longa, usa a curta', () => {
    assert.equal(descricaoPlataforma({ descricao: 'Curta.' }), 'Curta.')
  })

  it('resumo cabe nos 200 caracteres do painel', () => {
    assert.equal(resumoPlataforma({ subtitulo: 'x'.repeat(300) }).length, 200)
  })

  it('aspas simples não quebram o SQL', () => {
    assert.equal(sql("Kit D'água"), "'Kit D''água'")
    assert.equal(sql(null), 'NULL')
    assert.equal(sql(990), '990')
  })

  it('chave do endereço antigo ignora rastreio e ordem, igual na importação e na vitrine', () => {
    const casos: [string, string][] = [
      ['/produtos/', '?produto=kit&fbclid=abc&utm_source=ig'],
      ['/produtos/', '?b=2&a=1'],
      ['/produtos/index.html', ''],
      ['/duvidas/', ''],
    ]
    for (const [c, q] of casos) assert.equal(chaveImportacao(c, q), chaveRedirecionamento(c, q))
    assert.equal(chaveRedirecionamento('/produtos/', '?produto=kit&fbclid=abc'), '/produtos/?produto=kit')
    assert.equal(chaveRedirecionamento('/produtos/', '?b=2&a=1'), '/produtos/?a=1&b=2')
  })

  it('endereço do produto no site antigo', () => {
    assert.equal(slugAntigo({ nome: 'Planner 2027', subtitulo: 'Calendário, Metas e Finanças' }), 'planner-2027-calendario-metas-e-financas')
    assert.equal(slugAntigo({ slug: 'fixo', nome: 'x', subtitulo: 'y' }), 'fixo')
  })

  it('produto próprio vai para a página nova; parceiro e categoria vazia, para /produtos', () => {
    const m = new Map(
      redirecionamentosAntigos({
        proprios: [{ id: 'planner-2027', site: { nome: 'Planner 2027', subtitulo: 'Metas', categoria: 'organizacao' } }],
        parceiros: [{ nome: 'Curso', subtitulo: 'Online' }],
        categorias: { organizacao: { nome: 'Organização' }, diaDosNamorados: { nome: 'Namorados' } },
      }),
    )
    assert.equal(m.get('/produtos/?produto=planner-2027-metas'), '/produto/planner-2027')
    assert.equal(m.get('/produtos/?produto=curso-online'), '/produtos')
    assert.equal(m.get('/produtos/?cat=organizacao'), '/categoria/organizacao')
    assert.equal(m.get('/produtos/?cat=diaDosNamorados'), '/produtos')
    assert.equal(m.get('/duvidas/'), '/contato')
    assert.equal(m.get('/pedido/'), '/meus-pedidos')
  })
})
