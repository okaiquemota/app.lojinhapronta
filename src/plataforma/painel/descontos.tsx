/**
 * Descontos: cupons, promoções automáticas do carrinho e desconto no Pix.
 * As contas moram em src/lib/descontos.ts; aqui só se cadastra e liga/desliga.
 */
import type { AppPainel, Ctx } from './comum'
import { tela } from './comum'
import { Botao, Campo, Cartao, Etiqueta, Icone, Nota, Selecao, Vazio, avisar } from '../ui'
import { agora, campo, centavosDeTexto, dataBR, reais } from '../../lib/formato'
import { gerarId } from '../../lib/seguranca'
import { codigoDeCupom, nomeDaPromocao, nomeDoCupom, type Cupom, type Promocao } from '../../lib/descontos'
import { urlDaLoja } from '../../lib/dominio'

/** "2026-12-31" (campo de data) → fim desse dia em Brasília, em ISO. */
export function fimDoDia(data: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return null
  const t = Date.parse(`${data}T23:59:59-03:00`)
  return Number.isFinite(t) ? new Date(t).toISOString() : null
}

function SituacaoDesconto({ ativo, valido_ate, esgotado }: { ativo: number; valido_ate: string | null; esgotado?: boolean }) {
  if (!ativo) return <Etiqueta>Pausado</Etiqueta>
  if (valido_ate && valido_ate < agora()) return <Etiqueta cor="cinza">Vencido</Etiqueta>
  if (esgotado) return <Etiqueta cor="cinza">Esgotado</Etiqueta>
  return <Etiqueta cor="verde">Valendo</Etiqueta>
}

function AcoesDesconto({ acao, ativo, nome }: { acao: string; ativo: number; nome: string }) {
  return (
    <form method="post" action={acao} class="grupo-botoes">
      <Botao tipo="secundario" pequeno nome="acao" valor={ativo ? 'pausar' : 'ativar'}>
        {ativo ? 'Pausar' : 'Ativar'}
      </Botao>
      <Botao tipo="perigo" pequeno nome="acao" valor="excluir" icone="lixeira" rotulo={`Excluir ${nome}`} confirmar={`Excluir ${nome}?`} confirmarCom="Excluir" />
    </form>
  )
}

async function telaDescontos(c: Ctx, erros: Record<string, string> = {}, valores: Record<string, string> = {}) {
  const loja = c.get('loja')
  const [cupons, promos, usos] = await Promise.all([
    c.env.DB.prepare('SELECT * FROM cupons WHERE loja_id = ? ORDER BY criado_em DESC').bind(loja.id).all<Cupom>(),
    c.env.DB.prepare('SELECT * FROM promocoes WHERE loja_id = ? ORDER BY criado_em DESC').bind(loja.id).all<Promocao>(),
    c.env.DB.prepare(
      `SELECT cupom_id, COALESCE(SUM(desconto_centavos), 0) AS d, COALESCE(SUM(total_centavos), 0) AS t
         FROM pedidos WHERE loja_id = ? AND status = 'pago' AND cupom_id IS NOT NULL GROUP BY cupom_id`,
    )
      .bind(loja.id)
      .all<{ cupom_id: string; d: number; t: number }>(),
  ])
  const vendasDoCupom = new Map(usos.results.map((u) => [u.cupom_id, u]))
  const url = urlDaLoja(c.env, loja)
  const temErro = Object.keys(erros).length > 0

  return tela(
    c,
    { ativo: 'descontos', titulo: 'Descontos', aviso: temErro ? { tipo: 'erro', texto: 'Confira os campos marcados.' } : undefined, status: temErro ? 422 : 200 },
    <div class="pilha pilha--texto">
      <Cartao titulo="Cupons" descricao="A cliente digita o código no carrinho. Também dá para mandar o link com o cupom já aplicado.">
        {cupons.results.length ? (
          <ul class="lista-descontos">
            {cupons.results.map((k) => {
              const v = vendasDoCupom.get(k.id)
              const link = `${url}/?cupom=${encodeURIComponent(k.codigo)}`
              return (
                <li>
                  <div class="lista-descontos__info">
                    <strong>
                      {k.codigo} <SituacaoDesconto ativo={k.ativo} valido_ate={k.valido_ate} esgotado={k.usos_max != null && k.usos >= k.usos_max} />
                    </strong>
                    <small>
                      {nomeDoCupom(k, reais)}
                      {k.minimo_centavos > 0 ? ` · compras a partir de ${reais(k.minimo_centavos)}` : ''}
                      {k.valido_ate ? ` · até ${dataBR(k.valido_ate)}` : ''}
                    </small>
                    <small>
                      Usado {k.usos} {k.usos === 1 ? 'vez' : 'vezes'}
                      {k.usos_max != null ? ` de ${k.usos_max}` : ''}
                      {v ? ` · ${reais(v.t)} em vendas` : ''}
                    </small>
                  </div>
                  <div class="grupo-botoes">
                    <button type="button" class="botao botao--fantasma botao--pequeno" data-copiar={link}>
                      <Icone nome="copiar" /> Copiar link
                    </button>
                    <AcoesDesconto acao={`/painel/descontos/cupons/${k.id}`} ativo={k.ativo} nome={`o cupom ${k.codigo}`} />
                  </div>
                </li>
              )
            })}
          </ul>
        ) : (
          <Vazio titulo="Nenhum cupom ainda" icone="descontos">
            <p>Exemplos: BEMVINDA10 para quem segue no Instagram, VOLTAASAULAS em fevereiro.</p>
          </Vazio>
        )}
        <hr />
        <h3 class="subtitulo-cartao">Novo cupom</h3>
        <form method="post" action="/painel/descontos/cupons" class="form">
          <div class="linha-campos">
            <Campo rotulo="Código" nome="codigo" valor={valores.codigo} obrigatorio max={30} placeholder="BEMVINDA10" erro={erros.codigo} ajuda="Letras e números, sem espaço." />
            <Selecao
              rotulo="Tipo"
              nome="tipo"
              valor={valores.tipo ?? 'porcentagem'}
              opcoes={[
                { valor: 'porcentagem', texto: 'Porcentagem (%)' },
                { valor: 'valor', texto: 'Valor fixo (R$)' },
              ]}
            />
            <Campo rotulo="Desconto" nome="valor" valor={valores.valor} obrigatorio max={10} modo="decimal" placeholder="10" erro={erros.valor} ajuda="10 = 10% ou R$ 10,00, conforme o tipo." />
          </div>
          <div class="linha-campos">
            <Campo rotulo="Compra mínima (opcional)" nome="minimo" valor={valores.minimo} prefixo="R$" moeda placeholder="0,00" />
            <Campo rotulo="Limite de usos (opcional)" nome="usos_max" valor={valores.usos_max} tipo="number" min={1} modo="numeric" ajuda="Vazio = sem limite." />
            <Campo rotulo="Vale até (opcional)" nome="valido_ate" valor={valores.valido_ate} tipo="date" erro={erros.valido_ate} />
          </div>
          <div>
            <Botao tipo="secundario" icone="mais">
              Criar cupom
            </Botao>
          </div>
        </form>
      </Cartao>

      <Cartao titulo="Promoções no carrinho" descricao="Valem sozinhas, sem código. Se a cliente também usar um cupom, fica o maior desconto: os dois não se somam.">
        {promos.results.length ? (
          <ul class="lista-descontos">
            {promos.results.map((p) => (
              <li>
                <div class="lista-descontos__info">
                  <strong>
                    {nomeDaPromocao(p)} <SituacaoDesconto ativo={p.ativo} valido_ate={p.valido_ate} />
                  </strong>
                  <small>{p.valido_ate ? `Até ${dataBR(p.valido_ate)}` : 'Sem data para acabar'}</small>
                </div>
                <AcoesDesconto acao={`/painel/descontos/promocoes/${p.id}`} ativo={p.ativo} nome={`a promoção “${nomeDaPromocao(p)}”`} />
              </li>
            ))}
          </ul>
        ) : (
          <Vazio titulo="Nenhuma promoção ainda" icone="descontos">
            <p>“Leve 3, pague 2” faz a cliente levar o kit inteiro em vez de um material só.</p>
          </Vazio>
        )}
        <hr />
        <h3 class="subtitulo-cartao">Nova promoção</h3>
        <form method="post" action="/painel/descontos/promocoes" class="form">
          <div class="linha-campos">
            <Selecao
              rotulo="Tipo"
              id="c-promo-tipo"
              nome="tipo"
              valor={valores.ptipo ?? 'leve_pague'}
              opcoes={[
                { valor: 'leve_pague', texto: 'Leve X, pague Y' },
                { valor: 'progressivo', texto: '% de desconto a partir de X produtos' },
              ]}
            />
            <Campo rotulo="Quantidade de produtos (X)" nome="quantidade" valor={valores.quantidade} obrigatorio tipo="number" min={2} modo="numeric" placeholder="3" erro={erros.quantidade} />
            <Campo
              rotulo="Paga (Y) ou % de desconto"
              nome="pvalor"
              valor={valores.pvalor}
              obrigatorio
              tipo="number"
              min={1}
              modo="numeric"
              placeholder="2"
              erro={erros.pvalor}
              ajuda="Leve 3, pague 2: escreva 2. Desconto de 15%: escreva 15."
            />
          </div>
          <div class="linha-campos">
            <Campo rotulo="Vale até (opcional)" id="c-promo-valido_ate" nome="valido_ate" valor={valores.pvalido_ate} tipo="date" erro={erros.pvalido_ate} />
          </div>
          <div>
            <Botao tipo="secundario" icone="mais">
              Criar promoção
            </Botao>
          </div>
        </form>
      </Cartao>

      <Cartao titulo="Desconto no Pix" descricao="O Pix não tem taxa de parcelamento nem risco de estorno: vale dar um desconto para quem paga com ele.">
        <form method="post" action="/painel/descontos/pix" class="form form--linha">
          <Campo rotulo="Desconto no Pix (%)" nome="desconto_pix" valor={String(loja.desconto_pix || '')} tipo="number" min={0} modo="numeric" placeholder="0" erro={erros.desconto_pix} />
          <Botao tipo="secundario">Salvar</Botao>
        </form>
        <p class="campo__ajuda">
          Vazio ou 0 = sem desconto. Com desconto, o carrinho mostra dois botões: “Pagar com Pix” (com o desconto, o checkout abre só com Pix) e “Cartão ou boleto”.
          Soma com cupom e promoção.
        </p>
        {loja.desconto_pix > 0 && <Nota tipo="ok">Quem paga com Pix ganha {loja.desconto_pix}% de desconto.</Nota>}
      </Cartao>
    </div>,
  )
}

export function rotasDescontos(app: AppPainel) {
  app.get('/descontos', (c) => telaDescontos(c))

  app.post('/descontos/cupons', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const valores = {
      codigo: campo(f.codigo, 40),
      tipo: f.tipo === 'valor' ? 'valor' : 'porcentagem',
      valor: campo(f.valor, 12),
      minimo: campo(f.minimo, 20),
      usos_max: campo(f.usos_max, 6),
      valido_ate: campo(f.valido_ate, 10),
    }
    const erros: Record<string, string> = {}
    const codigo = codigoDeCupom(valores.codigo)
    if (codigo.length < 3) erros.codigo = 'Use pelo menos 3 letras ou números.'
    else if (await c.env.DB.prepare('SELECT 1 FROM cupons WHERE loja_id = ? AND codigo = ?').bind(loja.id, codigo).first()) erros.codigo = 'Já existe um cupom com esse código.'
    let valor: number | null
    if (valores.tipo === 'porcentagem') {
      const n = Math.round(Number(valores.valor.replace(',', '.').replace('%', '')))
      valor = Number.isFinite(n) && n >= 1 && n <= 100 ? n : null
      if (valor === null) erros.valor = 'Escreva uma porcentagem de 1 a 100.'
    } else {
      valor = centavosDeTexto(valores.valor)
      if (!valor) erros.valor = 'Escreva o valor do desconto, por exemplo 5 para R$ 5,00.'
    }
    const validoAte = valores.valido_ate ? fimDoDia(valores.valido_ate) : null
    if (valores.valido_ate && (!validoAte || validoAte < agora())) erros.valido_ate = 'Escolha uma data de hoje em diante.'
    if (Object.keys(erros).length) return telaDescontos(c, erros, valores)

    const usosMax = valores.usos_max ? Math.max(1, Math.min(100000, Number(valores.usos_max) || 1)) : null
    await c.env.DB.prepare(
      `INSERT INTO cupons (id, loja_id, codigo, tipo, valor, minimo_centavos, usos_max, valido_ate, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(gerarId(), loja.id, codigo, valores.tipo, valor, centavosDeTexto(valores.minimo) ?? 0, usosMax, validoAte, agora())
      .run()
    avisar(c, `Cupom ${codigo} criado. Copie o link e mande para as clientes.`)
    return c.redirect('/painel/descontos')
  })

  app.post('/descontos/cupons/:id', async (c) => {
    const acao = (await c.req.parseBody()).acao
    const loja = c.get('loja')
    const id = c.req.param('id')
    if (acao === 'excluir') {
      await c.env.DB.prepare('DELETE FROM cupons WHERE id = ? AND loja_id = ?').bind(id, loja.id).run()
      avisar(c, 'Cupom excluído. Os pedidos que já usaram continuam com o desconto registrado.')
    } else if (acao === 'pausar' || acao === 'ativar') {
      await c.env.DB.prepare('UPDATE cupons SET ativo = ? WHERE id = ? AND loja_id = ?').bind(acao === 'ativar' ? 1 : 0, id, loja.id).run()
      avisar(c, acao === 'ativar' ? 'Cupom ativado.' : 'Cupom pausado. Ninguém consegue usar até você ativar de novo.')
    }
    return c.redirect('/painel/descontos')
  })

  app.post('/descontos/promocoes', async (c) => {
    const loja = c.get('loja')
    const f = await c.req.parseBody()
    const valores = {
      ptipo: f.tipo === 'progressivo' ? 'progressivo' : 'leve_pague',
      quantidade: campo(f.quantidade, 4),
      pvalor: campo(f.pvalor, 4),
      pvalido_ate: campo(f.valido_ate, 10),
    }
    const erros: Record<string, string> = {}
    const qtd = Math.round(Number(valores.quantidade))
    const v = Math.round(Number(valores.pvalor))
    if (!Number.isFinite(qtd) || qtd < 2 || qtd > 50) erros.quantidade = 'Escreva de 2 a 50 produtos.'
    if (valores.ptipo === 'leve_pague') {
      if (!Number.isFinite(v) || v < 1 || (Number.isFinite(qtd) && v >= qtd)) erros.pvalor = 'Ela paga menos do que leva: em “leve 3, pague 2”, escreva 2.'
    } else if (!Number.isFinite(v) || v < 1 || v > 90) erros.pvalor = 'Escreva uma porcentagem de 1 a 90.'
    const validoAte = valores.pvalido_ate ? fimDoDia(valores.pvalido_ate) : null
    if (valores.pvalido_ate && (!validoAte || validoAte < agora())) erros.pvalido_ate = 'Escolha uma data de hoje em diante.'
    if (Object.keys(erros).length) return telaDescontos(c, erros, valores)

    await c.env.DB.prepare('INSERT INTO promocoes (id, loja_id, tipo, quantidade, valor, valido_ate, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(gerarId(), loja.id, valores.ptipo, qtd, v, validoAte, agora())
      .run()
    avisar(c, `Promoção “${nomeDaPromocao({ tipo: valores.ptipo as Promocao['tipo'], quantidade: qtd, valor: v })}” no ar. Que tal avisar na faixa do topo da loja, em Aparência?`)
    return c.redirect('/painel/descontos')
  })

  app.post('/descontos/promocoes/:id', async (c) => {
    const acao = (await c.req.parseBody()).acao
    const loja = c.get('loja')
    const id = c.req.param('id')
    if (acao === 'excluir') {
      await c.env.DB.prepare('DELETE FROM promocoes WHERE id = ? AND loja_id = ?').bind(id, loja.id).run()
      avisar(c, 'Promoção excluída.')
    } else if (acao === 'pausar' || acao === 'ativar') {
      await c.env.DB.prepare('UPDATE promocoes SET ativo = ? WHERE id = ? AND loja_id = ?').bind(acao === 'ativar' ? 1 : 0, id, loja.id).run()
      avisar(c, acao === 'ativar' ? 'Promoção ativada.' : 'Promoção pausada.')
    }
    return c.redirect('/painel/descontos')
  })

  app.post('/descontos/pix', async (c) => {
    const bruto = campo((await c.req.parseBody()).desconto_pix, 4)
    const n = bruto ? Math.round(Number(bruto.replace(',', '.'))) : 0
    if (!Number.isFinite(n) || n < 0 || n > 30) return telaDescontos(c, { desconto_pix: 'Escreva de 0 a 30%.' })
    await c.env.DB.prepare('UPDATE lojas SET desconto_pix = ?, atualizada_em = ? WHERE id = ?').bind(n, agora(), c.get('loja').id).run()
    avisar(c, n ? `Pronto: ${n}% de desconto no Pix.` : 'Desconto no Pix desligado.')
    return c.redirect('/painel/descontos')
  })
}

