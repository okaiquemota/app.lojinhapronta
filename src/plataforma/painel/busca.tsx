/**
 * Busca geral do painel (campo do topo, atalho Ctrl K): procura ao mesmo tempo
 * em vendas, produtos e clientes e mostra os primeiros de cada um, com link
 * para a lista completa já filtrada.
 */
import type { AppPainel } from './comum'
import { tela } from './comum'
import { Cartao, Etiqueta, Vazio } from '../ui'
import { TabelaPedidos } from './inicio'
import { clientes } from './clientes'
import { dataBR, plural, reais } from '../../lib/formato'
import type { Pedido, Produto } from '../../tipos'

const MAX = 6

/** Termo da busca pronto para LIKE: sem curinga digitado pela lojista. */
function termoLike(q: string): string {
  return `%${q.replace(/[%_\\]/g, '')}%`
}

export function rotasBusca(app: AppPainel) {
  app.get('/buscar', async (c) => {
    const loja = c.get('loja')
    const q = (c.req.query('q') ?? '').trim().slice(0, 80)
    if (!q) return c.redirect('/painel')

    const numero = Number(q.replace('#', ''))
    const ehNumero = Number.isInteger(numero) && numero > 0
    const t = termoLike(q)
    const [pedidos, produtos, achadas] = await Promise.all([
      (ehNumero
        ? c.env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? AND numero = ? LIMIT 1').bind(loja.id, numero)
        : c.env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? AND (cliente_email LIKE ? OR cliente_nome LIKE ?) ORDER BY criado_em DESC LIMIT ?').bind(loja.id, t, t, MAX)
      ).all<Pedido>(),
      c.env.DB.prepare('SELECT * FROM produtos WHERE loja_id = ? AND arquivado = 0 AND nome LIKE ? ORDER BY ativo DESC, nome LIMIT ?').bind(loja.id, t, MAX).all<Produto>(),
      ehNumero ? Promise.resolve([]) : clientes(c, q, MAX),
    ])

    // Número de pedido exato: vai direto para ele.
    if (ehNumero && pedidos.results.length === 1 && !produtos.results.length) return c.redirect(`/painel/pedidos/${pedidos.results[0].id}`)

    const nada = !pedidos.results.length && !produtos.results.length && !achadas.length
    const qs = encodeURIComponent(q)
    return tela(
      c,
      { ativo: 'busca', titulo: `Resultados para “${q}”`, busca: q },
      nada ? (
        <Cartao>
          <Vazio titulo="Nada encontrado" icone="busca">
            <p>Busque pelo número do pedido, pelo nome ou e-mail de quem comprou, ou pelo nome do produto.</p>
          </Vazio>
        </Cartao>
      ) : (
        <div class="resultados">
          {pedidos.results.length > 0 && (
            <Cartao
              class="cartao--tabela"
              titulo={
                <>
                  Vendas<span class="contagem">{pedidos.results.length >= MAX ? `${MAX}+` : pedidos.results.length}</span>
                </>
              }
              acao={<a href={`/painel/pedidos?q=${qs}`}>Ver todas</a>}
            >
              <TabelaPedidos pedidos={pedidos.results} />
            </Cartao>
          )}
          {produtos.results.length > 0 && (
            <Cartao
              class="cartao--tabela"
              titulo={
                <>
                  Produtos<span class="contagem">{produtos.results.length >= MAX ? `${MAX}+` : produtos.results.length}</span>
                </>
              }
              acao={<a href={`/painel/produtos?q=${qs}`}>Ver todos</a>}
            >
              <div class="tabela-rolagem">
                <table class="tabela">
                  <thead>
                    <tr>
                      <th>Produto</th>
                      <th>Situação</th>
                      <th class="num">Preço</th>
                    </tr>
                  </thead>
                  <tbody>
                    {produtos.results.map((p) => (
                      <tr>
                        <td>
                          <a class="tabela__principal" href={`/painel/produtos/${p.id}`}>
                            {p.nome}
                          </a>
                        </td>
                        <td>{p.ativo ? <Etiqueta cor="verde">À venda</Etiqueta> : <Etiqueta>Escondido</Etiqueta>}</td>
                        <td class="num">{p.preco_centavos ? reais(p.preco_centavos) : 'Grátis'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Cartao>
          )}
          {achadas.length > 0 && (
            <Cartao
              class="cartao--tabela"
              titulo={
                <>
                  Clientes<span class="contagem">{achadas.length >= MAX ? `${MAX}+` : achadas.length}</span>
                </>
              }
              acao={<a href={`/painel/clientes?q=${qs}`}>Ver todas</a>}
            >
              <div class="tabela-rolagem">
                <table class="tabela">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th class="num">Compras</th>
                      <th class="num">Total</th>
                      <th>Última compra</th>
                    </tr>
                  </thead>
                  <tbody>
                    {achadas.map((k) => (
                      <tr>
                        <td>
                          <a class="tabela__principal" href={`/painel/pedidos?q=${encodeURIComponent(k.email)}`}>
                            {k.nome}
                          </a>
                          <small>{k.email}</small>
                        </td>
                        <td class="num">{plural(k.compras, 'compra', 'compras')}</td>
                        <td class="num">{reais(k.gasto)}</td>
                        <td class="fraco">{dataBR(k.ultima)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Cartao>
          )}
        </div>
      ),
    )
  })
}
