/** Oferta no carrinho, o order bump (src/lib/oferta.ts). */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { escolherOferta, precoDaOferta } from '../src/lib/oferta'
import type { Produto } from '../src/tipos'

function produto(id: string, p: Partial<Produto> = {}): Produto {
  return {
    id, loja_id: 'l', categoria_id: null, nome: `Produto ${id}`, slug: id, resumo: '', descricao: '', preco_centavos: 1990, preco_de_centavos: null,
    imagens: '[]', arquivo_key: 'k', arquivo_nome: 'a.pdf', arquivo_tamanho: 1, limite_downloads: null, ativo: 1, destaque: 0, arquivado: 0,
    criado_em: '', atualizado_em: '', oferta_produto_id: null, oferta_preco_centavos: null, ...p,
  }
}

describe('precoDaOferta', () => {
  it('usa o preço especial quando é menor que o normal', () => {
    assert.equal(precoDaOferta({ oferta_preco_centavos: 990 }, { preco_centavos: 1990 }), 990)
  })
  it('ignora preço especial vazio ou maior que o normal', () => {
    assert.equal(precoDaOferta({ oferta_preco_centavos: null }, { preco_centavos: 1990 }), 1990)
    assert.equal(precoDaOferta({ oferta_preco_centavos: 2500 }, { preco_centavos: 1990 }), 1990)
  })
})

describe('escolherOferta', () => {
  const kit = produto('kit', { preco_centavos: 2990 })
  it('oferece o produto sugerido com o preço especial', () => {
    const a = produto('a', { oferta_produto_id: 'kit', oferta_preco_centavos: 990 })
    const o = escolherOferta([a], [kit])
    assert.equal(o?.produto.id, 'kit')
    assert.equal(o?.preco, 990)
    assert.equal(o?.origem.id, 'a')
  })
  it('não oferece o que já está no carrinho', () => {
    const a = produto('a', { oferta_produto_id: 'kit' })
    assert.equal(escolherOferta([a, kit], [kit]), null)
  })
  it('não oferece produto fora da vitrine nem grátis', () => {
    const a = produto('a', { oferta_produto_id: 'kit' })
    assert.equal(escolherOferta([a], []), null)
    assert.equal(escolherOferta([a], [produto('kit', { preco_centavos: 0 })]), null)
  })
  it('a oferta já marcada vence a de outro produto do carrinho', () => {
    const outro = produto('outro', { preco_centavos: 1500 })
    const a = produto('a', { oferta_produto_id: 'outro' })
    const b = produto('b', { oferta_produto_id: 'kit', oferta_preco_centavos: 1990 })
    assert.equal(escolherOferta([a, b], [kit, outro])?.produto.id, 'outro')
    const o = escolherOferta([a, b], [kit, outro], 'kit')
    assert.equal(o?.produto.id, 'kit')
    assert.equal(o?.preco, 1990)
  })
})
