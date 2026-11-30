/**
 * Banners: vários, em lugares diferentes da loja (como na Nuvemshop e na Loja
 * Integrada). Carrossel no topo da página inicial, banners lado a lado no meio
 * e no fim dela, no topo da lista de produtos e dentro das páginas da lojista.
 */
import type { AppPainel, Ctx } from './comum'
import { tela } from './comum'
import { BarraAcoes, Botao, Campo, Cartao, Etiqueta, Selecao, Vazio, avisar } from '../ui'
import { agora, campo } from '../../lib/formato'
import { gerarId } from '../../lib/seguranca'
import { apagar, arquivoEnviado, guardarImagem } from '../../lib/arquivos'
import { urlImagem } from '../../lib/lojas'
import type { Banner, Pagina, PosicaoBanner } from '../../tipos'
import { CampoImagem, linkValido } from './loja'

export const LUGARES: { posicao: PosicaoBanner; nome: string; ajuda: string; tamanho: string }[] = [
  {
    posicao: 'carrossel',
    nome: 'Carrossel do topo',
    ajuda: 'Topo da página inicial. Com mais de um, eles passam sozinhos. Até 5 é o ideal.',
    tamanho: 'Computador: 1600 × 500 px. Celular: 1080 × 1080 px.',
  },
  {
    posicao: 'meio',
    nome: 'Meio da página inicial',
    ajuda: 'Logo depois dos destaques. Dois ou três ficam lado a lado (no celular, um embaixo do outro).',
    tamanho: 'Sozinho: 1600 × 400 px. Lado a lado: 800 × 500 px.',
  },
  {
    posicao: 'fim',
    nome: 'Fim da página inicial',
    ajuda: 'Antes do “Como funciona?”. Bom para cupom, Instagram ou um kit em promoção.',
    tamanho: 'Sozinho: 1600 × 400 px. Lado a lado: 800 × 500 px.',
  },
  {
    posicao: 'produtos',
    nome: 'Topo da lista de produtos',
    ajuda: 'Em “Todos os produtos” e nas categorias.',
    tamanho: '1600 × 300 px.',
  },
  {
    posicao: 'pagina',
    nome: 'Dentro de uma página',
    ajuda: 'Numa página criada em Páginas. Escreva [banners] numa linha do texto da página para escolher onde entram; sem isso, ficam no fim.',
    tamanho: 'Sozinho: 1600 × 400 px. Lado a lado: 800 × 500 px.',
  },
]
const NOME_LUGAR = Object.fromEntries(LUGARES.map((l) => [l.posicao, l.nome])) as Record<PosicaoBanner, string>

/** "carrossel" ou "pagina:<id>" (o select junta os dois). */
function lerLugar(v: unknown, paginas: Pagina[]): { posicao: PosicaoBanner; pagina_id: string | null } | null {
  const s = String(v ?? '')
  if (s.startsWith('pagina:')) {
    const id = s.slice(7)
    return paginas.some((p) => p.id === id) ? { posicao: 'pagina', pagina_id: id } : null
  }
  return LUGARES.some((l) => l.posicao === s && s !== 'pagina') ? { posicao: s as PosicaoBanner, pagina_id: null } : null
}

function opcoesLugar(paginas: Pagina[]) {
  return [
    ...LUGARES.filter((l) => l.posicao !== 'pagina').map((l) => ({ valor: l.posicao, texto: l.nome })),
    ...paginas.map((p) => ({ valor: `pagina:${p.id}`, texto: `Página: ${p.titulo}` })),
  ]
}

const valorLugar = (b: Pick<Banner, 'posicao' | 'pagina_id'>) => (b.posicao === 'pagina' ? `pagina:${b.pagina_id}` : b.posicao)

async function dados(c: Ctx) {
  const loja = c.get('loja')
  const [bs, pgs] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM banners WHERE loja_id = ? ORDER BY posicao, ordem, criado_em').bind(loja.id).all<Banner>(),
    c.env.DB.prepare('SELECT * FROM paginas WHERE loja_id = ? ORDER BY ordem, titulo').bind(loja.id).all<Pagina>(),
  ])
  return { banners: bs.results, paginas: pgs.results }
}

function CamposBanner({ b, paginas }: { b?: Banner; paginas: Pagina[] }) {
  return (
    <>
      <Selecao
        rotulo="Onde aparece"
        nome="lugar"
        valor={b ? valorLugar(b) : 'carrossel'}
        opcoes={opcoesLugar(paginas)}
        ajuda={
          <>
            {LUGARES.map((l) => (
              <span class="ajuda-lugar">
                <strong>{l.nome}:</strong> {l.ajuda} {l.tamanho}
                <br />
              </span>
            ))}
          </>
        }
      />
      <CampoImagem
        rotulo="Imagem (computador)"
        nome="imagem"
        atual={b?.imagem_key ?? null}
        semRemover
        ajuda="JPG, PNG, WEBP ou GIF, até 8 MB. Evite texto pequeno: no celular a imagem encolhe."
      />
      <CampoImagem rotulo="Imagem para celular (opcional)" nome="imagem_celular" atual={b?.imagem_celular_key ?? null} ajuda="Mais alta que larga. Sem ela, o celular mostra a do computador." />
      <div class="linha-campos">
        <Campo rotulo="Link" nome="link" valor={b?.link} max={300} placeholder="/categoria/natal" ajuda="Para onde o banner leva. Ex.: /produtos, /produto/planner-2027 ou um https://. Vazio, não é clicável." />
        <Campo rotulo="Descrição da imagem" nome="texto" valor={b?.texto} max={160} placeholder="Kit de Natal com 30% de desconto" ajuda="O que o banner diz. Lida pelo Google e por quem usa leitor de tela." />
      </div>
    </>
  )
}

export function rotasBanners(app: AppPainel) {
  app.get('/banners', async (c) => {
    const { banners, paginas } = await dados(c)
    return tela(
      c,
      { ativo: 'banners', titulo: 'Banners' },
      <div class="pilha pilha--texto">
        {LUGARES.map((l) => {
          const doLugar = banners.filter((b) => b.posicao === l.posicao)
          if (!doLugar.length) return null
          return (
            <Cartao titulo={l.nome} descricao={l.ajuda}>
              <ul class="lista-banners">
                {doLugar.map((b) => (
                  <li>
                    <img src={urlImagem(b.imagem_key)} alt="" loading="lazy" />
                    <div class="lista-descontos__info">
                      <strong>
                        {b.texto || 'Sem descrição'} {b.ativo ? <Etiqueta cor="verde">No ar</Etiqueta> : <Etiqueta>Pausado</Etiqueta>}
                      </strong>
                      <small>
                        {b.posicao === 'pagina' ? `Página: ${paginas.find((p) => p.id === b.pagina_id)?.titulo ?? '?'} · ` : ''}
                        {b.link ? `Leva para ${b.link}` : 'Sem link'}
                        {b.imagem_celular_key ? ' · tem versão de celular' : ''}
                      </small>
                    </div>
                    <form method="post" action={`/painel/banners/${b.id}/acao`} class="grupo-botoes">
                      <input name="ordem" value={String(b.ordem)} type="number" class="campo-ordem" aria-label="Ordem" title="Ordem: o menor aparece primeiro" />
                      <Botao tipo="secundario" pequeno nome="acao" valor="ordem">
                        Mudar ordem
                      </Botao>
                      <a class="botao botao--secundario botao--pequeno" href={`/painel/banners/${b.id}`}>
                        Editar
                      </a>
                      <Botao tipo="secundario" pequeno nome="acao" valor={b.ativo ? 'pausar' : 'ativar'}>
                        {b.ativo ? 'Pausar' : 'Ativar'}
                      </Botao>
                      <Botao tipo="perigo" pequeno nome="acao" valor="excluir" icone="lixeira" rotulo="Excluir banner" confirmar="Excluir este banner?" confirmarCom="Excluir" />
                    </form>
                  </li>
                ))}
              </ul>
            </Cartao>
          )
        })}
        {!banners.length && (
          <Cartao>
            <Vazio titulo="Nenhum banner ainda" icone="imagem">
              <p>Sem banner, o topo da página inicial mostra a chamada escrita com as cores da loja (em Aparência).</p>
            </Vazio>
          </Cartao>
        )}
        <Cartao titulo="Novo banner" id="novo">
          <form method="post" action="/painel/banners" enctype="multipart/form-data" class="form" data-enviando="Enviando…">
            <CamposBanner paginas={paginas} />
            <div>
              <Botao icone="mais">Adicionar banner</Botao>
            </div>
          </form>
        </Cartao>
      </div>,
    )
  })

  app.post('/banners', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const { paginas } = await dados(c)
    const lugar = lerLugar(f.lugar, paginas)
    const img = arquivoEnviado(f.imagem)
    if (!lugar || !img) {
      avisar(c, !img ? 'Escolha a imagem do banner.' : 'Escolha onde o banner aparece.', 'erro')
      return c.redirect('/painel/banners#novo')
    }
    let chave: string
    let celular: string | null = null
    try {
      chave = await guardarImagem(c.env, loja.id, img)
      const cel = arquivoEnviado(f.imagem_celular)
      if (cel) celular = await guardarImagem(c.env, loja.id, cel)
    } catch (e) {
      avisar(c, `O banner não foi salvo: ${(e as Error).message}`, 'erro')
      return c.redirect('/painel/banners#novo')
    }
    const ultima = await c.env.DB.prepare('SELECT MAX(ordem) AS m FROM banners WHERE loja_id = ? AND posicao = ?').bind(loja.id, lugar.posicao).first<{ m: number | null }>()
    await c.env.DB.prepare(
      'INSERT INTO banners (id, loja_id, posicao, pagina_id, imagem_key, imagem_celular_key, link, texto, ordem, ativo, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
    )
      .bind(gerarId(), loja.id, lugar.posicao, lugar.pagina_id, chave, celular, linkValido(campo(f.link, 300)), campo(f.texto, 160), (ultima?.m ?? 0) + 1, agora())
      .run()
    avisar(c, `Banner no ar em “${NOME_LUGAR[lugar.posicao]}”.`)
    return c.redirect('/painel/banners')
  })

  app.get('/banners/:id', async (c) => {
    const { banners, paginas } = await dados(c)
    const b = banners.find((x) => x.id === c.req.param('id'))
    if (!b) return c.redirect('/painel/banners')
    return tela(
      c,
      { ativo: 'banners', titulo: 'Editar banner', voltar: { href: '/painel/banners', texto: 'Banners' } },
      <form method="post" action={`/painel/banners/${b.id}`} enctype="multipart/form-data" class="form pilha pilha--texto" data-enviando="Salvando…">
        <Cartao>
          <CamposBanner b={b} paginas={paginas} />
        </Cartao>
        <BarraAcoes>
          <Botao>Salvar banner</Botao>
        </BarraAcoes>
      </form>,
    )
  })

  app.post('/banners/:id', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const { banners, paginas } = await dados(c)
    const b = banners.find((x) => x.id === c.req.param('id'))
    if (!b) return c.redirect('/painel/banners')
    const lugar = lerLugar(f.lugar, paginas) ?? { posicao: b.posicao, pagina_id: b.pagina_id }
    let imagem = b.imagem_key
    let celular = b.imagem_celular_key
    const velhas: string[] = []
    try {
      const nova = arquivoEnviado(f.imagem)
      if (nova) {
        velhas.push(imagem)
        imagem = await guardarImagem(c.env, loja.id, nova)
      }
      const cel = arquivoEnviado(f.imagem_celular)
      if (cel) {
        if (celular) velhas.push(celular)
        celular = await guardarImagem(c.env, loja.id, cel)
      } else if (f.remover_imagem_celular && celular) {
        velhas.push(celular)
        celular = null
      }
    } catch (e) {
      avisar(c, `Nada foi mudado: ${(e as Error).message}`, 'erro')
      return c.redirect(`/painel/banners/${b.id}`)
    }
    await c.env.DB.prepare('UPDATE banners SET posicao = ?, pagina_id = ?, imagem_key = ?, imagem_celular_key = ?, link = ?, texto = ? WHERE id = ? AND loja_id = ?')
      .bind(lugar.posicao, lugar.pagina_id, imagem, celular, linkValido(campo(f.link, 300)), campo(f.texto, 160), b.id, loja.id)
      .run()
    await apagar(c.env, ...velhas)
    avisar(c, 'Banner salvo.')
    return c.redirect('/painel/banners')
  })

  app.post('/banners/:id/acao', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const b = await c.env.DB.prepare('SELECT * FROM banners WHERE id = ? AND loja_id = ?').bind(c.req.param('id'), loja.id).first<Banner>()
    if (!b) return c.redirect('/painel/banners')
    if (f.acao === 'excluir') {
      await c.env.DB.prepare('DELETE FROM banners WHERE id = ? AND loja_id = ?').bind(b.id, loja.id).run()
      await apagar(c.env, b.imagem_key, b.imagem_celular_key)
      avisar(c, 'Banner excluído.')
    } else if (f.acao === 'pausar' || f.acao === 'ativar') {
      await c.env.DB.prepare('UPDATE banners SET ativo = ? WHERE id = ? AND loja_id = ?').bind(f.acao === 'ativar' ? 1 : 0, b.id, loja.id).run()
      avisar(c, f.acao === 'ativar' ? 'Banner de volta na loja.' : 'Banner pausado: saiu da loja, mas continua guardado aqui.')
    } else if (f.acao === 'ordem') {
      const n = Math.round(Number(f.ordem))
      await c.env.DB.prepare('UPDATE banners SET ordem = ? WHERE id = ? AND loja_id = ?').bind(Number.isFinite(n) ? Math.max(-999, Math.min(999, n)) : b.ordem, b.id, loja.id).run()
      avisar(c, 'Ordem salva.')
    }
    return c.redirect('/painel/banners')
  })
}
