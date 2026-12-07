/**
 * Administração da plataforma (só para quem está em ADMIN_EMAILS): visão geral
 * do negócio, lista de todas as lojas com filtros e a ficha de cada loja.
 */
import { Hono } from 'hono'
import type { Env, Loja, Pedido, VarsPlataforma } from '../tipos'
import { usuarioDaSessao, ehAdmin } from '../lib/sessao'
import { lojaDoDono, situacao } from '../lib/lojas'
import { FILTROS_LOJAS, estadoDaLoja, filtrarLojas, type Estado } from '../lib/admin'
import { urlDaLoja, enderecoVisivel } from '../lib/dominio'
import { dataBR, dataHoraBR, plural, reais } from '../lib/formato'
import { Painel } from './layout'
import { Abas, Cartao, Etiqueta, Icone, Paginacao, Vazio, paginaDaQuery } from './ui'
import { DIA, TabelaPedidos, Variacao, inicioDoDia } from './painel/inicio'
import { Parte } from './painel/relatorios'

const admin = new Hono<{ Bindings: Env; Variables: VarsPlataforma }>()

admin.use('*', async (c, next) => {
  const u = await usuarioDaSessao(c)
  if (!u || !ehAdmin(c.env, u.email)) return c.notFound()
  const loja = await lojaDoDono(c.env, u.id)
  if (!loja) return c.text('A conta de administração também precisa ter uma loja.', 403)
  c.set('usuario', u)
  c.set('loja', loja)
  c.header('Cache-Control', 'private, no-store')
  await next()
})

export type LinhaLoja = Loja & {
  email_dono: string
  nome_dono: string
  produtos: number
  produtos_venda: number
  vendas: number
  faturado: number
  ultima_venda: string | null
  mp: number
  ultimo_acesso: string | null
}

/** Todas as lojas com o que a administração precisa de cada uma (uma consulta só). */
async function todasAsLojas(env: Env): Promise<LinhaLoja[]> {
  const r = await env.DB.prepare(
    `SELECT l.*, u.email AS email_dono, u.nome AS nome_dono,
       (SELECT COUNT(*) FROM produtos p WHERE p.loja_id = l.id AND p.arquivado = 0) AS produtos,
       (SELECT COUNT(*) FROM produtos p WHERE p.loja_id = l.id AND p.ativo = 1 AND p.arquivado = 0) AS produtos_venda,
       (SELECT COUNT(*) FROM pedidos o WHERE o.loja_id = l.id AND o.status = 'pago' AND o.total_centavos > 0) AS vendas,
       (SELECT COALESCE(SUM(total_centavos), 0) FROM pedidos o WHERE o.loja_id = l.id AND o.status = 'pago') AS faturado,
       (SELECT MAX(pago_em) FROM pedidos o WHERE o.loja_id = l.id AND o.status = 'pago' AND o.total_centavos > 0) AS ultima_venda,
       EXISTS (SELECT 1 FROM lojas_mp m WHERE m.loja_id = l.id) AS mp,
       (SELECT MAX(criado_em) FROM sessoes s WHERE s.usuario_id = l.dono_id) AS ultimo_acesso
     FROM lojas l JOIN usuarios u ON u.id = l.dono_id ORDER BY l.criada_em DESC LIMIT 5000`,
  ).all<LinhaLoja>()
  return r.results
}

function EtiquetaLoja({ l }: { l: Loja }) {
  const s = situacao(l)
  if (s.tipo === 'assinante' && s.isenta) return <Etiqueta cor="verde">Loja da casa</Etiqueta>
  if (s.tipo === 'assinante') return s.atrasada ? <Etiqueta cor="amarelo">Pagamento atrasado</Etiqueta> : <Etiqueta cor="verde">{l.assinatura_status === 'trialing' ? 'Assinante (no teste)' : 'Assinante'}</Etiqueta>
  if (s.tipo === 'teste') return <Etiqueta cor="azul">Teste até {dataBR(s.ate)}</Etiqueta>
  if (s.tipo === 'cancelada') return <Etiqueta cor="amarelo">Cancelada, no ar até {dataBR(s.ate)}</Etiqueta>
  if (s.tipo === 'fechada') return <Etiqueta>Fechada pela dona</Etiqueta>
  return <Etiqueta cor="vermelho">Fora do ar</Etiqueta>
}

const NOME_PLANO: Record<string, string> = { essencial: 'Essencial', profissional: 'Profissional' }

/** Situação da assinatura no Stripe, em português. */
const STATUS_STRIPE: Record<string, string> = {
  active: 'Ativa',
  trialing: 'Assinada, ainda no teste grátis',
  past_due: 'Cobrança falhou, tentando de novo',
  unpaid: 'Não paga',
  canceled: 'Encerrada',
  incomplete: 'Primeiro pagamento pendente',
  incomplete_expired: 'Primeiro pagamento não feito',
  paused: 'Pausada',
}

/** "há 3 dias", "hoje", para datas recentes na lista. */
function haQuanto(iso: string | null): string {
  if (!iso) return '-'
  const dias = Math.floor((inicioDoDia(Date.now()) - inicioDoDia(Date.parse(iso))) / DIA)
  if (dias <= 0) return 'hoje'
  if (dias === 1) return 'ontem'
  if (dias < 31) return `há ${dias} dias`
  return dataBR(iso)
}

admin.get('/', async (c) => {
  const env = c.env
  const hoje0 = inicioDoDia(Date.now())
  const desde30 = new Date(hoje0 - 29 * DIA).toISOString()
  const antes30 = new Date(hoje0 - 59 * DIA).toISOString()
  const [lojas, mrr, gmv] = await Promise.all([
    todasAsLojas(env),
    env.DB.prepare(
      `SELECT COALESCE(SUM(p.preco_centavos), 0) AS v FROM lojas l JOIN planos p ON p.id = l.plano_id
        WHERE l.assinatura_status IN ('active', 'past_due') AND l.assinatura_cancelada = 0 AND l.isenta = 0`,
    ).first<{ v: number }>(),
    env.DB.prepare(
      `SELECT COALESCE(SUM(CASE WHEN pago_em >= ?2 THEN total_centavos END), 0) AS atual,
              COALESCE(SUM(CASE WHEN pago_em < ?2 THEN total_centavos END), 0) AS anterior,
              COUNT(CASE WHEN pago_em >= ?2 AND total_centavos > 0 THEN 1 END) AS pedidos
         FROM pedidos WHERE status = 'pago' AND pago_em >= ?1`,
    )
      .bind(antes30, desde30)
      .first<{ atual: number; anterior: number; pedidos: number }>(),
  ])

  const reais_ = lojas.filter((l) => !l.isenta)
  const estados = reais_.map((l) => ({ l, e: estadoDaLoja(l) }))
  const conta = (...e: Estado[]) => estados.filter((x) => e.includes(x.e)).length
  const assinantes = conta('assinante', 'atrasada')
  const emTeste = conta('teste')
  const novas = reais_.filter((l) => l.criada_em >= desde30).length
  const novasAntes = reais_.filter((l) => l.criada_em >= antes30 && l.criada_em < desde30).length

  // Cadastros por dia nos últimos 30 dias.
  const dias = Array.from({ length: 30 }, (_, i) => new Date(hoje0 - (29 - i) * DIA + 3 * 3_600_000).toISOString().slice(0, 10))
  const porDia = new Map<string, number>()
  for (const l of reais_) {
    const d = new Date(Date.parse(l.criada_em) - 3 * 3_600_000).toISOString().slice(0, 10)
    porDia.set(d, (porDia.get(d) ?? 0) + 1)
  }
  const serie = dias.map((d) => ({ dia: d, n: porDia.get(d) ?? 0 }))
  const maior = Math.max(1, ...serie.map((s) => s.n))

  // Funil: de quem criou a loja até quem paga.
  const total = reais_.length || 1
  const funil = [
    { texto: 'Criaram a loja', n: reais_.length },
    { texto: 'Têm produto à venda', n: reais_.filter((l) => l.produtos_venda > 0).length },
    { texto: 'Conectaram o Mercado Pago', n: reais_.filter((l) => l.mp).length },
    { texto: 'Venderam pelo menos uma vez', n: reais_.filter((l) => l.vendas > 0).length },
    { texto: 'Assinaram', n: assinantes + conta('cancelada') },
  ]

  // O que pede uma ação hoje.
  const em3 = new Date(hoje0 + 4 * DIA).toISOString()
  const terminando = estados.filter((x) => x.e === 'teste' && x.l.teste_ate <= em3).map((x) => x.l)
  const atrasadas = estados.filter((x) => x.e === 'atrasada').map((x) => x.l)
  const tresDias = new Date(Date.now() - 3 * DIA).toISOString()
  const paradas = estados.filter((x) => x.e === 'teste' && x.l.criada_em < tresDias && x.l.produtos === 0).map((x) => x.l)

  const ListaAtencao = ({ lista, vazio, extra }: { lista: LinhaLoja[]; vazio: string; extra: (l: LinhaLoja) => string }) =>
    lista.length ? (
      <ul class="lista-admin">
        {lista.slice(0, 6).map((l) => (
          <li>
            <a href={`/admin/lojas/${l.id}`}>{l.nome}</a>
            <small>{extra(l)}</small>
          </li>
        ))}
        {lista.length > 6 && (
          <li class="lista-admin__mais">
            <small>e mais {lista.length - 6}</small>
          </li>
        )}
      </ul>
    ) : (
      <p class="texto-suave">{vazio}</p>
    )

  return c.html(
    <Painel env={env} usuario={c.get('usuario')} loja={c.get('loja')} area="admin" ativo="admin" titulo="Visão geral" subtitulo={`${plural(reais_.length, 'loja', 'lojas')} na plataforma, sem contar as da casa.`}>
      <div class="numeros numeros--comparar">
        <div class="numero">
          <span>Receita mensal</span>
          <strong>{reais(mrr?.v ?? 0)}</strong>
          <small>{reais((mrr?.v ?? 0) * 12)} por ano</small>
        </div>
        <div class="numero">
          <span>Assinantes</span>
          <strong>{assinantes}</strong>
          <small>{reais_.length ? `${Math.round((assinantes / reais_.length) * 100)}% das lojas` : 'nenhuma loja ainda'}</small>
        </div>
        <div class="numero">
          <span>Lojas novas (30 dias)</span>
          <strong>
            {novas} <Variacao atual={novas} anterior={novasAntes} />
          </strong>
          <small>
            {novasAntes} antes · {emTeste} em teste agora
          </small>
        </div>
        <div class="numero">
          <span>Vendido pelas lojas (30 dias)</span>
          <strong>
            {reais(gmv?.atual ?? 0)} <Variacao atual={gmv?.atual ?? 0} anterior={gmv?.anterior ?? 0} />
          </strong>
          <small>{plural(gmv?.pedidos ?? 0, 'pedido pago', 'pedidos pagos')}</small>
        </div>
      </div>

      <div class="grade-admin">
        <Cartao titulo="Lojas criadas por dia" descricao="Últimos 30 dias." acao={<span class="cartao__resumo">{plural(novas, 'loja nova', 'lojas novas')}</span>}>
          <ol class="colunas colunas--dias" aria-label="Lojas criadas por dia">
            {serie.map((s, i) => (
              <li class={i === serie.length - 1 ? 'colunas__atual' : undefined} tabindex={0}>
                <span class="colunas__barra" style={`height:${((s.n / maior) * 100).toFixed(1)}%`} aria-hidden="true">
                  {s.n > 0 && <span class="colunas__rotulo">{s.n}</span>}
                </span>
                {(i === 0 || i === 14 || i === 29) && <span class="colunas__mes">{i === 29 ? 'Hoje' : dataBR(`${s.dia}T12:00:00Z`).slice(0, 5)}</span>}
                <span class="colunas__valor">
                  {dataBR(`${s.dia}T12:00:00Z`)}
                  <small>{plural(s.n, 'loja', 'lojas')}</small>
                </span>
              </li>
            ))}
          </ol>
        </Cartao>

        <Cartao titulo="Do cadastro à assinatura" descricao="Todas as lojas, sem contar as da casa.">
          <table class="tabela tabela--funil">
            <tbody>
              {funil.map((f) => (
                <tr>
                  <td>{f.texto}</td>
                  <td class="num">{f.n}</td>
                  <td>
                    <Parte valor={f.n} total={total} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Cartao>
      </div>

      <div class="grade-relatorio grade-relatorio--3">
        <Cartao titulo="Teste terminando" descricao="Em até 3 dias, sem assinatura.">
          <ListaAtencao lista={terminando} vazio="Nenhum teste termina nos próximos 3 dias." extra={(l) => `termina ${dataBR(l.teste_ate)} · ${plural(l.produtos_venda, 'produto', 'produtos')}`} />
        </Cartao>
        <Cartao titulo="Pagamento atrasado" descricao="O cartão falhou na renovação.">
          <ListaAtencao lista={atrasadas} vazio="Nenhuma assinatura atrasada." extra={(l) => `desde ${dataBR(l.assinatura_atrasada_desde)}`} />
        </Cartao>
        <Cartao titulo="Pararam no começo" descricao="Criaram a loja há 3 dias ou mais e não cadastraram produto.">
          <ListaAtencao lista={paradas} vazio="Todas as lojas em teste já têm produto." extra={(l) => `criada ${haQuanto(l.criada_em)} · ${l.email_dono}`} />
        </Cartao>
      </div>

      <Cartao class="cartao--tabela" titulo="Lojas mais recentes" acao={<a href="/admin/lojas">Ver todas</a>}>
        <TabelaLojas lojas={lojas.slice(0, 8)} env={env} />
      </Cartao>
    </Painel>,
  )
})

function TabelaLojas({ lojas, env }: { lojas: LinhaLoja[]; env: Env }) {
  return (
    <div class="tabela-rolagem">
      <table class="tabela tabela--lojas">
        <thead>
          <tr>
            <th>Loja</th>
            <th class="so-largo">Dona</th>
            <th>Situação</th>
            <th class="num so-largo">Produtos</th>
            <th class="num so-largo">Vendas</th>
            <th class="num">Vendido</th>
            <th class="so-largo">Último acesso</th>
          </tr>
        </thead>
        <tbody>
          {lojas.map((l) => (
            <tr>
              <td>
                <a href={`/admin/lojas/${l.id}`} class="tabela__principal">
                  {l.nome}
                </a>
                <small>
                  {enderecoVisivel(env, l)} · criada {haQuanto(l.criada_em)}
                </small>
              </td>
              <td class="so-largo">
                {l.nome_dono}
                <small>{l.email_dono}</small>
              </td>
              <td>
                <EtiquetaLoja l={l} />
                {l.plano_id && !l.isenta && <small>{NOME_PLANO[l.plano_id] ?? l.plano_id}</small>}
              </td>
              <td class="num so-largo">{l.produtos_venda}</td>
              <td class="num so-largo">{l.vendas}</td>
              <td class="num">{reais(l.faturado)}</td>
              <td class="so-largo fraco">{haQuanto(l.ultimo_acesso)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const POR_PAGINA = 50

admin.get('/lojas', async (c) => {
  const env = c.env
  const q = (c.req.query('q') ?? '').trim().slice(0, 80)
  const ver = FILTROS_LOJAS.some((f) => f.valor === c.req.query('ver')) ? (c.req.query('ver') ?? '') : ''
  const pagina = paginaDaQuery(c.req.query('pagina'))
  const lojas = await todasAsLojas(env)
  const buscadas = filtrarLojas(lojas, '', q)
  const lista = filtrarLojas(buscadas, ver, '')
  const qs = (extra: Record<string, string>) => {
    const u = new URLSearchParams({ ...(q ? { q } : {}), ...extra })
    for (const [k, v] of [...u.entries()]) if (!v) u.delete(k)
    const t = u.toString()
    return `/admin/lojas${t ? `?${t}` : ''}`
  }
  return c.html(
    <Painel env={env} usuario={c.get('usuario')} loja={c.get('loja')} area="admin" ativo="admin-lojas" titulo="Lojas" busca={q}>
      <Cartao class="cartao--tabela">
        <div class="barra-filtros">
          <Abas
            rotulo="Filtrar lojas"
            itens={FILTROS_LOJAS.map((f) => ({ href: qs({ ver: f.valor }), texto: f.texto, ativo: f.valor === ver, contagem: filtrarLojas(buscadas, f.valor, '').length }))}
          />
        </div>
        <form method="get" class="filtros-lista" role="search">
          {ver && <input type="hidden" name="ver" value={ver} />}
          <div class="busca-painel">
            <Icone nome="busca" />
            <input type="search" name="q" value={q} placeholder="Nome, endereço ou e-mail da dona" aria-label="Buscar loja" />
          </div>
          {q && (
            <a class="filtros-lista__limpar" href={qs({ ver, q: '' }).replace(/q=[^&]*&?/, '')}>
              Limpar busca
            </a>
          )}
        </form>
        {lista.length ? (
          <>
            <TabelaLojas lojas={lista.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA)} env={env} />
            <Paginacao base={qs({ ver })} pagina={pagina} porPagina={POR_PAGINA} total={lista.length} />
          </>
        ) : (
          <Vazio titulo="Nenhuma loja encontrada" icone="busca">
            <p>Confira o nome, o endereço ou o e-mail, ou veja todas as lojas.</p>
          </Vazio>
        )}
      </Cartao>
    </Painel>,
  )
})

admin.get('/lojas/:id', async (c) => {
  const env = c.env
  const id = c.req.param('id')
  const [linhas, pedidos, mp] = await Promise.all([
    todasAsLojas(env),
    env.DB.prepare('SELECT * FROM pedidos WHERE loja_id = ? ORDER BY criado_em DESC LIMIT 10').bind(id).all<Pedido>(),
    env.DB.prepare('SELECT conta, conectado_em FROM lojas_mp WHERE loja_id = ?').bind(id).first<{ conta: string; conectado_em: string }>(),
  ])
  const l = linhas.find((x) => x.id === id)
  if (!l) return c.notFound()
  const url = urlDaLoja(env, l)
  const estado = estadoDaLoja(l)
  const passos = [
    { feito: !!l.documento.trim(), texto: 'Preencheu os dados da loja (CPF ou CNPJ)' },
    { feito: !!l.mp, texto: mp ? `Conectou o Mercado Pago (${mp.conta || 'conta conectada'})` : 'Conectou o Mercado Pago' },
    { feito: l.produtos_venda > 0, texto: `Tem produto à venda (${l.produtos_venda} de ${l.produtos})` },
    { feito: !!l.logo_key, texto: 'Pôs a logo' },
    { feito: l.vendas > 0, texto: l.vendas ? `Vendeu (${plural(l.vendas, 'venda', 'vendas')})` : 'Vendeu' },
    { feito: ['assinante', 'atrasada', 'casa', 'cancelada'].includes(estado), texto: 'Assinou' },
  ]
  const whats = l.whatsapp.replace(/\D/g, '')
  return c.html(
    <Painel
      env={env}
      usuario={c.get('usuario')}
      loja={c.get('loja')}
      area="admin"
      ativo="admin-lojas"
      titulo={l.nome}
      voltar={{ href: '/admin/lojas', texto: 'Lojas' }}
      subtitulo={
        <>
          {enderecoVisivel(env, l)} · criada em {dataBR(l.criada_em)}
        </>
      }
      acoes={
        <>
          <a class="botao botao--secundario botao--pequeno" href={`mailto:${l.email_dono}`}>
            <Icone nome="email" /> E-mail
          </a>
          {whats && (
            <a class="botao botao--secundario botao--pequeno" href={`https://wa.me/${whats.length <= 11 ? `55${whats}` : whats}`} target="_blank" rel="noopener">
              <Icone nome="conversa" /> WhatsApp
            </a>
          )}
          <a class="botao botao--principal botao--pequeno" href={url} target="_blank" rel="noopener">
            <Icone nome="externo" /> Abrir loja
          </a>
        </>
      }
    >
      <div class="numeros">
        <div class="numero">
          <span>Produtos à venda</span>
          <strong>{l.produtos_venda}</strong>
        </div>
        <div class="numero">
          <span>Vendas</span>
          <strong>{l.vendas}</strong>
        </div>
        <div class="numero">
          <span>Vendido</span>
          <strong>{reais(l.faturado)}</strong>
        </div>
        <div class="numero">
          <span>Última venda</span>
          <strong>{l.ultima_venda ? haQuanto(l.ultima_venda) : '-'}</strong>
        </div>
      </div>

      <div class="grade-pedido">
        <div>
          <Cartao titulo="Primeiros passos" acao={<span class="cartao__resumo">{passos.filter((p) => p.feito).length} de {passos.length}</span>}>
            <ul class="passos-admin">
              {passos.map((p) => (
                <li class={p.feito ? 'feito' : undefined}>
                  <span class="passos-admin__marca" aria-hidden="true">
                    {p.feito && <Icone nome="check" />}
                  </span>
                  {p.texto}
                  <span class="sr-only">{p.feito ? ' (feito)' : ' (falta)'}</span>
                </li>
              ))}
            </ul>
          </Cartao>
          <Cartao class="cartao--tabela" titulo="Últimos pedidos">
            {pedidos.results.length ? <TabelaPedidos pedidos={pedidos.results} compacta semLink /> : <Vazio titulo="Nenhum pedido ainda" icone="pedidos" />}
          </Cartao>
        </div>
        <div>
          <Cartao titulo="Assinatura" acao={<EtiquetaLoja l={l} />}>
            <dl class="dados">
              <dt>Plano</dt>
              <dd>{l.isenta ? 'Loja da casa, sem mensalidade' : l.plano_id ? (NOME_PLANO[l.plano_id] ?? l.plano_id) : 'Nenhum'}</dd>
              <dt>Teste grátis</dt>
              <dd>até {dataBR(l.teste_ate)}</dd>
              {l.assinatura_status && (
                <>
                  <dt>No Stripe</dt>
                  <dd>
                    {STATUS_STRIPE[l.assinatura_status] ?? l.assinatura_status}
                    {l.assinatura_cancelada ? ' (cancelou, não renova)' : ''}
                  </dd>
                </>
              )}
              {l.assinatura_valida_ate && (
                <>
                  <dt>Pago até</dt>
                  <dd>{dataBR(l.assinatura_valida_ate)}</dd>
                </>
              )}
              {l.assinatura_atrasada_desde && (
                <>
                  <dt>Atrasada desde</dt>
                  <dd>{dataBR(l.assinatura_atrasada_desde)}</dd>
                </>
              )}
            </dl>
            {l.stripe_cliente_id && (
              <a class="botao botao--secundario botao--pequeno" href={`https://dashboard.stripe.com/customers/${encodeURIComponent(l.stripe_cliente_id)}`} target="_blank" rel="noopener">
                <Icone nome="externo" /> Ver no Stripe
              </a>
            )}
          </Cartao>
          <Cartao titulo="Dona">
            <dl class="dados">
              <dt>Nome</dt>
              <dd>{l.nome_dono}</dd>
              <dt>E-mail</dt>
              <dd>
                <a href={`mailto:${l.email_dono}`}>{l.email_dono}</a>
              </dd>
              {l.whatsapp && (
                <>
                  <dt>WhatsApp</dt>
                  <dd>{l.whatsapp}</dd>
                </>
              )}
              {l.instagram && (
                <>
                  <dt>Instagram</dt>
                  <dd>
                    <a href={`https://instagram.com/${l.instagram.replace(/^@/, '')}`} target="_blank" rel="noopener">
                      @{l.instagram.replace(/^@/, '')}
                    </a>
                  </dd>
                </>
              )}
              <dt>Último acesso</dt>
              <dd>{l.ultimo_acesso ? dataHoraBR(l.ultimo_acesso) : '-'}</dd>
            </dl>
          </Cartao>
        </div>
      </div>
    </Painel>,
  )
})

export default admin
