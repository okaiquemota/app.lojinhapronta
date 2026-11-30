/**
 * Páginas criadas pela lojista: Dúvidas, Como imprimir, Quem somos... Texto
 * simples (o mesmo das descrições de produto: "## " vira subtítulo, "- " vira
 * lista) e banners no meio, pela linha [banners].
 */
import type { AppPainel, Ctx } from './comum'
import { tela } from './comum'
import { AreaTexto, BarraAcoes, Botao, Campo, Cartao, Etiqueta, Marcador, Vazio, avisar } from '../ui'
import { agora, campo, slugificar } from '../../lib/formato'
import { gerarId } from '../../lib/seguranca'
import { urlDaLoja } from '../../lib/dominio'
import { apagar } from '../../lib/arquivos'
import type { Pagina } from '../../tipos'

/** Endereços que a vitrine já usa: a página não pode tomar o lugar deles. */
const RESERVADOS = new Set(['produtos', 'produto', 'categoria', 'carrinho', 'pedido', 'meus-pedidos', 'sobre', 'contato', 'termos-de-uso', 'politica-de-privacidade', 'politica-de-reembolso'])

const MODELOS: { titulo: string; conteudo: string }[] = [
  {
    titulo: 'Dúvidas frequentes',
    conteudo: `## Vou receber algo pelo correio?
Não. Os produtos são arquivos digitais (PDF). Nada físico é enviado.

## Quando recebo o arquivo?
Na hora em que o pagamento é aprovado: o botão de download aparece na tela e o link chega no seu e-mail.

## Posso imprimir quantas vezes quiser?
Sim, para o seu uso. Só não pode revender nem compartilhar o arquivo.

## E se eu não gostar?
Você tem 7 dias para pedir o reembolso. Fale com a gente pelo WhatsApp ou e-mail.`,
  },
  {
    titulo: 'Como imprimir',
    conteudo: `## Em casa
- Use papel A4 e marque "tamanho real" (100%) na hora de imprimir.
- Para cores mais vivas, escolha a qualidade "alta".

## Na gráfica
- Leve o PDF num pen drive ou mande pelo WhatsApp da gráfica.
- Peça papel 180 g para capas e atividades que vão ser recortadas.`,
  },
]

async function paginasDa(c: Ctx) {
  return (await c.env.DB.prepare('SELECT * FROM paginas WHERE loja_id = ? ORDER BY ordem, titulo').bind(c.get('loja').id).all<Pagina>()).results
}

function CamposPagina({ p, erros = {} }: { p?: Partial<Pagina>; erros?: Record<string, string> }) {
  return (
    <>
      <Campo rotulo="Título" nome="titulo" valor={p?.titulo} obrigatorio max={60} erro={erros.titulo} placeholder="Dúvidas frequentes" />
      <Campo rotulo="Endereço" nome="slug" valor={p?.slug} max={60} prefixo="/pagina/" erro={erros.slug} ajuda="Vazio, nasce do título. Letras, números e hífen." />
      <AreaTexto
        rotulo="Conteúdo"
        nome="conteudo"
        valor={p?.conteudo}
        linhas={16}
        max={20000}
        ajuda={
          <>
            Linha em branco separa parágrafos. Comece a linha com <code>## </code> para subtítulo e com <code>- </code> para item de lista. Escreva{' '}
            <code>[banners]</code> sozinho numa linha para pôr ali os banners desta página (em Banners).
          </>
        }
      />
      <Marcador nome="no_menu" marcado={p ? !!p.no_menu : true} rotulo="Mostrar no menu do topo" />
      <Marcador nome="no_rodape" marcado={p ? !!p.no_rodape : true} rotulo="Mostrar no rodapé" />
      <Marcador nome="publicada" marcado={p ? !!p.publicada : true} rotulo="Publicada" ajuda="Desmarcada, a página fica guardada aqui e some da loja." />
      <Campo rotulo="Ordem" nome="ordem" tipo="number" valor={String(p?.ordem ?? 0)} ajuda="No menu e no rodapé, o menor número aparece primeiro." />
    </>
  )
}

/** Lê e confere o formulário. Devolve os campos ou os erros. */
async function lerForm(c: Ctx, f: Record<string, unknown>, id?: string) {
  const titulo = campo(f.titulo, 60)
  const slug = slugificar(campo(f.slug, 60) || titulo, 60)
  const erros: Record<string, string> = {}
  if (titulo.length < 2) erros.titulo = 'Dê um título à página.'
  if (!slug) erros.slug = 'Escreva um endereço com letras ou números.'
  else if (RESERVADOS.has(slug)) erros.slug = 'Esse endereço já é usado pela loja. Escolha outro.'
  else if (await c.env.DB.prepare('SELECT 1 FROM paginas WHERE loja_id = ? AND slug = ? AND id <> ?').bind(c.get('loja').id, slug, id ?? '').first()) {
    erros.slug = 'Já existe uma página com esse endereço.'
  }
  const n = Math.round(Number(f.ordem))
  return {
    erros,
    p: {
      titulo,
      slug,
      conteudo: String(f.conteudo ?? '').replace(/\r\n?/g, '\n').slice(0, 20000),
      no_menu: f.no_menu ? 1 : 0,
      no_rodape: f.no_rodape ? 1 : 0,
      publicada: f.publicada ? 1 : 0,
      ordem: Number.isFinite(n) ? Math.max(-999, Math.min(999, n)) : 0,
    },
  }
}

function telaEditar(c: Ctx, p: Partial<Pagina>, erros: Record<string, string> = {}) {
  const nova = !p.id
  const temErro = Object.keys(erros).length > 0
  return tela(
    c,
    {
      ativo: 'paginas',
      titulo: nova ? 'Nova página' : 'Editar página',
      voltar: { href: '/painel/paginas', texto: 'Páginas' },
      aviso: temErro ? { tipo: 'erro', texto: 'Confira os campos marcados.' } : undefined,
      status: temErro ? 422 : 200,
    },
    <form method="post" action={nova ? '/painel/paginas' : `/painel/paginas/${p.id}`} class="form pilha pilha--texto" data-enviando="Salvando…">
      <Cartao>
        <CamposPagina p={p} erros={erros} />
      </Cartao>
      <BarraAcoes nota={nova ? undefined : 'As mudanças aparecem na loja assim que você salvar.'}>
        <Botao>{nova ? 'Criar página' : 'Salvar página'}</Botao>
      </BarraAcoes>
    </form>,
  )
}

export function rotasPaginas(app: AppPainel) {
  app.get('/paginas', async (c) => {
    const pgs = await paginasDa(c)
    const url = urlDaLoja(c.env, c.get('loja'))
    return tela(
      c,
      { ativo: 'paginas', titulo: 'Páginas', acoes: <a class="botao botao--principal" href="/painel/paginas/nova">Nova página</a> },
      <div class="pilha pilha--texto">
        <Cartao
          titulo="Suas páginas"
          descricao="Para o que não cabe na descrição dos produtos: dúvidas, como imprimir, quem faz o material. Termos, privacidade, reembolso e contato a loja já tem prontos."
        >
          {pgs.length ? (
            <ul class="lista-descontos">
              {pgs.map((p) => (
                <li>
                  <div class="lista-descontos__info">
                    <strong>
                      {p.titulo} {p.publicada ? <Etiqueta cor="verde">Publicada</Etiqueta> : <Etiqueta>Rascunho</Etiqueta>}
                    </strong>
                    <small>
                      /pagina/{p.slug}
                      {p.no_menu ? ' · no menu' : ''}
                      {p.no_rodape ? ' · no rodapé' : ''}
                    </small>
                  </div>
                  <div class="grupo-botoes">
                    {p.publicada ? (
                      <a class="botao botao--fantasma botao--pequeno" href={`${url}/pagina/${p.slug}`} target="_blank" rel="noopener">
                        Ver
                      </a>
                    ) : null}
                    <a class="botao botao--secundario botao--pequeno" href={`/painel/paginas/${p.id}`}>
                      Editar
                    </a>
                    <form method="post" action={`/painel/paginas/${p.id}/excluir`}>
                      <Botao tipo="perigo" pequeno icone="lixeira" rotulo={`Excluir ${p.titulo}`} confirmar={`Excluir a página “${p.titulo}”? Os banners dela também saem.`} confirmarCom="Excluir" />
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <Vazio titulo="Nenhuma página ainda" icone="arquivo">
              <p>Comece por um modelo e ajuste o texto:</p>
              <div class="grupo-botoes">
                {MODELOS.map((m, i) => (
                  <a class="botao botao--secundario botao--pequeno" href={`/painel/paginas/nova?modelo=${i}`}>
                    {m.titulo}
                  </a>
                ))}
              </div>
            </Vazio>
          )}
        </Cartao>
      </div>,
    )
  })

  app.get('/paginas/nova', (c) => {
    const m = MODELOS[Number(c.req.query('modelo'))]
    return telaEditar(c, m ? { titulo: m.titulo, conteudo: m.conteudo } : {})
  })

  app.post('/paginas', async (c) => {
    const { erros, p } = await lerForm(c, await c.req.parseBody())
    if (Object.keys(erros).length) return telaEditar(c, p, erros)
    const t = agora()
    await c.env.DB.prepare(
      'INSERT INTO paginas (id, loja_id, titulo, slug, conteudo, no_menu, no_rodape, publicada, ordem, criada_em, atualizada_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
      .bind(gerarId(), c.get('loja').id, p.titulo, p.slug, p.conteudo, p.no_menu, p.no_rodape, p.publicada, p.ordem, t, t)
      .run()
    avisar(c, p.publicada ? `Página “${p.titulo}” no ar.` : `Página “${p.titulo}” guardada como rascunho.`)
    return c.redirect('/painel/paginas')
  })

  app.get('/paginas/:id', async (c) => {
    const p = (await paginasDa(c)).find((x) => x.id === c.req.param('id'))
    if (!p) return c.redirect('/painel/paginas')
    return telaEditar(c, p)
  })

  app.post('/paginas/:id', async (c) => {
    const id = c.req.param('id')
    const atual = (await paginasDa(c)).find((x) => x.id === id)
    if (!atual) return c.redirect('/painel/paginas')
    const { erros, p } = await lerForm(c, await c.req.parseBody(), id)
    if (Object.keys(erros).length) return telaEditar(c, { ...p, id }, erros)
    await c.env.DB.prepare(
      'UPDATE paginas SET titulo = ?, slug = ?, conteudo = ?, no_menu = ?, no_rodape = ?, publicada = ?, ordem = ?, atualizada_em = ? WHERE id = ? AND loja_id = ?',
    )
      .bind(p.titulo, p.slug, p.conteudo, p.no_menu, p.no_rodape, p.publicada, p.ordem, agora(), id, c.get('loja').id)
      .run()
    avisar(c, 'Página salva.')
    return c.redirect('/painel/paginas')
  })

  app.post('/paginas/:id/excluir', async (c) => {
    const loja = c.get('loja')
    const id = c.req.param('id')
    const bs = await c.env.DB.prepare('SELECT imagem_key, imagem_celular_key FROM banners WHERE pagina_id = ? AND loja_id = ?').bind(id, loja.id).all<{ imagem_key: string; imagem_celular_key: string | null }>()
    await c.env.DB.batch([
      c.env.DB.prepare('DELETE FROM banners WHERE pagina_id = ? AND loja_id = ?').bind(id, loja.id),
      c.env.DB.prepare('DELETE FROM paginas WHERE id = ? AND loja_id = ?').bind(id, loja.id),
    ])
    await apagar(c.env, ...bs.results.flatMap((b) => [b.imagem_key, b.imagem_celular_key]))
    avisar(c, 'Página excluída.')
    return c.redirect('/painel/paginas')
  })
}
