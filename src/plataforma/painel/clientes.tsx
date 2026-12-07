/**
 * Clientes: quem já comprou na loja, montado a partir dos pedidos pagos (não há
 * cadastro de compradora). Dá para exportar em planilha, e as vendas também.
 */
import type { AppPainel, Ctx } from "./comum";
import { tela } from "./comum";
import { Botao, Cartao, Icone, Paginacao, Vazio, paginaDaQuery } from "../ui";
import {
  dataBR,
  dataHoraBR,
  plural,
  planilhaCsv,
  reais,
  reaisCsv,
  slugificar,
  termoDeBusca,
} from "../../lib/formato";
import type { Pedido } from "../../tipos";

type Cliente = {
  email: string;
  nome: string;
  compras: number;
  gasto: number;
  primeira: string;
  ultima: string;
};

export async function clientes(
  c: Ctx,
  q: string,
  limite: number,
  inicio = 0,
): Promise<Cliente[]> {
  const args: unknown[] = [c.get("loja").id];
  let filtro = "";
  if (q) {
    filtro = "AND (cliente_email LIKE ? OR cliente_nome LIKE ?)";
    const t = termoDeBusca(q);
    args.push(t, t);
  }
  // No SQLite, a coluna solta ao lado de MAX() vem da mesma linha: o nome é o da compra mais recente.
  const r = await c.env.DB.prepare(
    `SELECT cliente_email AS email, cliente_nome AS nome, MAX(pago_em) AS ultima, COUNT(*) AS compras,
            COALESCE(SUM(total_centavos), 0) AS gasto, MIN(pago_em) AS primeira
       FROM pedidos WHERE loja_id = ? AND status = 'pago' ${filtro}
      GROUP BY cliente_email ORDER BY ultima DESC LIMIT ${limite} OFFSET ${inicio}`,
  )
    .bind(...args)
    .all<Cliente>();
  return r.results;
}

function arquivoCsv(c: Ctx, nome: string, corpo: string) {
  const loja = slugificar(c.get("loja").nome) || "loja";
  const dia = new Date().toISOString().slice(0, 10);
  return c.body(corpo, 200, {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="${nome}-${loja}-${dia}.csv"`,
    "Cache-Control": "private, no-store",
  });
}

const POR_PAGINA = 50;

export function rotasClientes(app: AppPainel) {
  app.get("/clientes", async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 80);
    const pagina = paginaDaQuery(c.req.query("pagina"));
    const loja = c.get("loja").id;
    const t = termoDeBusca(q);
    const [lista, total, achados] = await Promise.all([
      clientes(c, q, POR_PAGINA, (pagina - 1) * POR_PAGINA),
      c.env.DB.prepare(
        `SELECT COUNT(DISTINCT cliente_email) AS n FROM pedidos WHERE loja_id = ? AND status = 'pago'`,
      )
        .bind(loja)
        .first<{ n: number }>(),
      q
        ? c.env.DB.prepare(
            `SELECT COUNT(DISTINCT cliente_email) AS n FROM pedidos WHERE loja_id = ? AND status = 'pago' AND (cliente_email LIKE ? OR cliente_nome LIKE ?)`,
          )
            .bind(loja, t, t)
            .first<{ n: number }>()
        : null,
    ]);
    const n = total?.n ?? 0;
    const naLista = q ? (achados?.n ?? 0) : n;
    return tela(
      c,
      {
        ativo: "clientes",
        titulo: "Clientes",
        acoes: n ? (
          <Botao href="/painel/clientes.csv" tipo="secundario" icone="baixar">
            Baixar planilha
          </Botao>
        ) : undefined,
      },
      <Cartao
        class="cartao--tabela"
        titulo={n ? plural(n, "cliente", "clientes") : undefined}
        descricao={
          n
            ? "Quem já comprou na sua loja. Use a planilha para avisar sobre lançamentos (só para quem comprou de você)."
            : undefined
        }
      >
        {n > 0 && (
          <form method="get" class="filtros-lista" role="search">
            <div class="busca-painel">
              <Icone nome="busca" />
              <input
                type="search"
                name="q"
                value={q}
                placeholder="Nome ou e-mail"
                aria-label="Buscar cliente"
              />
            </div>
            {q && (
              <a class="filtros-lista__limpar" href="/painel/clientes">
                Limpar busca
              </a>
            )}
          </form>
        )}
        {lista.length ? (
          <>
            <div class="tabela-rolagem">
              <table class="tabela tabela--clientes">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th class="num so-largo">Compras</th>
                    <th class="num">Total</th>
                    <th>Última compra</th>
                  </tr>
                </thead>
                <tbody>
                  {lista.map((k) => (
                    <tr>
                      <td class="col-cliente">
                        <a
                          class="tabela__principal"
                          href={`/painel/pedidos?q=${encodeURIComponent(k.email)}`}
                        >
                          {k.nome}
                        </a>
                        <small>{k.email}</small>
                      </td>
                      <td class="num so-largo">{k.compras}</td>
                      <td class="num">{reais(k.gasto)}</td>
                      <td>{dataBR(k.ultima)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Paginacao
              base={
                q
                  ? `/painel/clientes?q=${encodeURIComponent(q)}`
                  : "/painel/clientes"
              }
              pagina={pagina}
              porPagina={POR_PAGINA}
              total={naLista}
            />
          </>
        ) : q ? (
          <Vazio titulo={`Ninguém encontrado para “${q}”`} icone="busca">
            <Botao href="/painel/clientes" tipo="secundario">
              Ver todos
            </Botao>
          </Vazio>
        ) : (
          <Vazio titulo="Nenhuma cliente ainda" icone="clientes">
            <p>
              Quem comprar na loja aparece aqui, com quantas vezes comprou e
              quanto gastou.
            </p>
          </Vazio>
        )}
      </Cartao>,
    );
  });

  app.get("/clientes.csv", async (c) => {
    const lista = await clientes(c, "", 50000);
    return arquivoCsv(
      c,
      "clientes",
      planilhaCsv(
        [
          "Nome",
          "E-mail",
          "Compras",
          "Total gasto (R$)",
          "Primeira compra",
          "Última compra",
        ],
        lista.map((k) => [
          k.nome,
          k.email,
          k.compras,
          reaisCsv(k.gasto),
          dataBR(k.primeira),
          dataBR(k.ultima),
        ]),
      ),
    );
  });

  app.get("/pedidos.csv", async (c) => {
    const loja = c.get("loja");
    const r = await c.env.DB.prepare(
      `SELECT p.*, (SELECT group_concat(nome, ' + ') FROM pedido_itens i WHERE i.pedido_id = p.id) AS itens
         FROM pedidos p WHERE p.loja_id = ? ORDER BY p.criado_em DESC LIMIT 50000`,
    )
      .bind(loja.id)
      .all<Pedido & { itens: string | null }>();
    const SITUACAO: Record<string, string> = {
      pago: "Pago",
      pendente: "Aguardando pagamento",
      cancelado: "Cancelado",
      reembolsado: "Reembolsado",
    };
    const METODO: Record<string, string> = {
      pix: "Pix",
      cartao: "Cartão",
      boleto: "Boleto",
      gratis: "Grátis",
      manual: "Venda manual",
    };
    return arquivoCsv(
      c,
      "vendas",
      planilhaCsv(
        [
          "Nº",
          "Data",
          "Situação",
          "Cliente",
          "E-mail",
          "Produtos",
          "Subtotal (R$)",
          "Desconto (R$)",
          "Cupom",
          "Total (R$)",
          "Forma",
          "Pago em",
        ],
        r.results.map((p) => [
          p.numero,
          dataHoraBR(p.criado_em),
          SITUACAO[p.status] ?? p.status,
          p.cliente_nome,
          p.cliente_email,
          p.itens ?? "",
          reaisCsv(p.subtotal_centavos ?? p.total_centavos),
          reaisCsv(p.desconto_centavos ?? 0),
          p.cupom_codigo ?? "",
          reaisCsv(p.total_centavos),
          p.metodo ? (METODO[p.metodo] ?? p.metodo) : "",
          dataHoraBR(p.pago_em),
        ]),
      ),
    );
  });
}
