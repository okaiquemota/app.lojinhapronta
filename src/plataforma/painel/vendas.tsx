import type { AppPainel, Ctx } from "./comum";
import { tela } from "./comum";
import {
  Abas,
  Botao,
  Campo,
  Cartao,
  Icone,
  Marcador,
  Nota,
  Paginacao,
  Vazio,
  avisar,
  Etiqueta,
  paginaDaQuery,
} from "../ui";
import { EtiquetaStatus, TabelaPedidos } from "./inicio";
import type { Pedido, Produto } from "../../tipos";
import {
  campo,
  centavosDeTexto,
  dataHoraBR,
  emailValido,
  reais,
  termoDeBusca,
} from "../../lib/formato";
import {
  ErroVenda,
  criarVendaManual,
  descontosDoPedido,
  enviarEmailsDoPedido,
  itensDoPedido,
  sincronizarPedido,
} from "../../lib/pedidos";
import { urlDaLoja } from "../../lib/dominio";
import { registrar } from "../../lib/registro";

const METODO: Record<string, string> = {
  pix: "Pix",
  cartao: "Cartão",
  boleto: "Boleto",
  gratis: "Grátis",
  manual: "Venda manual",
};

/** Filtro de data da lista de vendas. Os dias contam a partir da meia-noite de Brasília. */
const meiaNoiteBR = (diasAtras: number) => {
  const hoje = new Date(Date.now() - 3 * 3_600_000).toISOString().slice(0, 10);
  return new Date(
    Date.parse(`${hoje}T03:00:00.000Z`) - diasAtras * 86_400_000,
  ).toISOString();
};
const PERIODOS_VENDA = [
  { valor: "hoje", texto: "Hoje", desde: () => meiaNoiteBR(0) },
  { valor: "7", texto: "Últimos 7 dias", desde: () => meiaNoiteBR(6) },
  { valor: "30", texto: "Últimos 30 dias", desde: () => meiaNoiteBR(29) },
  { valor: "90", texto: "Últimos 90 dias", desde: () => meiaNoiteBR(89) },
];

/** O status cru do Mercado Pago, em português. */
const STATUS_MP: Record<string, string> = {
  pending: "Pendente",
  in_process: "Em análise",
  authorized: "Autorizado, aguardando captura",
  approved: "Aprovado",
  rejected: "Recusado",
  cancelled: "Cancelado",
  refunded: "Reembolsado",
  charged_back: "Estornado no cartão",
  in_mediation: "Em disputa",
};

async function pedidoDa(c: Ctx, id: string): Promise<Pedido | null> {
  return c.env.DB.prepare("SELECT * FROM pedidos WHERE id = ? AND loja_id = ?")
    .bind(id, c.get("loja").id)
    .first<Pedido>();
}

function FormVendaManual({
  produtos,
  v,
  erro,
}: {
  produtos: Produto[];
  v: {
    nome?: string;
    email?: string;
    total?: string;
    ids?: string[];
    email_ok?: boolean;
  };
  erro?: string;
}) {
  return (
    <form
      method="post"
      action="/painel/pedidos/novo"
      class="form"
      data-enviando="Registrando…"
    >
      <Cartao titulo="Quem comprou">
        {erro && <Nota tipo="erro">{erro}</Nota>}
        <div class="linha-campos">
          <Campo
            rotulo="Nome"
            nome="nome"
            valor={v.nome}
            obrigatorio
            max={80}
            autocomplete="off"
          />
          <Campo
            rotulo="E-mail"
            nome="email"
            valor={v.email}
            tipo="email"
            obrigatorio
            max={200}
            autocomplete="off"
            ajuda="É para onde vai o link dos arquivos."
          />
        </div>
      </Cartao>
      <Cartao
        titulo="O que ela comprou"
        descricao="Só aparecem produtos com arquivo. Produto escondido também pode ser entregue."
      >
        {produtos.length ? (
          <div class="lista-marcadores">
            {produtos.map((p) => (
              <Marcador
                nome="produto"
                valor={p.id}
                marcado={v.ids?.includes(p.id)}
                rotulo={p.nome}
                ajuda={`${p.preco_centavos ? reais(p.preco_centavos) : "Grátis"}${p.ativo ? "" : " · escondido da loja"}`}
              />
            ))}
          </div>
        ) : (
          <Vazio titulo="Nenhum produto com arquivo" icone="produtos">
            <Botao href="/painel/produtos/novo" tipo="secundario">
              Cadastrar produto
            </Botao>
          </Vazio>
        )}
      </Cartao>
      <Cartao titulo="Pagamento">
        <Campo
          rotulo="Valor recebido (opcional)"
          nome="total"
          valor={v.total}
          prefixo="R$"
          moeda
          placeholder="0,00"
          ajuda="Vazio = a soma dos preços. Escreva o que ela pagou de fato (por exemplo, com desconto) para os relatórios baterem."
        />
        <Marcador
          nome="email_ok"
          marcado={v.email_ok ?? true}
          rotulo="Mandar o e-mail com os arquivos agora"
          ajuda="Desmarcado, você copia o link no pedido e manda pelo WhatsApp."
        />
        <p class="campo__ajuda">
          O pedido entra como pago, sem passar pelo Mercado Pago, e aparece em
          Vendas e nos relatórios como “Venda manual”.
        </p>
      </Cartao>
      <div>
        <Botao>Registrar venda e liberar arquivos</Botao>
      </div>
    </form>
  );
}

async function produtosParaVenda(c: Ctx): Promise<Produto[]> {
  const r = await c.env.DB.prepare(
    "SELECT * FROM produtos WHERE loja_id = ? AND arquivado = 0 AND arquivo_key IS NOT NULL ORDER BY nome LIMIT 500",
  )
    .bind(c.get("loja").id)
    .all<Produto>();
  return r.results;
}

/** Linha do tempo do pedido, das datas que o banco já guarda, da mais antiga à mais nova. */
function historicoDoPedido(
  p: Pedido,
): { texto: string; quando: string; marca?: boolean }[] {
  const forma = p.metodo ? (METODO[p.metodo] ?? p.metodo) : "";
  const eventos: { texto: string; quando: string | null; marca?: boolean }[] = [
    {
      texto:
        p.metodo === "manual"
          ? "Venda manual registrada"
          : "Pedido feito na loja",
      quando: p.criado_em,
    },
    { texto: "Lembrete de pagamento enviado", quando: p.lembrete_enviado_em },
    {
      texto: "Segundo lembrete de pagamento enviado",
      quando: p.lembrete2_enviado_em,
    },
    {
      texto:
        forma && p.metodo !== "manual"
          ? `Pagamento aprovado (${forma})`
          : "Pagamento confirmado",
      quando: p.pago_em,
      marca: true,
    },
    { texto: "E-mail com os arquivos enviado", quando: p.email_enviado_em },
    { texto: "Pedido de avaliação enviado", quando: p.avaliacao_pedida_em },
  ];
  return eventos
    .filter(
      (e): e is { texto: string; quando: string; marca?: boolean } =>
        !!e.quando,
    )
    .sort((a, b) => a.quando.localeCompare(b.quando));
}

export function rotasVendas(app: AppPainel) {
  app.get("/pedidos/novo", async (c) =>
    tela(
      c,
      {
        ativo: "pedidos",
        titulo: "Venda manual",
        voltar: { href: "/painel/pedidos", texto: "Vendas" },
      },
      <FormVendaManual produtos={await produtosParaVenda(c)} v={{}} />,
    ),
  );

  app.post("/pedidos/novo", async (c) => {
    const f = await c.req.parseBody({ all: true });
    const um = (k: string) =>
      Array.isArray(f[k]) ? (f[k] as unknown[])[0] : f[k];
    const ids = (Array.isArray(f.produto) ? f.produto : [f.produto]).filter(
      (x): x is string => typeof x === "string",
    );
    const v = {
      nome: campo(um("nome"), 80),
      email: campo(um("email"), 200).toLowerCase(),
      total: campo(um("total"), 20),
      ids,
      email_ok: !!um("email_ok"),
    };
    const refazer = async (erro: string) =>
      tela(
        c,
        {
          ativo: "pedidos",
          titulo: "Venda manual",
          voltar: { href: "/painel/pedidos", texto: "Vendas" },
          status: 422,
        },
        <FormVendaManual
          produtos={await produtosParaVenda(c)}
          v={v}
          erro={erro}
        />,
      );
    if (v.nome.length < 2) return refazer("Escreva o nome de quem comprou.");
    if (!emailValido(v.email)) return refazer("Esse e-mail parece errado.");
    try {
      const p = await criarVendaManual(
        c.env,
        c.get("loja"),
        ids,
        { nome: v.nome, email: v.email },
        {
          totalCentavos: v.total ? centavosDeTexto(v.total) : null,
          enviarEmail: v.email_ok,
        },
      );
      avisar(
        c,
        v.email_ok
          ? `Venda registrada. O link dos arquivos foi para ${p.cliente_email}.`
          : "Venda registrada. Copie o link dos arquivos e mande para a cliente.",
      );
      return c.redirect(`/painel/pedidos/${p.id}`);
    } catch (e) {
      if (e instanceof ErroVenda) return refazer(e.message);
      throw e;
    }
  });

  app.get("/pedidos", async (c) => {
    const loja = c.get("loja");
    const FILTROS: Record<string, string[]> = {
      pagos: ["pago"],
      pendentes: ["pendente"],
      cancelados: ["cancelado", "reembolsado"],
    };
    const ver = c.req.query("ver") ?? "";
    const filtro = FILTROS[ver] ?? null;
    const busca = (c.req.query("q") ?? "").trim().slice(0, 80);
    const pagina = paginaDaQuery(c.req.query("pagina"));
    const POR_PAGINA = 50;

    // A busca vale para a lista e para as contagens das abas; a aba, só para a lista.
    const condBusca: string[] = [];
    const argsBusca: unknown[] = [];
    if (busca) {
      const n = Number(busca.replace("#", ""));
      if (Number.isInteger(n) && n > 0) {
        condBusca.push("numero = ?");
        argsBusca.push(n);
      } else {
        condBusca.push("(cliente_email LIKE ? OR cliente_nome LIKE ?)");
        argsBusca.push(termoDeBusca(busca), termoDeBusca(busca));
      }
    }
    // Filtros de pagamento e período: valem para a lista e para as contagens.
    const metodo = Object.hasOwn(METODO, c.req.query("metodo") ?? "")
      ? c.req.query("metodo")!
      : "";
    if (metodo) {
      condBusca.push("metodo = ?");
      argsBusca.push(metodo);
    }
    const periodo = PERIODOS_VENDA.find(
      (p) => p.valor === c.req.query("periodo"),
    );
    if (periodo) {
      condBusca.push("criado_em >= ?");
      argsBusca.push(periodo.desde());
    }
    const onde = ["loja_id = ?", ...condBusca];
    const args: unknown[] = [loja.id, ...argsBusca];
    const ondeLista = filtro
      ? [...onde, `status IN (${filtro.map(() => "?").join(",")})`]
      : onde;
    const argsLista = filtro ? [...args, ...filtro] : args;

    const [lista, porStatus] = await c.env.DB.batch<any>([
      c.env.DB.prepare(
        `SELECT * FROM pedidos WHERE ${ondeLista.join(" AND ")} ORDER BY criado_em DESC LIMIT ? OFFSET ?`,
      ).bind(...argsLista, POR_PAGINA, (pagina - 1) * POR_PAGINA),
      c.env.DB.prepare(
        `SELECT status, COUNT(*) AS n FROM pedidos WHERE ${onde.join(" AND ")} GROUP BY status`,
      ).bind(...args),
    ]);
    const pedidos = lista.results as Pedido[];
    const cont = Object.fromEntries(
      (porStatus.results as { status: string; n: number }[]).map((r) => [
        r.status,
        r.n,
      ]),
    ) as Record<string, number>;
    const soma = (st: string[]) => st.reduce((a, k) => a + (cont[k] ?? 0), 0);
    const todas = Object.values(cont).reduce((a, n) => a + n, 0);
    const totalDaAba = filtro ? soma(filtro) : todas;

    const qs = (o: Record<string, string>) => {
      const u = new URLSearchParams(Object.entries(o).filter(([, v]) => v));
      const t = u.toString();
      return `/painel/pedidos${t ? `?${t}` : ""}`;
    };
    const filtros = { q: busca, metodo, periodo: periodo?.valor ?? "" };
    const aba = (valor: string, texto: string, contagem: number) => ({
      href: qs({ ver: valor, ...filtros }),
      texto,
      ativo: ver === valor || (!filtro && !valor),
      contagem,
    });
    return tela(
      c,
      {
        ativo: "pedidos",
        titulo: "Vendas",
        acoes: (
          <div class="grupo-botoes">
            {todas > 0 && (
              <Botao
                href="/painel/pedidos.csv"
                tipo="secundario"
                icone="baixar"
                pequeno
              >
                Baixar planilha
              </Botao>
            )}
            <Botao href="/painel/pedidos/novo" icone="mais" pequeno>
              Venda manual
            </Botao>
          </div>
        ),
      },
      <Cartao class="cartao--tabela">
        <div class="barra-filtros">
          <Abas
            rotulo="Filtrar vendas"
            itens={[
              aba("", "Todas", todas),
              aba("pagos", "Pagas", soma(FILTROS.pagos)),
              aba("pendentes", "Aguardando pagamento", soma(FILTROS.pendentes)),
              aba(
                "cancelados",
                "Canceladas e devolvidas",
                soma(FILTROS.cancelados),
              ),
            ]}
          />
        </div>
        <form method="get" class="filtros-lista" role="search">
          {filtro && <input type="hidden" name="ver" value={ver} />}
          <div class="busca-painel">
            <Icone nome="busca" />
            <input
              type="search"
              name="q"
              value={busca}
              placeholder="Nº, nome ou e-mail"
              aria-label="Buscar venda"
            />
          </div>
          <label class={`filtro${metodo ? " filtro--ativo" : ""}`}>
            <span>Pagamento</span>
            <select name="metodo" data-enviar-ao-mudar>
              <option value="">Todos</option>
              {Object.entries(METODO).map(([v, t]) => (
                <option value={v} selected={v === metodo}>
                  {t}
                </option>
              ))}
            </select>
          </label>
          <label class={`filtro${periodo ? " filtro--ativo" : ""}`}>
            <span>Data</span>
            <select name="periodo" data-enviar-ao-mudar>
              <option value="">Qualquer data</option>
              {PERIODOS_VENDA.map((p) => (
                <option value={p.valor} selected={p.valor === periodo?.valor}>
                  {p.texto}
                </option>
              ))}
            </select>
          </label>
          {(busca || metodo || periodo) && (
            <a
              class="filtros-lista__limpar"
              href={qs({ ver: filtro ? ver : "" })}
            >
              Limpar filtros
            </a>
          )}
          <noscript>
            <button class="botao botao--secundario botao--pequeno">
              Filtrar
            </button>
          </noscript>
        </form>
        {pedidos.length ? (
          <>
            <TabelaPedidos pedidos={pedidos} />
            <Paginacao
              base={qs({ ver: filtro ? ver : "", ...filtros })}
              pagina={pagina}
              porPagina={POR_PAGINA}
              total={totalDaAba}
            />
          </>
        ) : busca || filtro || metodo || periodo || pagina > 1 ? (
          <Vazio titulo="Nenhuma venda encontrada" icone="busca">
            <p>
              Confira o número, o nome ou o e-mail, ou veja todas as vendas.
            </p>
            <Botao href="/painel/pedidos" tipo="secundario">
              Ver todas
            </Botao>
          </Vazio>
        ) : (
          <Vazio titulo="Nenhuma venda ainda" icone="pedidos">
            <p>
              Divulgue o link da loja no Instagram e no WhatsApp. Cada compra
              aparece aqui na hora.
            </p>
          </Vazio>
        )}
      </Cartao>,
    );
  });

  app.get("/pedidos/:id", async (c) => {
    const p = await pedidoDa(c, c.req.param("id"));
    if (!p) return c.notFound();
    const itens = await itensDoPedido(c.env, p.id);
    const link = `${urlDaLoja(c.env, c.get("loja"))}/pedido/${p.token}`;
    return tela(
      c,
      {
        ativo: "pedidos",
        titulo: `Pedido nº ${p.numero}`,
        voltar: { href: "/painel/pedidos", texto: "Vendas" },
      },
      <div class="grade-pedido">
        <div>
          <Cartao titulo="Itens">
            <ul class="itens-pedido">
              {itens.map((i) => (
                <li>
                  <span>
                    <strong>
                      {i.nome}{" "}
                      {i.oferta ? (
                        <Etiqueta cor="azul">Oferta do carrinho</Etiqueta>
                      ) : null}
                    </strong>
                    <small>
                      {i.arquivo_nome ?? "sem arquivo"} · baixado {i.downloads}
                      {i.limite_downloads
                        ? ` de ${i.limite_downloads}`
                        : ""}{" "}
                      {i.downloads === 1 ? "vez" : "vezes"}
                    </small>
                  </span>
                  <span>{reais(i.preco_centavos)}</span>
                </li>
              ))}
              {descontosDoPedido(p).map((l) => (
                <li class="texto-suave">
                  <span>{l.rotulo}</span>
                  <span>−{reais(l.centavos)}</span>
                </li>
              ))}
              <li class="itens-pedido__total">
                <strong>Total</strong>
                <strong>{reais(p.total_centavos)}</strong>
              </li>
              {p.taxa_centavos > 0 && (
                <li class="texto-suave">
                  <span>Taxa da plataforma</span>
                  <span>−{reais(p.taxa_centavos)}</span>
                </li>
              )}
            </ul>
          </Cartao>

          <Cartao titulo="Histórico">
            <ol class="historico">
              {historicoDoPedido(p).map((e) => (
                <li class={e.marca ? "historico__marco" : undefined}>
                  <strong>{e.texto}</strong>
                  <time datetime={e.quando}>{dataHoraBR(e.quando)}</time>
                </li>
              ))}
            </ol>
          </Cartao>
        </div>

        <div>
          <Cartao titulo="Situação" acao={<EtiquetaStatus status={p.status} />}>
            <dl class="dados">
              <dt>Feito em</dt>
              <dd>{dataHoraBR(p.criado_em)}</dd>
              {p.pago_em && (
                <>
                  <dt>Pago em</dt>
                  <dd>{dataHoraBR(p.pago_em)}</dd>
                </>
              )}
              {p.metodo && (
                <>
                  <dt>Forma</dt>
                  <dd>{METODO[p.metodo] ?? p.metodo}</dd>
                </>
              )}
              {p.mp_pagamento_id && (
                <>
                  <dt>Nº no Mercado Pago</dt>
                  <dd>{p.mp_pagamento_id}</dd>
                </>
              )}
              {p.status === "pendente" && p.mp_status && (
                <>
                  <dt>No Mercado Pago</dt>
                  <dd>{STATUS_MP[p.mp_status] ?? p.mp_status}</dd>
                </>
              )}
            </dl>
            {p.status === "pendente" && p.total_centavos > 0 && (
              <form
                method="post"
                action={`/painel/pedidos/${p.id}/verificar`}
                data-enviando="Consultando…"
              >
                <Botao tipo="secundario" pequeno icone="atualizar">
                  Consultar o Mercado Pago agora
                </Botao>
              </form>
            )}
          </Cartao>

          <Cartao titulo="Cliente">
            <dl class="dados">
              <dt>Nome</dt>
              <dd>{p.cliente_nome}</dd>
              <dt>E-mail</dt>
              <dd>
                <a href={`mailto:${p.cliente_email}`}>{p.cliente_email}</a>
              </dd>
              <dt>E-mail com os arquivos</dt>
              <dd>
                {p.email_enviado_em
                  ? `enviado em ${dataHoraBR(p.email_enviado_em)}`
                  : p.status === "pago"
                    ? "não enviado"
                    : "-"}
              </dd>
            </dl>
            {p.status === "pago" && (
              <>
                <hr />
                <div class="grupo-botoes">
                  <button
                    type="button"
                    class="botao botao--secundario botao--pequeno"
                    data-copiar={link}
                  >
                    <Icone nome="copiar" /> Copiar link dos arquivos
                  </button>
                  <form
                    method="post"
                    action={`/painel/pedidos/${p.id}/reenviar`}
                    data-enviando="Enviando…"
                  >
                    <Botao tipo="secundario" pequeno icone="email">
                      Reenviar e-mail
                    </Botao>
                  </form>
                </div>
                <p class="campo__ajuda">
                  O link leva direto aos downloads. Mande pelo WhatsApp se o
                  e-mail não chegou.
                </p>
              </>
            )}
          </Cartao>
        </div>
      </div>,
    );
  });

  app.post("/pedidos/:id/verificar", async (c) => {
    const p = await pedidoDa(c, c.req.param("id"));
    if (!p) return c.notFound();
    try {
      const novo = await sincronizarPedido(c.env, p);
      avisar(
        c,
        novo.status === "pago"
          ? "Pagamento confirmado! O arquivo foi liberado."
          : "O Mercado Pago ainda não confirmou este pagamento.",
        novo.status === "pago" ? "ok" : "erro",
      );
    } catch (e) {
      registrar("erro", "verificar", { erro: e });
      avisar(
        c,
        "Não consegui falar com o Mercado Pago agora. Tente de novo em instantes.",
        "erro",
      );
    }
    return c.redirect(`/painel/pedidos/${p.id}`);
  });

  app.post("/pedidos/:id/reenviar", async (c) => {
    const p = await pedidoDa(c, c.req.param("id"));
    if (!p) return c.notFound();
    const ok = await enviarEmailsDoPedido(c.env, p.id, true);
    avisar(
      c,
      ok
        ? `E-mail reenviado para ${p.cliente_email}.`
        : "O e-mail não saiu. Copie o link dos arquivos e mande pelo WhatsApp.",
      ok ? "ok" : "erro",
    );
    return c.redirect(`/painel/pedidos/${p.id}`);
  });
}
