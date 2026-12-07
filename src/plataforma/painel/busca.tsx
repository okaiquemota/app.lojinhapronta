/**
 * Busca geral do painel (campo do topo, atalho Ctrl K): procura ao mesmo tempo
 * em vendas, produtos e clientes e mostra os primeiros de cada um, com link
 * para a lista completa já filtrada.
 */
import type { AppPainel } from './comum'
import { tela } from './comum'
import { Cartao, Etiqueta, Vazio } from '../ui'
import { TabelaPedidos } from './inicio'
import { MENU } from '../layout'
import { clientes } from './clientes'
import { dataBR, plural, reais, termoDeBusca } from '../../lib/formato'
import type { Pedido, Produto } from '../../tipos'

const MAX = 6


/** Atalhos que a busca do topo oferece além das telas do menu. */
const ATALHOS = [
  { texto: 'Novo produto', href: '/painel/produtos/novo', termos: 'cadastrar criar produto pdf material' },
  { texto: 'Venda manual', href: '/painel/pedidos/novo', termos: 'registrar venda pix whatsapp manual' },
  { texto: 'Criar cupom', href: '/painel/descontos', termos: 'cupom desconto promocao codigo' },
  { texto: 'Desconto no Pix', href: '/painel/descontos', termos: 'pix desconto' },
  { texto: 'Conectar o Mercado Pago', href: '/painel/pagamentos', termos: 'mercado pago recebimento dinheiro conta' },
  { texto: 'Domínio próprio', href: '/painel/dominio', termos: 'dominio endereco site com br' },
  { texto: 'Trocar senha', href: '/painel/conta', termos: 'senha conta acesso' },
  { texto: 'Baixar planilha de vendas', href: '/painel/pedidos.csv', termos: 'planilha excel exportar vendas csv' },
  { texto: 'Baixar planilha de clientes', href: '/painel/clientes.csv', termos: 'planilha excel exportar clientes csv' },
  { texto: 'Trazer produtos de outra plataforma', href: '/painel/importar', termos: 'importar mudar hotmart kiwify nuvemshop' },
]

/** Sem acento e em minúsculas, para "relatorio" achar "Relatórios". */
function simples(texto: string) {
  return texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}

type Sugestao = { grupo: string; texto: string; detalhe?: string; href: string }

/** Telas e atalhos que batem com o que foi digitado (todos, com a busca vazia). */
function telasQueBatem(q: string): Sugestao[] {
  const alvo = simples(q)
  const telas = MENU.flatMap((g) => g.itens.map((i) => ({ texto: i.texto, href: i.href, termos: g.titulo ?? '' })))
  const todas = [...telas, ...ATALHOS]
  // Campo vazio: o que mais se faz (criar e vender) e as telas do dia a dia.
  if (!alvo)
    return [
      ...ATALHOS.slice(0, 3).map((t) => ({ grupo: 'Fazer agora', texto: t.texto, href: t.href })),
      ...telas.slice(0, 7).map((t) => ({ grupo: 'Ir para', texto: t.texto, href: t.href })),
    ]
  return todas
    .filter((t) => simples(`${t.texto} ${t.termos}`).includes(alvo))
    .slice(0, 5)
    .map((t) => ({ grupo: 'Ir para', texto: t.texto, href: t.href }))
}

const ROTULO_STATUS: Record<Pedido['status'], string> = { pago: 'Pago', pendente: 'Aguardando pagamento', cancelado: 'Cancelado', reembolsado: 'Reembolsado' }

export function rotasBusca(app: AppPainel) {
  // Sugestões enquanto digita, para a busca do topo (JSON; a página completa é /buscar).
  app.get('/buscar.json', async (c) => {
    const loja = c.get('loja')
    const q = (c.req.query('q') ?? '').trim().slice(0, 80)
    const itens: Sugestao[] = telasQueBatem(q)
    if (q.length >= 2) {
      const numero = Number(q.replace('#', ''))
      const ehNumero = Number.isInteger(numero) && numero > 0
      const t = termoDeBusca(q)
      const [pedidos, produtos, achadas] = await Promise.all([
        (ehNumero
          ? c.env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? AND numero = ? LIMIT 1').bind(loja.id, numero)
          : c.env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? AND (cliente_email LIKE ? OR cliente_nome LIKE ?) ORDER BY criado_em DESC LIMIT 4').bind(loja.id, t, t)
        ).all<Pedido>(),
        c.env.DB.prepare('SELECT * FROM produtos WHERE loja_id = ? AND arquivado = 0 AND nome LIKE ? ORDER BY ativo DESC, nome LIMIT 4').bind(loja.id, t).all<Produto>(),
        ehNumero ? Promise.resolve([]) : clientes(c, q, 3),
      ])
      for (const p of pedidos.results)
        itens.push({ grupo: 'Vendas', texto: `#${p.numero} · ${p.cliente_nome}`, detalhe: `${reais(p.total_centavos)} · ${ROTULO_STATUS[p.status]}`, href: `/painel/pedidos/${p.id}` })
      for (const p of produtos.results)
        itens.push({ grupo: 'Produtos', texto: p.nome, detalhe: `${p.preco_centavos ? reais(p.preco_centavos) : 'Grátis'}${p.ativo ? '' : ' · escondido'}`, href: `/painel/produtos/${p.id}` })
      for (const k of achadas)
        itens.push({ grupo: 'Clientes', texto: k.nome, detalhe: k.email, href: `/painel/pedidos?q=${encodeURIComponent(k.email)}` })
    }
    return c.json({ itens }, 200, { 'Cache-Control': 'private, no-store' })
  })

  app.get('/buscar', async (c) => {
    const loja = c.get('loja')
    const q = (c.req.query('q') ?? '').trim().slice(0, 80)
    if (!q) return c.redirect('/painel')

    const numero = Number(q.replace('#', ''))
    const ehNumero = Number.isInteger(numero) && numero > 0
    const t = termoDeBusca(q)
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
