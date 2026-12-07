/** Relatório de vendas: o mês, os 12 últimos meses, o que mais vende e como pagam. */
import type { AppPainel } from "./comum";
import { tela } from "./comum";
import { Cartao, Vazio } from "../ui";
import { DIA, Variacao, inicioDoDia, reaisCurto } from "./inicio";
import { nomeDoMes, plural, reais, ultimosMeses } from "../../lib/formato";

const METODO: Record<string, string> = {
  pix: "Pix",
  cartao: "Cartão",
  boleto: "Boleto",
  gratis: "Grátis",
  manual: "Venda manual",
};
// Receita de cada item já com o desconto do pedido, na proporção do preço.
const RECEITA_ITEM = `CASE WHEN COALESCE(p.subtotal_centavos, p.total_centavos) > 0
  THEN i.preco_centavos * 1.0 * p.total_centavos / COALESCE(p.subtotal_centavos, p.total_centavos) ELSE 0 END`;

/** Barrinha com a porcentagem de um valor no total. */
function Parte({ valor, total }: { valor: number; total: number }) {
  const pct = Math.round((valor / total) * 100);
  return (
    <span class="parte">
      <span class="parte__trilho" aria-hidden="true">
        <span style={`width:${Math.max(2, pct)}%`}></span>
      </span>
      <span class="parte__pct">{pct}%</span>
    </span>
  );
}

export function rotasRelatorios(app: AppPainel) {
  app.get("/relatorios", async (c) => {
    const loja = c.get("loja");
    const env = c.env;
    const meses = ultimosMeses(12);
    const desde12 = new Date(
      Date.parse(`${meses[0]}-01T03:00:00Z`),
    ).toISOString();
    // Mesmos 30 dias do Início (de meia-noite em Brasília), e os 30 de antes para comparar.
    const hoje0 = inicioDoDia(Date.now());
    const desde30 = new Date(hoje0 - 29 * DIA).toISOString();
    const antes30 = new Date(hoje0 - 59 * DIA).toISOString();

    const [porMes, trinta, criados30, top, formas, cupons, ofertas, anterior] =
      await Promise.all([
        env.DB.prepare(
          `SELECT substr(datetime(pago_em, '-3 hours'), 1, 7) AS mes, COUNT(*) AS n, COALESCE(SUM(total_centavos), 0) AS soma
           FROM pedidos WHERE loja_id = ? AND status = 'pago' AND pago_em >= ? GROUP BY mes`,
        )
          .bind(loja.id, desde12)
          .all<{ mes: string; n: number; soma: number }>(),
        env.DB.prepare(
          `SELECT COUNT(*) AS n, COALESCE(SUM(total_centavos), 0) AS soma, COUNT(DISTINCT cliente_email) AS clientes FROM pedidos WHERE loja_id = ? AND status = 'pago' AND pago_em >= ?`,
        )
          .bind(loja.id, desde30)
          .first<{ n: number; soma: number; clientes: number }>(),
        env.DB.prepare(
          `SELECT COUNT(*) AS n, COALESCE(SUM(status = 'pago'), 0) AS pagos, COUNT(CASE WHEN criado_em < ?3 THEN 1 END) AS n_antes,
                COALESCE(SUM(status = 'pago' AND criado_em < ?3), 0) AS pagos_antes
           FROM pedidos WHERE loja_id = ?1 AND criado_em >= ?2 AND total_centavos > 0`,
        )
          .bind(loja.id, antes30, desde30)
          .first<{
            n: number;
            pagos: number;
            n_antes: number;
            pagos_antes: number;
          }>(),
        env.DB.prepare(
          `SELECT i.produto_id AS id, MAX(i.nome) AS nome, COUNT(*) AS n, CAST(ROUND(SUM(${RECEITA_ITEM})) AS INTEGER) AS soma
           FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id
          WHERE p.loja_id = ? AND p.status = 'pago' AND p.pago_em >= ?
          GROUP BY COALESCE(i.produto_id, i.nome) ORDER BY soma DESC, n DESC LIMIT 10`,
        )
          .bind(loja.id, desde12)
          .all<{ id: string | null; nome: string; n: number; soma: number }>(),
        env.DB.prepare(
          `SELECT COALESCE(metodo, '') AS metodo, COUNT(*) AS n, COALESCE(SUM(total_centavos), 0) AS soma FROM pedidos
          WHERE loja_id = ? AND status = 'pago' AND pago_em >= ? GROUP BY metodo ORDER BY soma DESC`,
        )
          .bind(loja.id, desde12)
          .all<{ metodo: string; n: number; soma: number }>(),
        env.DB.prepare(
          `SELECT cupom_codigo AS codigo, COUNT(*) AS n, COALESCE(SUM(desconto_centavos), 0) AS desconto, COALESCE(SUM(total_centavos), 0) AS soma FROM pedidos
          WHERE loja_id = ? AND status = 'pago' AND pago_em >= ? AND cupom_codigo IS NOT NULL GROUP BY cupom_codigo ORDER BY n DESC LIMIT 10`,
        )
          .bind(loja.id, desde12)
          .all<{ codigo: string; n: number; desconto: number; soma: number }>(),
        // Oferta do carrinho (order bump): quanto entrou a mais pela caixinha.
        env.DB.prepare(
          `SELECT i.produto_id AS id, MAX(i.nome) AS nome, COUNT(*) AS n, CAST(ROUND(SUM(${RECEITA_ITEM})) AS INTEGER) AS soma
           FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id
          WHERE p.loja_id = ? AND p.status = 'pago' AND p.pago_em >= ? AND i.oferta = 1
          GROUP BY COALESCE(i.produto_id, i.nome) ORDER BY soma DESC LIMIT 10`,
        )
          .bind(loja.id, desde12)
          .all<{ id: string | null; nome: string; n: number; soma: number }>(),
        env.DB.prepare(
          `SELECT COUNT(*) AS n, COALESCE(SUM(total_centavos), 0) AS soma FROM pedidos WHERE loja_id = ? AND status = 'pago' AND pago_em >= ? AND pago_em < ?`,
        )
          .bind(loja.id, antes30, desde30)
          .first<{ n: number; soma: number }>(),
      ]);
    // Recuperação de carrinho (src/lib/recuperacao.ts e lembretes.ts), 30 dias.
    const [lembretes, recuperadas, abandonadas] = await Promise.all([
      env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM pedidos WHERE loja_id = ?1 AND lembrete_enviado_em >= ?2)
              + (SELECT COUNT(*) FROM pedidos WHERE loja_id = ?1 AND lembrete2_enviado_em >= ?2)
              + (SELECT COUNT(*) FROM carrinhos_abandonados WHERE loja_id = ?1 AND lembrete1_em >= ?2)
              + (SELECT COUNT(*) FROM carrinhos_abandonados WHERE loja_id = ?1 AND lembrete2_em >= ?2) AS n,
                (SELECT COUNT(*) FROM carrinhos_abandonados WHERE loja_id = ?1 AND voltou_em >= ?2) AS voltaram`,
      )
        .bind(loja.id, desde30)
        .first<{ n: number; voltaram: number }>(),
      // Venda recuperada: pedido pago depois de um lembrete do pedido, ou
      // criado depois do lembrete do carrinho.
      env.DB.prepare(
        `SELECT COUNT(*) AS n, COALESCE(SUM(total_centavos), 0) AS soma FROM pedidos p
          WHERE p.loja_id = ?1 AND p.status = 'pago' AND p.pago_em >= ?2 AND p.total_centavos > 0
            AND ((p.lembrete_enviado_em IS NOT NULL AND p.pago_em > p.lembrete_enviado_em)
              OR EXISTS (SELECT 1 FROM carrinhos_abandonados ca WHERE ca.pedido_id = p.id AND ca.lembrete1_em IS NOT NULL AND ca.lembrete1_em < p.criado_em))`,
      )
        .bind(loja.id, desde30)
        .first<{ n: number; soma: number }>(),
      env.DB.prepare(
        `SELECT (SELECT COUNT(*) FROM carrinhos_abandonados WHERE loja_id = ?1 AND pedido_id IS NULL AND criado_em >= ?2)
              + (SELECT COUNT(*) FROM pedidos WHERE loja_id = ?1 AND criado_em >= ?2 AND total_centavos > 0 AND status <> 'pago') AS n`,
      )
        .bind(loja.id, desde30)
        .first<{ n: number }>(),
    ]);
    const ofertaN = ofertas.results.reduce((s, o) => s + o.n, 0);
    const ofertaSoma = ofertas.results.reduce((s, o) => s + o.soma, 0);

    const mapa = new Map(porMes.results.map((m) => [m.mes, m]));
    const serie = meses.map((m) => ({
      mes: m,
      n: mapa.get(m)?.n ?? 0,
      soma: mapa.get(m)?.soma ?? 0,
    }));
    const maior = Math.max(1, ...serie.map((s) => s.soma));
    const pagos30 = trinta?.n ?? 0;
    const ticket = pagos30 ? Math.round((trinta?.soma ?? 0) / pagos30) : 0;
    const tentativas = (criados30?.n ?? 0) - (criados30?.n_antes ?? 0);
    const pagosTentativas =
      (criados30?.pagos ?? 0) - (criados30?.pagos_antes ?? 0);
    const conversao = tentativas
      ? Math.round((pagosTentativas / tentativas) * 100)
      : null;
    const conversaoAntes = criados30?.n_antes
      ? Math.round(((criados30.pagos_antes ?? 0) / criados30.n_antes) * 100)
      : null;
    const somaAntes = anterior?.soma ?? 0;
    const pagosAntes = anterior?.n ?? 0;
    const ticketAntes = pagosAntes ? Math.round(somaAntes / pagosAntes) : 0;
    const total12 = serie.reduce((t, s) => t + s.soma, 0);
    const somaTop = top.results.reduce((t, s) => t + s.soma, 0) || 1;
    const somaFormas = formas.results.reduce((t, s) => t + s.soma, 0) || 1;
    const temVendas = serie.some((s) => s.n > 0);

    return tela(
      c,
      { ativo: "relatorios", titulo: "Relatórios" },
      <>
        <div class="numeros numeros--comparar">
          <div class="numero">
            <span>Vendas nos últimos 30 dias</span>
            <strong>
              {reais(trinta?.soma ?? 0)}{" "}
              <Variacao atual={trinta?.soma ?? 0} anterior={somaAntes} />
            </strong>
            <small>{reais(somaAntes)} nos 30 dias anteriores</small>
          </div>
          <div class="numero">
            <span>Pedidos pagos</span>
            <strong>
              {pagos30} <Variacao atual={pagos30} anterior={pagosAntes} />
            </strong>
            <small>{pagosAntes} antes</small>
          </div>
          <div class="numero">
            <span>Valor médio do pedido</span>
            <strong>
              {reais(ticket)} <Variacao atual={ticket} anterior={ticketAntes} />
            </strong>
            <small>{reais(ticketAntes)} antes</small>
          </div>
          <div class="numero">
            <span>Pedidos que viraram pagamento</span>
            <strong>
              {conversao === null ? "-" : `${conversao}%`}{" "}
              {conversao !== null && conversaoAntes !== null && (
                <Variacao atual={conversao} anterior={conversaoAntes} />
              )}
            </strong>
            <small>
              {conversaoAntes === null
                ? "sem pedidos antes"
                : `${conversaoAntes}% antes`}
            </small>
          </div>
        </div>

        {!temVendas ? (
          <Cartao>
            <Vazio titulo="Ainda sem vendas para mostrar" icone="relatorios">
              <p>
                Com as primeiras vendas, aqui aparecem o faturamento de cada
                mês, os produtos que mais vendem e as formas de pagamento.
              </p>
            </Vazio>
          </Cartao>
        ) : (
          <>
            <Cartao
              titulo="Vendas por mês"
              descricao="Pedidos pagos nos últimos 12 meses."
              acao={
                <span class="cartao__resumo">{reais(total12)} em 12 meses</span>
              }
            >
              <ol class="colunas" aria-label="Vendas por mês">
                {serie.map((s, i) => (
                  <li
                    class={
                      i === serie.length - 1 ? "colunas__atual" : undefined
                    }
                    tabindex={0}
                  >
                    <span
                      class="colunas__barra"
                      style={`height:${((s.soma / maior) * 100).toFixed(1)}%`}
                      aria-hidden="true"
                    >
                      {s.soma > 0 && (
                        <span class="colunas__rotulo">
                          {reaisCurto(s.soma)}
                        </span>
                      )}
                    </span>
                    <span class="colunas__mes">
                      {nomeDoMes(s.mes).split("/")[0]}
                      <span class="so-largo">/{s.mes.slice(2, 4)}</span>
                    </span>
                    <span class="colunas__valor">
                      {reais(s.soma)}
                      <small>{plural(s.n, "pedido", "pedidos")}</small>
                    </span>
                  </li>
                ))}
              </ol>
            </Cartao>

            <Cartao
              titulo="Mais vendidos"
              descricao="Últimos 12 meses. O valor já desconta cupons e promoções."
            >
              <div class="tabela-rolagem">
                <table class="tabela">
                  <thead>
                    <tr>
                      <th>Produto</th>
                      <th class="num">Vendas</th>
                      <th class="num">Faturamento</th>
                      <th class="so-largo">Parte do total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {top.results.map((t) => (
                      <tr>
                        <td>
                          {t.id ? (
                            <a href={`/painel/produtos/${t.id}`}>{t.nome}</a>
                          ) : (
                            t.nome
                          )}
                        </td>
                        <td class="num">{t.n}</td>
                        <td class="num">{reais(t.soma)}</td>
                        <td class="so-largo">
                          <Parte valor={t.soma} total={somaTop} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Cartao>

            <div class="grade-relatorio">
              <Cartao
                titulo="Formas de pagamento"
                descricao="Últimos 12 meses."
              >
                <table class="tabela">
                  <tbody>
                    {formas.results.map((f) => (
                      <tr>
                        <td>{METODO[f.metodo] ?? (f.metodo || "Outra")}</td>
                        <td class="num">{plural(f.n, "pedido", "pedidos")}</td>
                        <td class="num">{reais(f.soma)}</td>
                        <td class="so-largo">
                          <Parte valor={f.soma} total={somaFormas} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Cartao>
              <Cartao titulo="Cupons" descricao="Últimos 12 meses.">
                {cupons.results.length ? (
                  <table class="tabela">
                    <tbody>
                      {cupons.results.map((k) => (
                        <tr>
                          <td>{k.codigo}</td>
                          <td class="num">{plural(k.n, "uso", "usos")}</td>
                          <td class="num">
                            {reais(k.soma)}{" "}
                            <small class="texto-suave">
                              (−{reais(k.desconto)})
                            </small>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p class="texto-suave">
                    Nenhum cupom usado ainda.{" "}
                    <a href="/painel/descontos">Criar um cupom</a>
                  </p>
                )}
              </Cartao>
            </div>

            <Cartao
              titulo="Oferta no carrinho"
              descricao={
                ofertaN
                  ? `Últimos 12 meses: ${plural(ofertaN, "compradora levou", "compradoras levaram")} a oferta junto, somando ${reais(ofertaSoma)} a mais.`
                  : "Últimos 12 meses."
              }
            >
              {ofertas.results.length ? (
                <table class="tabela">
                  <tbody>
                    {ofertas.results.map((o) => (
                      <tr>
                        <td>
                          {o.id ? (
                            <a href={`/painel/produtos/${o.id}`}>{o.nome}</a>
                          ) : (
                            o.nome
                          )}
                        </td>
                        <td class="num">{plural(o.n, "venda", "vendas")}</td>
                        <td class="num">{reais(o.soma)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p class="texto-suave">
                  Nenhuma oferta levada ainda. Escolha uma na página de cada
                  produto, em “Oferta no carrinho”.
                </p>
              )}
            </Cartao>
          </>
        )}

        <Cartao
          titulo="Compras abandonadas"
          descricao={
            (recuperadas?.n ?? 0) > 0
              ? `Últimos 30 dias: os lembretes trouxeram de volta ${plural(recuperadas!.n, "venda", "vendas")}, somando ${reais(recuperadas!.soma)}.`
              : "Últimos 30 dias. Quem escreve o e-mail no carrinho ou gera o Pix e não paga recebe até dois lembretes."
          }
        >
          {loja.lembrete_pagamento ? (
            <table class="tabela">
              <tbody>
                <tr>
                  <td>Compras que ficaram pela metade</td>
                  <td class="num">{abandonadas?.n ?? 0}</td>
                </tr>
                <tr>
                  <td>Lembretes enviados</td>
                  <td class="num">{lembretes?.n ?? 0}</td>
                </tr>
                <tr>
                  <td>Voltaram ao carrinho pelo e-mail</td>
                  <td class="num">{lembretes?.voltaram ?? 0}</td>
                </tr>
                <tr>
                  <td>Vendas recuperadas</td>
                  <td class="num" style="white-space:nowrap">
                    {recuperadas?.n ?? 0} · {reais(recuperadas?.soma ?? 0)}
                  </td>
                </tr>
              </tbody>
            </table>
          ) : (
            <p class="texto-suave">
              Os lembretes estão desligados.{" "}
              <a href="/painel/configuracoes">Ligar em Dados da loja</a>
            </p>
          )}
        </Cartao>
      </>,
    );
  });
}
