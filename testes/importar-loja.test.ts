/**
 * Conversão do catálogo da fábrica (Loja do Kiwi) para o formato da plataforma.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
// @ts-ignore: script em JavaScript puro, fora do src/
import { descricaoPlataforma, resumoPlataforma, slugCategoria, sql } from '../ferramentas/importar-loja.mjs'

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
})
