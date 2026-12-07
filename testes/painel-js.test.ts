/**
 * O JS do painel (public/_lp/plataforma.js.txt) num navegador de mentira (jsdom):
 * o limite de tamanho tem de avisar antes de qualquer envio.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { JSDOM } from 'jsdom'
import { MB } from '../src/lib/limites'

const js = readFileSync(resolve(process.cwd(), 'public/_lp/plataforma.js.txt'), 'utf8')

/** Monta o formulário de produto como o CampoArquivo (ui.tsx) desenha. */
function montar() {
  const dom = new JSDOM(
    `<form method="post" data-envio-direto="/painel/arquivos" data-enviando="Salvando…">
      <div class="campo campo-arquivo">
        <label for="c-arquivo">Enviar arquivo</label>
        <input id="c-arquivo" type="file" name="arquivo" data-direto data-max-bytes="${50 * MB}" data-max-texto="50 MB" data-pode-subir="sim" aria-describedby="c-arquivo-ajuda" />
        <p class="campo__ajuda" id="c-arquivo-ajuda">até 50 MB</p>
      </div>
      <input type="hidden" name="arquivo_key" value="" />
      <button>Salvar produto</button>
    </form>`,
    { runScripts: 'outside-only' },
  )
  const w = dom.window as any
  let envios = 0
  w.XMLHttpRequest = class {
    upload = {}
    open() {}
    setRequestHeader() {}
    send() {
      envios++
    }
  }
  w.eval(js)
  const input = w.document.querySelector('#c-arquivo') as HTMLInputElement
  return { w, doc: w.document as Document, input, envios: () => envios }
}

/** jsdom não deixa escolher arquivo de verdade: simula a escolha (e o "limpar" do input). */
function escolher(w: any, input: HTMLInputElement, bytes: number, disparar = true) {
  const f = new w.File(['x'], 'apostila.pdf', { type: 'application/pdf' })
  Object.defineProperty(f, 'size', { value: bytes })
  let escolhido: File | null = f
  Object.defineProperty(input, 'files', { configurable: true, get: () => (escolhido ? [escolhido] : []) })
  Object.defineProperty(input, 'value', {
    configurable: true,
    get: () => (escolhido ? 'C:\\fakepath\\apostila.pdf' : ''),
    set: (v: string) => {
      if (v === '') escolhido = null
    },
  })
  if (disparar) input.dispatchEvent(new w.Event('change', { bubbles: true }))
}

const erroDe = (doc: Document) => doc.querySelector<HTMLElement>('.campo__erro')

describe('painel: limite de tamanho no navegador', () => {
  it('avisa na hora e descarta um PDF de 1 GB', () => {
    const { w, doc, input } = montar()
    escolher(w, input, 1024 * MB)
    const erro = erroDe(doc)!
    assert.equal(erro.hidden, false)
    assert.equal(
      erro.textContent,
      'O arquivo tem 1024 MB e o máximo do seu plano é 50 MB. Comprima o PDF, divida em partes ou mude de plano para enviar arquivos maiores.',
    )
    assert.ok(input.closest('.campo')!.classList.contains('campo--erro'))
    assert.equal(input.getAttribute('aria-invalid'), 'true')
    assert.equal(input.getAttribute('aria-describedby'), 'c-arquivo-erro c-arquivo-ajuda')
    assert.equal(input.value, '')
  })

  it('aceita arquivo dentro do limite e limpa o erro anterior', () => {
    const { w, doc, input } = montar()
    escolher(w, input, 1024 * MB)
    escolher(w, input, 10 * MB)
    assert.equal(erroDe(doc)!.hidden, true)
    assert.equal(input.getAttribute('aria-invalid'), null)
    assert.notEqual(input.value, '')
  })

  it('não começa o envio de um arquivo grande demais', () => {
    const { w, doc, input, envios } = montar()
    // escolhe sem disparar o "change" (ex.: arrastou o arquivo), e tenta salvar
    escolher(w, input, 200 * MB, false)
    input.form!.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }))
    assert.equal(envios(), 0)
    assert.match(erroDe(doc)!.textContent!, /200 MB/)
  })

  it('envia direto o arquivo que cabe', () => {
    const { w, input, envios } = montar()
    escolher(w, input, 10 * MB)
    input.form!.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }))
    assert.equal(envios(), 1)
  })
})

describe('campo de preço com máscara de banco', () => {
  function campoMoeda(valor = '') {
    const dom = new JSDOM(`<form><input name="preco" data-moeda value="${valor}" /></form>`, { runScripts: 'outside-only' })
    const w = dom.window as any
    w.eval(js)
    const input = w.document.querySelector('input') as HTMLInputElement
    const digitar = (texto: string) => {
      input.value = texto
      input.dispatchEvent(new w.Event('input', { bubbles: true }))
      return input.value
    }
    return { input, digitar }
  }

  it('digita só números e a vírgula se ajeita sozinha', () => {
    const { digitar } = campoMoeda()
    assert.equal(digitar('1'), '0,01')
    assert.equal(digitar('0,019'), '0,19')
    assert.equal(digitar('0,199'), '1,99')
    assert.equal(digitar('1,990'), '19,90')
    assert.equal(digitar('100'), '1,00')
    assert.equal(digitar('123456'), '1.234,56')
    assert.equal(digitar('0'), '0,00')
    assert.equal(digitar(''), '')
  })

  it('apagar um dígito volta uma casa', () => {
    const { digitar } = campoMoeda()
    assert.equal(digitar('19,9'), '1,99')
  })

  it('mantém o preço que veio do servidor', () => {
    assert.equal(campoMoeda('19,90').input.value, '19,90')
    assert.equal(campoMoeda('1.234,56').input.value, '1.234,56')
    assert.equal(campoMoeda('19.9').input.value, '19,90')
    assert.equal(campoMoeda('19').input.value, '19,00')
    assert.equal(campoMoeda('').input.value, '')
  })
})

describe('painel: vários arquivos de uma vez (mudança de plataforma)', () => {
  function lote(nomes: { nome: string; bytes: number }[], falha: string | null = null) {
    const dom = new JSDOM(
      `<form method="post" data-lote data-lote-arquivo="/painel/arquivos" data-lote-imagem="/painel/importar/imagem">
        <div class="campo campo-arquivo">
          <input id="c-arquivos" type="file" name="arquivos" multiple data-lote-arquivos data-lote-max="${50 * MB}" data-lote-max-imagem="${8 * MB}" data-lote-limite="60" data-max-texto="50 MB" />
        </div>
        <p data-lote-status></p>
        <button>Enviar arquivos</button>
      </form>`,
      { runScripts: 'outside-only' },
    )
    const w = dom.window as any
    const destinos: string[] = []
    let enviado = false
    w.HTMLFormElement.prototype.submit = function () {
      enviado = true
    }
    w.XMLHttpRequest = class {
      upload = {}
      status = 200
      responseText = ''
      onload: () => void = () => {}
      url = ''
      nome = ''
      open(_m: string, url: string) {
        this.url = url
      }
      setRequestHeader(k: string, v: string) {
        if (k === 'x-nome-arquivo') this.nome = decodeURIComponent(v)
      }
      send() {
        destinos.push(this.url)
        if (this.nome === falha) this.status = 500
        else this.responseText = JSON.stringify({ key: `k-${this.nome}` })
        setTimeout(() => this.onload(), 0)
      }
    }
    w.eval(js)
    const input = w.document.querySelector('#c-arquivos') as HTMLInputElement
    const arquivos = nomes.map((n) => {
      const f = new w.File(['x'], n.nome)
      Object.defineProperty(f, 'size', { value: n.bytes })
      return f
    })
    Object.defineProperty(input, 'files', { configurable: true, get: () => arquivos })
    input.form!.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }))
    const form = input.form!
    const ocultos = (nome: string) => Array.from(form.querySelectorAll<HTMLInputElement>(`input[type=hidden][name=${nome}]`)).map((i) => i.value)
    return { destinos, enviado: () => enviado, ocultos, doc: w.document as Document }
  }
  const esperar = () => new Promise((r) => setTimeout(r, 30))

  it('sobe um por um, foto pela rota de imagem, e manda só as chaves', async () => {
    const r = lote([
      { nome: 'alfabeto.pdf', bytes: MB },
      { nome: 'alfabeto.jpg', bytes: MB },
    ])
    await esperar()
    assert.deepEqual(r.destinos, ['/painel/arquivos', '/painel/importar/imagem'])
    assert.deepEqual(r.ocultos('arquivo_key'), ['k-alfabeto.pdf'])
    assert.deepEqual(r.ocultos('arquivo_original'), ['alfabeto.pdf'])
    assert.deepEqual(r.ocultos('imagem_key'), ['k-alfabeto.jpg'])
    assert.equal(r.enviado(), true)
  })

  it('um arquivo que falha não derruba o lote', async () => {
    const r = lote(
      [
        { nome: 'a.pdf', bytes: MB },
        { nome: 'b.pdf', bytes: MB },
      ],
      'a.pdf',
    )
    await esperar()
    assert.deepEqual(r.ocultos('arquivo_key'), ['k-b.pdf'])
    assert.deepEqual(r.ocultos('falhas'), ['a.pdf'])
    assert.equal(r.enviado(), true)
  })

  it('não começa se algum arquivo passa do plano', async () => {
    const r = lote([
      { nome: 'ok.pdf', bytes: MB },
      { nome: 'enorme.pdf', bytes: 200 * MB },
    ])
    await esperar()
    assert.equal(r.destinos.length, 0)
    assert.match(r.doc.querySelector('.campo__erro')!.textContent!, /enorme\.pdf \(200 MB\)/)
  })
})

describe('busca do topo', () => {
  function montarBusca() {
    const dom = new JSDOM(
      `<form class="topo__busca" method="get" action="/painel/buscar"><input type="search" name="q" role="combobox" aria-expanded="false" data-busca-global /><div class="sugestoes" id="sugestoes-busca" role="listbox" hidden></div></form>
       <table class="tabela"><tbody><tr><td><a href="/painel/pedidos/1">#1</a></td><td>Ana</td></tr></tbody></table>`,
      { runScripts: 'outside-only', url: 'https://app.exemplo/painel' },
    )
    const w = dom.window as any
    const pedidos: string[] = []
    w.fetch = async (url: string) => {
      pedidos.push(url)
      return {
        ok: true,
        json: async () => ({
          itens: [
            { grupo: 'Ir para', texto: 'Vendas', href: '/painel/pedidos' },
            { grupo: 'Produtos', texto: 'Bingo', detalhe: 'R$ 9,90', href: '/painel/produtos/x' },
          ],
        }),
      }
    }
    w.document.body.classList.add('corpo-painel')
    w.eval(js)
    return { w, doc: w.document as Document, pedidos }
  }

  it('mostra sugestões agrupadas e as setas escolhem', async () => {
    const { w, doc, pedidos } = montarBusca()
    const input = doc.querySelector('[data-busca-global]') as HTMLInputElement
    input.focus()
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(pedidos[0], '/painel/buscar.json?q=')
    const caixa = doc.getElementById('sugestoes-busca')!
    assert.equal(caixa.hidden, false)
    assert.equal(input.getAttribute('aria-expanded'), 'true')
    assert.deepEqual([...caixa.querySelectorAll('.sugestoes__grupo')].map((g) => g.textContent), ['Ir para', 'Produtos'])
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    const opcoes = caixa.querySelectorAll('[role=option]')
    assert.equal(opcoes[1].getAttribute('aria-selected'), 'true')
    assert.equal(input.getAttribute('aria-activedescendant'), opcoes[1].id)
    input.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    assert.equal(caixa.hidden, true)
  })

  it('marca a linha da tabela como clicável', () => {
    const { doc } = montarBusca()
    assert.ok(doc.querySelector('tbody tr')!.classList.contains('linha-clicavel'))
  })
})
