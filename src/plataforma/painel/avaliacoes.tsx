/** Avaliações: o que as compradoras disseram. Aparecem na hora; aqui dá para esconder. */
import type { AppPainel } from './comum'
import { tela } from './comum'
import { Abas, Botao, Cartao, Etiqueta, Vazio, avisar } from '../ui'
import { dataBR, plural } from '../../lib/formato'
import { estrelasTexto, mediaTexto } from '../../lib/avaliacoes'
import type { Avaliacao } from '../../tipos'

export function rotasAvaliacoes(app: AppPainel) {
  app.get('/avaliacoes', async (c) => {
    const loja = c.get('loja')
    const ver = c.req.query('ver') === 'escondidas' ? 'escondidas' : null
    const [r, resumo] = await Promise.all([
      c.env.DB.prepare(
        `SELECT a.*, p.nome AS produto, p.id AS pid FROM avaliacoes a JOIN produtos p ON p.id = a.produto_id
          WHERE a.loja_id = ? ${ver ? 'AND a.visivel = 0' : ''} ORDER BY a.criado_em DESC LIMIT 300`,
      )
        .bind(loja.id)
        .all<Avaliacao & { produto: string; pid: string }>(),
      c.env.DB.prepare('SELECT AVG(nota) AS media, COUNT(*) AS n FROM avaliacoes WHERE loja_id = ? AND visivel = 1').bind(loja.id).first<{ media: number | null; n: number }>(),
    ])
    const n = resumo?.n ?? 0
    return tela(
      c,
      { ativo: 'avaliacoes', titulo: 'Avaliações' },
      <Cartao
        titulo={n ? `${mediaTexto(resumo?.media ?? 0)} de 5 · ${plural(n, 'avaliação publicada', 'avaliações publicadas')}` : undefined}
        descricao="Só quem comprou avalia, pela página do pedido. A avaliação aparece na hora na página do produto; esconda a que não fizer sentido."
      >
        <Abas
          rotulo="Filtrar avaliações"
          itens={[
            { href: '/painel/avaliacoes', texto: 'Todas', ativo: !ver },
            { href: '/painel/avaliacoes?ver=escondidas', texto: 'Escondidas', ativo: !!ver },
          ]}
        />
        {r.results.length ? (
          <ul class="lista-descontos">
            {r.results.map((a) => (
              <li>
                <div class="lista-descontos__info">
                  <strong>
                    <span class="estrelas-painel" aria-label={`Nota ${a.nota} de 5`}>
                      {estrelasTexto(a.nota)}
                    </span>
                    {a.nome}
                    {!a.visivel && <Etiqueta>Escondida</Etiqueta>}
                  </strong>
                  <small>
                    <a href={`/painel/produtos/${a.pid}`}>{a.produto}</a> · {dataBR(a.criado_em)}
                  </small>
                  {a.texto && <p>{a.texto}</p>}
                </div>
                <form method="post" action={`/painel/avaliacoes/${a.id}`} class="grupo-botoes">
                  <Botao tipo="secundario" pequeno nome="acao" valor={a.visivel ? 'esconder' : 'mostrar'}>
                    {a.visivel ? 'Esconder' : 'Mostrar'}
                  </Botao>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <Vazio titulo={ver ? 'Nenhuma avaliação escondida' : 'Nenhuma avaliação ainda'} icone="avaliacoes">
            <p>Três dias depois da compra, a cliente recebe um e-mail pedindo para contar o que achou.</p>
          </Vazio>
        )}
      </Cartao>,
    )
  })

  app.post('/avaliacoes/:id', async (c) => {
    const acao = (await c.req.parseBody()).acao
    if (acao === 'esconder' || acao === 'mostrar') {
      await c.env.DB.prepare('UPDATE avaliacoes SET visivel = ? WHERE id = ? AND loja_id = ?').bind(acao === 'mostrar' ? 1 : 0, c.req.param('id'), c.get('loja').id).run()
      avisar(c, acao === 'mostrar' ? 'Avaliação de volta na loja.' : 'Avaliação escondida. Ela não aparece mais na loja.')
    }
    return c.redirect('/painel/avaliacoes')
  })
}
