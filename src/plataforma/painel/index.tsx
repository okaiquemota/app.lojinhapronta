import { Hono } from 'hono'
import type { Env, VarsPlataforma } from '../../tipos'
import { usuarioELojaDaSessao } from '../../lib/sessao'
import { TelaCentral } from '../layout'
import { rotasInicio } from './inicio'
import { rotasProdutos } from './produtos'
import { rotasImportar } from './importar'
import { rotasVendas } from './vendas'
import { rotasLoja } from './loja'
import { rotasRecebimento } from './recebimento'
import { rotasDominio } from './dominio'
import { rotasDescontos } from './descontos'
import { rotasClientes } from './clientes'
import { rotasAvaliacoes } from './avaliacoes'
import { rotasRelatorios } from './relatorios'
import { rotasBanners } from './banners'
import { rotasPaginas } from './paginas'
import { rotasBusca } from './busca'

const painel = new Hono<{ Bindings: Env; Variables: VarsPlataforma }>()

painel.use('*', async (c, next) => {
  const s = await usuarioELojaDaSessao(c)
  if (!s) {
    const url = new URL(c.req.url)
    return c.redirect(`/entrar?volta=${encodeURIComponent(url.pathname + url.search)}`)
  }
  const { usuario: u, loja } = s
  if (!loja) {
    return c.html(
      <TelaCentral titulo="Conta sem loja">
        <p>Esta conta não tem loja. Fale com o suporte da Lojinha Pronta.</p>
      </TelaCentral>,
      404,
    )
  }
  c.set('usuario', u)
  c.set('loja', loja)
  c.header('Cache-Control', 'private, no-store')
  await next()
})

rotasInicio(painel)
rotasClientes(painel)
rotasProdutos(painel)
rotasImportar(painel)
rotasVendas(painel)
rotasLoja(painel)
rotasRecebimento(painel)
rotasDominio(painel)
rotasDescontos(painel)
rotasAvaliacoes(painel)
rotasRelatorios(painel)
rotasBanners(painel)
rotasPaginas(painel)
rotasBusca(painel)

export default painel
