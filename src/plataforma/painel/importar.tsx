/**
 * Trazer a loja de outra plataforma (Hotmart, Kiwify, Nuvemshop, WordPress,
 * Drive): a planilha de produtos e os PDFs de uma vez, sem cadastrar um por um.
 *
 * A ordem que funciona: 1) planilha cria os produtos com nome, preço e texto,
 * escondidos; 2) os arquivos chegam num lote e cada um procura o produto de
 * mesmo nome que ainda está sem arquivo. Quem não tem planilha pula o 1: cada
 * arquivo vira um produto com o nome do arquivo e o preço do formulário.
 */
import type { AppPainel, Ctx } from './comum'
import { tela } from './comum'
import { Botao, Campo, Cartao, Marcador, Selecao, avisar } from '../ui'
import type { Categoria, Produto } from '../../tipos'
import { agora, campo, centavosDeTexto, lista, plural, slugificar } from '../../lib/formato'
import { gerarId } from '../../lib/seguranca'
import { apagar, arquivoDaLoja, arquivoEnviado, enviarImagemDireto, guardarArquivo, guardarImagem, imagemDaLoja, MAX_IMAGEM } from '../../lib/arquivos'
import { contarProdutosAtivos, limiteDeArquivo, limiteDeProdutos } from '../../lib/lojas'
import { conferirTamanho, mbTexto } from '../../lib/limites'
import {
  MAX_ARQUIVOS_LOTE,
  MAX_BYTES_PLANILHA,
  MODELO_PLANILHA,
  agruparLote,
  decodificarPlanilha,
  ehImagem,
  produtosDaPlanilha,
  type ArquivoDoLote,
} from '../../lib/importacao'

const WHATS_AJUDA = `https://wa.me/5516982157266?text=${encodeURIComponent('Oi! Estou trazendo a minha loja de outra plataforma para a Lojinha Pronta e queria uma ajuda.')}`

async function categoriasDa(c: Ctx): Promise<Categoria[]> {
  const r = await c.env.DB.prepare('SELECT * FROM categorias WHERE loja_id = ? ORDER BY ordem, nome').bind(c.get('loja').id).all<Categoria>()
  return r.results
}

/** Endereços já usados na loja, para os novos não baterem (UNIQUE loja_id, slug). */
async function slugsDa(c: Ctx): Promise<Set<string>> {
  const r = await c.env.DB.prepare('SELECT slug FROM produtos WHERE loja_id = ?').bind(c.get('loja').id).all<{ slug: string }>()
  return new Set(r.results.map((x) => x.slug))
}

function slugUnico(nome: string, usados: Set<string>): string {
  const base = slugificar(nome) || 'produto'
  let s = base
  for (let i = 2; usados.has(s); i++) s = `${base}-${i}`
  usados.add(s)
  return s
}

function valores(f: Record<string, unknown>, k: string): string[] {
  const v = f[k]
  return (Array.isArray(v) ? v : v === undefined ? [] : [v]).filter((x): x is string => typeof x === 'string')
}

// ── tela ───────────────────────────────────────────────────────────────────

function Tela({
  categorias,
  limite,
  semArquivo,
  v,
  erros,
}: {
  categorias: Categoria[]
  limite: { max: number; podeSubir: boolean }
  semArquivo: number
  v: { preco: string; categoria_id: string; ativo: boolean }
  erros: Record<string, string>
}) {
  return (
    <>
      <Cartao>
        <p>
          Vendia na Hotmart, na Kiwify, na Nuvemshop, num site WordPress ou mandava o PDF pelo WhatsApp? Aqui você traz os materiais de uma vez, sem cadastrar um por
          um. A mudança não custa nada.
        </p>
        <p>
          Travou em alguma parte?{' '}
          <a href={WHATS_AJUDA} target="_blank" rel="noopener noreferrer">
            Me chama no WhatsApp
          </a>{' '}
          que eu te ajudo a terminar.
        </p>
      </Cartao>

      <Cartao
        id="planilha"
        titulo="1. Planilha com nome e preço (opcional)"
        descricao="Se a plataforma antiga exporta a lista de produtos, use esse arquivo. Os produtos entram escondidos e esperando o arquivo de cada um."
      >
        <form method="post" action="/painel/importar/planilha" enctype="multipart/form-data" class="form" data-enviando="Lendo a planilha…">
          <div class={`campo campo-arquivo${erros.planilha ? ' campo--erro' : ''}`}>
            <label for="c-planilha">Planilha (CSV)</label>
            <input id="c-planilha" type="file" name="planilha" accept=".csv,text/csv" required aria-describedby="c-planilha-ajuda" />
            {erros.planilha && <p class="campo__erro">{erros.planilha}</p>}
            <p class="campo__ajuda" id="c-planilha-ajuda">
              Nuvemshop: Produtos, Exportar. WordPress (WooCommerce): Produtos, Exportar. Hotmart, Kiwify ou caderno: preencha o{' '}
              <a href="/painel/importar/modelo.csv" download>
                nosso modelo
              </a>{' '}
              no Excel ou no Google Planilhas e salve como CSV. Precisa ter pelo menos as colunas nome e preço.
            </p>
          </div>
          <Botao tipo="secundario" icone="subir">
            Importar planilha
          </Botao>
        </form>
      </Cartao>

      <Cartao
        id="arquivos"
        titulo="2. Os arquivos, todos de uma vez"
        descricao={
          semArquivo
            ? `${plural(semArquivo, 'produto está', 'produtos estão')} esperando o arquivo. O PDF com o mesmo nome do produto vai para ele; o que não tiver par vira produto novo.`
            : 'Cada arquivo vira um produto com o nome do arquivo. Depois você ajusta nome, texto e preço de cada um, se quiser.'
        }
      >
        <form
          method="post"
          action="/painel/importar/arquivos"
          enctype="multipart/form-data"
          class="form"
          data-lote
          data-lote-arquivo="/painel/arquivos"
          data-lote-imagem="/painel/importar/imagem"
          data-enviando="Enviando…"
        >
          <div class={`campo campo-arquivo${erros.arquivos ? ' campo--erro' : ''}`}>
            <label for="c-arquivos">Arquivos</label>
            <input
              id="c-arquivos"
              type="file"
              name="arquivos"
              multiple
              required
              accept=".pdf,.zip,.rar,.docx,.xlsx,.pptx,.mp3,.mp4,.epub,.png,.jpg,.jpeg,.webp"
              data-lote-arquivos
              data-lote-max={String(limite.max)}
              data-lote-max-imagem={String(MAX_IMAGEM)}
              data-lote-limite={String(MAX_ARQUIVOS_LOTE)}
              data-max-texto={mbTexto(limite.max)}
              aria-describedby="c-arquivos-ajuda"
            />
            {erros.arquivos && <p class="campo__erro">{erros.arquivos}</p>}
            <p class="campo__ajuda" id="c-arquivos-ajuda">
              Até {MAX_ARQUIVOS_LOTE} por vez, {mbTexto(limite.max)} cada. Dica: uma foto com o mesmo nome do PDF (alfabeto.pdf e alfabeto.jpg) vira a capa do produto.
            </p>
          </div>
          <div class="linha-campos">
            <Campo
              rotulo="Preço dos produtos novos"
              nome="preco"
              valor={v.preco}
              obrigatorio
              prefixo="R$"
              moeda
              placeholder="0,00"
              erro={erros.preco}
              ajuda="O mesmo para todos. Quem veio da planilha mantém o preço dela."
            />
            <Selecao
              rotulo="Categoria dos produtos novos"
              nome="categoria_id"
              valor={v.categoria_id}
              opcoes={[{ valor: '', texto: 'Sem categoria' }, ...categorias.map((k) => ({ valor: k.id, texto: k.nome }))]}
            />
          </div>
          <Marcador nome="ativo" marcado={v.ativo} rotulo="Já colocar à venda" ajuda="Desmarcado, ficam escondidos até você revisar cada um." />
          <p class="campo__ajuda" data-lote-status aria-live="polite"></p>
          <Botao icone="subir">Enviar arquivos</Botao>
        </form>
      </Cartao>
    </>
  )
}

async function mostrar(c: Ctx, o: { v?: { preco: string; categoria_id: string; ativo: boolean }; erros?: Record<string, string>; status?: number } = {}) {
  const loja = c.get('loja')
  const semArquivo = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM produtos WHERE loja_id = ? AND arquivado = 0 AND arquivo_key IS NULL')
    .bind(loja.id)
    .first<{ n: number }>()
  return tela(
    c,
    {
      ativo: 'produtos',
      titulo: 'Trazer de outra plataforma',
      voltar: { href: '/painel/produtos', texto: 'Produtos' },
      aviso: o.erros && Object.keys(o.erros).length ? { tipo: 'erro', texto: 'Confira os campos marcados.' } : undefined,
      status: o.status,
    },
    <Tela
      categorias={await categoriasDa(c)}
      limite={await limiteDeArquivo(c.env, loja)}
      semArquivo={semArquivo?.n ?? 0}
      v={o.v ?? { preco: '', categoria_id: '', ativo: true }}
      erros={o.erros ?? {}}
    />,
  )
}

// ── rotas ──────────────────────────────────────────────────────────────────

export function rotasImportar(app: AppPainel) {
  app.get('/importar', (c) => mostrar(c))

  app.get('/importar/modelo.csv', (c) => {
    return c.body('﻿' + MODELO_PLANILHA, 200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="modelo-produtos-lojinha-pronta.csv"',
    })
  })

  // Capa vinda no lote: sobe direto, como o arquivo do produto.
  app.put('/importar/imagem', async (c) => {
    try {
      return c.json(await enviarImagemDireto(c.env, c.get('loja').id, c.req.raw))
    } catch (e) {
      return c.json({ erro: (e as Error).message }, 400)
    }
  })

  app.post('/importar/planilha', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const arq = arquivoEnviado(f.planilha)
    if (!arq) return mostrar(c, { erros: { planilha: 'Escolha a planilha.' }, status: 422 })
    if (arq.size > MAX_BYTES_PLANILHA) return mostrar(c, { erros: { planilha: 'Planilha grande demais (máximo 2 MB). Divida em duas.' }, status: 422 })
    if (/\.(xlsx?|ods|numbers)$/i.test(arq.name)) {
      return mostrar(c, {
        erros: { planilha: 'Esse arquivo é do Excel. Abra a planilha, vá em Arquivo, Salvar como, e escolha “CSV”. Depois envie o arquivo .csv.' },
        status: 422,
      })
    }
    const r = produtosDaPlanilha(decodificarPlanilha(await arq.arrayBuffer()))
    if (r.semColunaNome) {
      return mostrar(c, { erros: { planilha: 'Não achei a coluna “nome” na primeira linha. Confira se é a planilha de produtos ou use o nosso modelo.' }, status: 422 })
    }

    // Categorias: usa a que já existe com o mesmo nome; cria as que faltam.
    const categorias = await categoriasDa(c)
    const porNome = new Map(categorias.map((k) => [slugificar(k.nome), k.id]))
    const slugsCat = new Set(categorias.map((k) => k.slug))
    let ordem = categorias.reduce((m, k) => Math.max(m, k.ordem ?? 0), 0)
    const stmts: D1PreparedStatement[] = []
    for (const p of r.produtos) {
      const k = slugificar(p.categoria)
      if (!k || porNome.has(k)) continue
      const id = gerarId()
      let slug = k
      for (let i = 2; slugsCat.has(slug); i++) slug = `${k}-${i}`
      slugsCat.add(slug)
      porNome.set(k, id)
      stmts.push(c.env.DB.prepare('INSERT INTO categorias (id, loja_id, nome, slug, ordem) VALUES (?, ?, ?, ?, ?)').bind(id, loja.id, p.categoria, slug, ++ordem))
    }

    // Produto que já está na loja com o mesmo nome não é criado de novo.
    const existentes = await c.env.DB.prepare('SELECT nome FROM produtos WHERE loja_id = ? AND arquivado = 0').bind(loja.id).all<{ nome: string }>()
    const jaTem = new Set(existentes.results.map((x) => slugificar(x.nome)))
    const slugs = await slugsDa(c)
    const t = agora()
    let criados = 0
    const repetidos: string[] = []
    for (const p of r.produtos) {
      if (jaTem.has(slugificar(p.nome))) {
        repetidos.push(p.nome)
        continue
      }
      criados++
      stmts.push(
        c.env.DB.prepare(
          `INSERT INTO produtos (id, loja_id, categoria_id, nome, slug, resumo, descricao, preco_centavos, preco_de_centavos, imagens, ativo, destaque, criado_em, atualizado_em)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 0, 0, ?, ?)`,
        ).bind(gerarId(), loja.id, porNome.get(slugificar(p.categoria)) ?? null, p.nome, slugUnico(p.nome, slugs), p.resumo, p.descricao, p.preco, p.precoDe, t, t),
      )
    }
    if (stmts.length) await c.env.DB.batch(stmts)

    const partes = [criados ? `${plural(criados, 'produto criado', 'produtos criados')}, esperando o arquivo.` : 'Nenhum produto novo.']
    if (repetidos.length) partes.push(`${plural(repetidos.length, 'já estava', 'já estavam')} na loja e ficaram como estavam.`)
    if (r.ignoradas.length) {
      const exemplos = r.ignoradas.slice(0, 3).map((x) => `linha ${x.linha}: ${x.motivo}`).join('; ')
      partes.push(`${plural(r.ignoradas.length, 'linha ficou', 'linhas ficaram')} de fora (${exemplos}${r.ignoradas.length > 3 ? '…' : ''}).`)
    }
    if (criados) partes.push('Agora envie os arquivos no passo 2.')
    avisar(c, partes.join(' '), criados ? 'ok' : 'erro')
    return c.redirect('/painel/importar#arquivos')
  })

  app.post('/importar/arquivos', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody({ all: true })
    const v = { preco: campo(f.preco, 20), categoria_id: campo(f.categoria_id, 60), ativo: !!f.ativo }
    const limiteArq = await limiteDeArquivo(c.env, loja)

    // 1. Arquivos que o navegador já subiu (chaves) ou que vieram no formulário (sem JS).
    const arquivos: ArquivoDoLote[] = []
    const imagens: { key: string; original: string }[] = []
    const lixo: string[] = []
    const chaves = valores(f, 'arquivo_key').slice(0, MAX_ARQUIVOS_LOTE)
    const originais = valores(f, 'arquivo_original')
    for (let i = 0; i < chaves.length; i++) {
      const a = await arquivoDaLoja(c.env, loja.id, chaves[i])
      if (!a) continue
      if (conferirTamanho(a.tamanho, limiteArq.max, limiteArq.podeSubir)) {
        lixo.push(a.key)
        continue
      }
      arquivos.push({ ...a, original: originais[i] || a.nome })
    }
    const imgChaves = valores(f, 'imagem_key').slice(0, MAX_ARQUIVOS_LOTE)
    const imgOriginais = valores(f, 'imagem_original')
    for (let i = 0; i < imgChaves.length; i++) {
      const k = await imagemDaLoja(c.env, loja.id, imgChaves[i])
      if (k) imagens.push({ key: k, original: imgOriginais[i] || k })
    }
    const falhas = valores(f, 'falhas').join(' | ').split(' | ').filter(Boolean)
    const brutos = (Array.isArray(f.arquivos) ? f.arquivos : [f.arquivos]).map(arquivoEnviado).filter((x): x is File => !!x)
    for (const b of brutos.slice(0, MAX_ARQUIVOS_LOTE)) {
      try {
        if (ehImagem(b.name)) imagens.push({ key: await guardarImagem(c.env, loja.id, b), original: b.name })
        else arquivos.push({ ...(await guardarArquivo(c.env, loja.id, b, limiteArq)), original: b.name })
      } catch {
        falhas.push(b.name)
      }
    }

    if (!arquivos.length) {
      await apagar(c.env, ...imagens.map((x) => x.key), ...lixo)
      return mostrar(c, { v, erros: { arquivos: imagens.length ? 'Só vieram imagens. Envie os PDFs junto: a foto vira a capa do PDF de mesmo nome.' : 'Escolha os arquivos.' }, status: 422 })
    }

    // 2. Cada arquivo procura um produto de mesmo nome que ainda espera arquivo.
    const { grupos, sobras } = agruparLote(arquivos, imagens)
    const esperando = await c.env.DB.prepare('SELECT * FROM produtos WHERE loja_id = ? AND arquivado = 0 AND arquivo_key IS NULL').bind(loja.id).all<Produto>()
    const porNome = new Map<string, Produto>()
    for (const p of esperando.results) {
      if (!porNome.has(slugificar(p.nome))) porNome.set(slugificar(p.nome), p)
      if (!porNome.has(p.slug)) porNome.set(p.slug, p)
    }
    const casados = grupos.map((g) => ({ g, produto: porNome.get(g.chave) ?? null }))
    // Um produto recebe um arquivo só: o segundo de mesmo nome vira produto novo.
    const usados = new Set<string>()
    for (const x of casados) {
      if (x.produto && usados.has(x.produto.id)) x.produto = null
      if (x.produto) usados.add(x.produto.id)
    }

    const novos = casados.filter((x) => !x.produto).length
    const preco = centavosDeTexto(v.preco)
    let erroPreco = ''
    if (novos && preco === null) erroPreco = 'Digite o preço dos produtos novos (só os números: 1990 vira 19,90).'
    else if (novos && preco !== null && preco > 0 && preco < 100) erroPreco = 'O Mercado Pago não aceita cobrança abaixo de R$ 1,00. Use 0 para grátis.'
    if (erroPreco) {
      await apagar(c.env, ...arquivos.map((a) => a.key), ...imagens.map((x) => x.key), ...lixo)
      return mostrar(c, { v, erros: { preco: erroPreco }, status: 422 })
    }

    let categoriaId: string | null = null
    if (v.categoria_id) {
      const k = await c.env.DB.prepare('SELECT id FROM categorias WHERE id = ? AND loja_id = ?').bind(v.categoria_id, loja.id).first<{ id: string }>()
      categoriaId = k?.id ?? null
    }

    // 3. À venda até onde o plano deixa; o resto fica escondido, com arquivo.
    const limiteP = await limiteDeProdutos(c.env, loja)
    let vagas = v.ativo ? (limiteP === null ? Infinity : Math.max(0, limiteP - (await contarProdutosAtivos(c.env, loja.id)))) : 0
    let escondidosPeloPlano = 0
    const querVenda = () => {
      if (!v.ativo) return 0
      if (vagas > 0) {
        vagas--
        return 1
      }
      escondidosPeloPlano++
      return 0
    }

    const slugs = await slugsDa(c)
    const t = agora()
    const stmts: D1PreparedStatement[] = []
    let completados = 0
    for (const { g, produto } of casados) {
      if (produto) {
        completados++
        const imgs = lista(produto.imagens)
        if (g.capa && !imgs.length) imgs.push(g.capa)
        else if (g.capa) sobras.push(g.capa)
        stmts.push(
          c.env.DB.prepare(
            'UPDATE produtos SET arquivo_key = ?, arquivo_nome = ?, arquivo_tamanho = ?, imagens = ?, ativo = ?, atualizado_em = ? WHERE id = ? AND loja_id = ?',
          ).bind(g.arquivo.key, g.arquivo.nome, g.arquivo.tamanho, JSON.stringify(imgs), querVenda(), t, produto.id, loja.id),
        )
      } else {
        stmts.push(
          c.env.DB.prepare(
            `INSERT INTO produtos (id, loja_id, categoria_id, nome, slug, resumo, descricao, preco_centavos, imagens, arquivo_key, arquivo_nome, arquivo_tamanho, ativo, destaque, criado_em, atualizado_em)
             VALUES (?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, ?, ?, 0, ?, ?)`,
          ).bind(
            gerarId(),
            loja.id,
            categoriaId,
            g.nome,
            slugUnico(g.nome, slugs),
            preco ?? 0,
            JSON.stringify(g.capa ? [g.capa] : []),
            g.arquivo.key,
            g.arquivo.nome,
            g.arquivo.tamanho,
            querVenda(),
            t,
            t,
          ),
        )
      }
    }
    await c.env.DB.batch(stmts)
    await apagar(c.env, ...sobras, ...lixo)

    const partes: string[] = []
    if (novos) partes.push(`${plural(novos, 'produto novo criado', 'produtos novos criados')}.`)
    if (completados) partes.push(`${plural(completados, 'produto da planilha recebeu', 'produtos da planilha receberam')} o arquivo.`)
    if (escondidosPeloPlano) partes.push(`${plural(escondidosPeloPlano, 'ficou escondido', 'ficaram escondidos')} porque o seu plano chegou ao limite de produtos à venda.`)
    if (lixo.length) partes.push(`${plural(lixo.length, 'arquivo passou', 'arquivos passaram')} do tamanho do plano e não ${lixo.length === 1 ? 'entrou' : 'entraram'}.`)
    if (falhas.length) partes.push(`Não subiram: ${falhas.slice(0, 5).join(', ')}${falhas.length > 5 ? '…' : ''}. Tente esses de novo.`)
    avisar(c, partes.join(' '), falhas.length || lixo.length ? 'erro' : 'ok')
    return c.redirect('/painel/produtos')
  })
}
