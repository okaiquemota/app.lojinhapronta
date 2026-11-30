/** Tema da vitrine (src/lib/tema.ts): sempre completo e sem nada que escape do CSS. */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TEMA_PADRAO, cssDoTema, lerTema, textoSobre, urlFontes } from '../src/lib/tema'

const loja = (tema: string) => ({ cor_marca: '#4d7215', cor_destaque: '#cf3f2b', tema })

describe('tema', () => {
  it('vazio, estragado ou de outro tipo vira o padrão', () => {
    assert.deepEqual(lerTema(''), TEMA_PADRAO)
    assert.deepEqual(lerTema('{nao é json'), TEMA_PADRAO)
    assert.deepEqual(lerTema('[1,2]'), TEMA_PADRAO)
    assert.deepEqual(lerTema(null), TEMA_PADRAO)
  })

  it('valor fora da lista não entra', () => {
    const t = lerTema({ fonte_titulo: 'comic', cabecalho: 'roxo', cor_fundo: 'red;}body{display:none', cantos: 'redondos', mostrar_como_funciona: false })
    assert.equal(t.fonte_titulo, 'padrao')
    assert.equal(t.cabecalho, 'claro')
    assert.equal(t.cor_fundo, '')
    assert.equal(t.cantos, 'redondos')
    assert.equal(t.mostrar_como_funciona, false)
  })

  it('o CSS só leva cores e fontes da lista', () => {
    const css = cssDoTema(loja(JSON.stringify({ fonte_titulo: 'fredoka', cor_fundo: '#FFFFFF', cabecalho: 'cor', rodape: 'escuro' })))
    assert.match(css, /--fonte-loja-titulo:"Fredoka"/)
    assert.match(css, /--fundo-vitrine:#ffffff/)
    assert.match(css, /--cabecalho-texto:#ffffff/)
    assert.doesNotMatch(css, /[<>]/)
  })

  it('Google Fonts só quando alguma fonte não é a do aparelho', () => {
    assert.equal(urlFontes(TEMA_PADRAO), null)
    const u = urlFontes(lerTema({ fonte_titulo: 'baloo', fonte_texto: 'nunito' }))!
    assert.match(u, /family=Baloo\+2:wght@/)
    assert.match(u, /family=Nunito:wght@/)
  })

  it('texto sobre a cor: branco no escuro, escuro no claro', () => {
    assert.equal(textoSobre('#124559'), '#ffffff')
    assert.equal(textoSobre('#f5e663'), '#15191c')
  })
})
