import type { AppPainel } from "./comum";
import { tela } from "./comum";
import { Botao, Cartao, Etiqueta, Icone, Vazio } from "../ui";
import { urlDaLoja } from "../../lib/dominio";
import { contaConectada } from "../../lib/conta-mp";
import { contarProdutosAtivos, situacaoDaAssinatura } from "../../lib/lojas";
import { dataHoraBR, plural, reais } from "../../lib/formato";
import type { Pedido } from "../../tipos";

/** Deixa o endereço quebrar antes de cada ponto, nunca no meio de uma palavra. */
function quebraNosPontos(texto: string) {
  return texto.split(".").map((parte, i) =>
    i ? (
      <>
        <wbr />.{parte}
      </>
    ) : (
      parte
    ),
  );
}

export function EtiquetaStatus({ status }: { status: Pedido["status"] }) {
  const m = {
    pago: <Etiqueta cor="verde">Pago</Etiqueta>,
    pendente: <Etiqueta cor="amarelo">Aguardando pagamento</Etiqueta>,
    cancelado: <Etiqueta cor="cinza">Cancelado</Etiqueta>,
    reembolsado: <Etiqueta cor="vermelho">Reembolsado</Etiqueta>,
  };
  return m[status] ?? <Etiqueta>{status}</Etiqueta>;
}

const METODO_CURTO: Record<string, string> = {
  pix: "Pix",
  cartao: "Cartão",
  boleto: "Boleto",
  gratis: "Grátis",
  manual: "Manual",
};

/** Tabela de pedidos. No celular cada linha vira um bloco com total e situação à vista. */
export function TabelaPedidos({
  pedidos,
  compacta,
}: {
  pedidos: Pedido[];
  compacta?: boolean;
}) {
  return (
    <div class="tabela-rolagem">
      <table class="tabela tabela--pedidos">
        <thead>
          <tr>
            <th>Pedido</th>
            <th>Cliente</th>
            <th>Data</th>
            {!compacta && <th class="so-largo">Pagamento</th>}
            <th>Situação</th>
            <th class="num">Total</th>
          </tr>
        </thead>
        <tbody>
          {pedidos.map((p) => (
            <tr>
              <td class="col-numero">
                <a
                  href={`/painel/pedidos/${p.id}`}
                  tabindex={-1}
                  aria-hidden="true"
                >
                  #{p.numero}
                </a>
              </td>
              <td class="col-cliente">
                <a href={`/painel/pedidos/${p.id}`} class="tabela__principal">
                  {p.cliente_nome}
                  <span class="sr-only">, pedido nº {p.numero}</span>
                </a>
                {!compacta && <small>{p.cliente_email}</small>}
              </td>
              <td class="col-data fraco">
                <span class="so-celular">#{p.numero} · </span>
                {dataHoraBR(p.criado_em)}
              </td>
              {!compacta && (
                <td class="so-largo">
                  <span class={`metodo metodo--${p.metodo ?? "nenhum"}`}>
                    {METODO_CURTO[p.metodo ?? ""] ?? "-"}
                  </span>
                </td>
              )}
              <td class="col-situacao">
                <EtiquetaStatus status={p.status} />
              </td>
              <td class="col-total num">{reais(p.total_centavos)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const DIA = 86_400_000;
const FUSO = 3 * 3_600_000; // Brasília, UTC-3 (sem horário de verão desde 2019)

/** "2026-12-07" do dia em Brasília de um instante. */
function diaBR(ms: number): string {
  return new Date(ms - FUSO).toISOString().slice(0, 10);
}

/** Meia-noite de Brasília, em UTC, do dia que contém o instante. */
export function inicioDoDia(ms: number): number {
  return Date.parse(`${diaBR(ms)}T03:00:00.000Z`);
}

const DIAS_SEMANA = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
];
const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const MESES_CURTOS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
];

function dataPorExtenso(ms: number): string {
  const d = new Date(ms - FUSO);
  return `${DIAS_SEMANA[d.getUTCDay()]}, ${d.getUTCDate()} de ${MESES[d.getUTCMonth()]}`;
}
function diaCurto(dia: string): string {
  const [, m, d] = dia.split("-").map(Number);
  return `${d} ${MESES_CURTOS[m - 1]}`;
}

/** Valor do eixo do gráfico, curto: R$ 80, R$ 1,2 mil. */
export function reaisCurto(centavos: number): string {
  const r = centavos / 100;
  if (r >= 1000)
    return `R$ ${(r / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  return `R$ ${Math.round(r).toLocaleString("pt-BR")}`;
}

/** Teto "redondo" para o eixo, para as linhas de grade caírem em valores legíveis. */
function tetoDoEixo(maxCentavos: number): number {
  if (maxCentavos <= 0) return 4000;
  const passo = maxCentavos / 4;
  const ordem = 10 ** Math.floor(Math.log10(passo));
  const bonito =
    [1, 2, 2.5, 5, 10].map((f) => f * ordem).find((v) => v >= passo) ?? passo;
  return bonito * 4;
}

export function Variacao({
  atual,
  anterior,
}: {
  atual: number;
  anterior: number;
}) {
  if (anterior === 0 && atual === 0) return null;
  if (anterior === 0) return <span class="variacao variacao--sobe">novo</span>;
  const pct = Math.round(((atual - anterior) / anterior) * 100);
  const tipo = pct > 0 ? "sobe" : pct < 0 ? "desce" : "igual";
  return (
    <span
      class={`variacao variacao--${tipo}`}
      title="Comparado ao período anterior de mesmo tamanho"
    >
      {pct > 0 ? "+" : ""}
      {pct}%
    </span>
  );
}

/**
 * Curva suave por cima dos pontos, num quadro de 1000 x 100 (o SVG estica para
 * a largura). Cúbica monótona (Fritsch-Carlson): passa por todos os pontos e
 * nunca inventa pico nem vale que não existe, então zero continua zero.
 */
function curva(valores: number[], teto: number): string {
  const n = valores.length;
  if (!n) return "";
  const x = valores.map((_, i) => (n === 1 ? 500 : (i / (n - 1)) * 1000));
  const y = valores.map((v) => 100 - (Math.min(v, teto) / (teto || 1)) * 100);
  if (n === 1) return `M0,${y[0]} L1000,${y[0]}`;
  const d = x.slice(1).map((xi, i) => (y[i + 1] - y[i]) / (xi - x[i]));
  const m = y.map((_, i) =>
    i === 0
      ? d[0]
      : i === n - 1
        ? d[n - 2]
        : d[i - 1] * d[i] <= 0
          ? 0
          : (d[i - 1] + d[i]) / 2,
  );
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  const f = (v: number) => v.toFixed(1);
  let caminho = `M${f(x[0])},${f(y[0])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (x[i + 1] - x[i]) / 3;
    caminho += ` C${f(x[i] + h)},${f(y[i] + m[i] * h)} ${f(x[i + 1] - h)},${f(y[i + 1] - m[i + 1] * h)} ${f(x[i + 1])},${f(y[i + 1])}`;
  }
  return caminho;
}

/** Média móvel: tira o serrilhado dia a dia do minigráfico e deixa a tendência. */
function suavizar(valores: number[], janela: number): number[] {
  if (janela <= 1) return valores;
  return valores.map((_, i) => {
    const fatia = valores.slice(Math.max(0, i - janela + 1), i + 1);
    return fatia.reduce((a, v) => a + v, 0) / fatia.length;
  });
}

/** Vendas por dia: o período atual em linha cheia com área, o anterior tracejado por trás. */
function GraficoLinha({
  atual,
  anterior,
  teto,
}: {
  atual: number[];
  anterior: number[];
  teto: number;
}) {
  const linha = curva(atual, teto);
  return (
    <svg
      class="grafico__svg"
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="grafico-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="currentColor" stop-opacity=".16" />
          <stop offset="1" stop-color="currentColor" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path
        class="grafico__antes"
        d={curva(anterior, teto)}
        vector-effect="non-scaling-stroke"
      />
      <path
        class="grafico__preenche"
        d={`${linha} L1000,100 L0,100 Z`}
        fill="url(#grafico-area)"
      />
      <path
        class="grafico__linha"
        d={linha}
        vector-effect="non-scaling-stroke"
      />
    </svg>
  );
}

/** Minigráfico de tendência, sem eixo: só a forma da curva no período. */
function Mini({ valores }: { valores: number[] }) {
  const lisos = suavizar(valores, Math.max(1, Math.round(valores.length / 6)));
  const teto = Math.max(...lisos, 0) || 1;
  return (
    <svg
      class="mini"
      viewBox="0 0 1000 100"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d={curva(lisos, teto * 1.1)} vector-effect="non-scaling-stroke" />
    </svg>
  );
}

function Metrica(p: {
  rotulo: string;
  valor: string;
  atual: number;
  anterior: number;
  antes: string;
  serie: number[];
}) {
  return (
    <div class="metrica">
      <dt>{p.rotulo}</dt>
      <dd>
        <strong>{p.valor}</strong>
        <Variacao atual={p.atual} anterior={p.anterior} />
      </dd>
      <dd class="metrica__antes">{p.antes}</dd>
      <dd class="metrica__mini">
        <Mini valores={p.serie} />
      </dd>
    </div>
  );
}

const PERIODOS = [7, 30, 90] as const;

export function rotasInicio(app: AppPainel) {
  app.get("/", async (c) => {
    const loja = c.get("loja");
    const env = c.env;
    const periodo =
      PERIODOS.find((p) => String(p) === c.req.query("periodo")) ?? 30;

    const agoraMs = Date.now();
    const hoje0 = inicioDoDia(agoraMs);
    const desde = new Date(hoje0 - (periodo - 1) * DIA).toISOString();
    const antes = new Date(hoje0 - (2 * periodo - 1) * DIA).toISOString();

    const [
      pagosDia,
      criadosDia,
      clientesPer,
      pendentes,
      ultimos,
      ativos,
      totalProdutos,
      mp,
      testou,
      top,
    ] = await Promise.all([
      // Os dois períodos de uma vez: o atual e o anterior, de mesmo tamanho, para comparar.
      env.DB.prepare(
        `SELECT date(pago_em, '-3 hours') AS dia, COUNT(*) AS n, COALESCE(SUM(total_centavos),0) AS soma
           FROM pedidos WHERE loja_id = ? AND status = 'pago' AND pago_em >= ? GROUP BY dia`,
      )
        .bind(loja.id, antes)
        .all<{ dia: string; n: number; soma: number }>(),
      env.DB.prepare(
        `SELECT date(criado_em, '-3 hours') AS dia, COUNT(*) AS n FROM pedidos WHERE loja_id = ? AND criado_em >= ? GROUP BY dia`,
      )
        .bind(loja.id, antes)
        .all<{ dia: string; n: number }>(),
      env.DB.prepare(
        `SELECT COUNT(DISTINCT CASE WHEN pago_em >= ? THEN cliente_email END) AS atual,
                COUNT(DISTINCT CASE WHEN pago_em < ? THEN cliente_email END) AS anterior
           FROM pedidos WHERE loja_id = ? AND status = 'pago' AND pago_em >= ?`,
      )
        .bind(desde, desde, loja.id, antes)
        .first<{ atual: number; anterior: number }>(),
      env.DB.prepare(
        `SELECT COUNT(*) AS n FROM pedidos WHERE loja_id = ? AND status = 'pendente' AND criado_em > ?`,
      )
        .bind(loja.id, new Date(agoraMs - 3 * DIA).toISOString())
        .first<{ n: number }>(),
      env.DB.prepare(
        "SELECT * FROM pedidos WHERE loja_id = ? ORDER BY criado_em DESC LIMIT 8",
      )
        .bind(loja.id)
        .all<Pedido>(),
      contarProdutosAtivos(env, loja.id),
      env.DB.prepare(
        "SELECT COUNT(*) AS n FROM produtos WHERE loja_id = ? AND arquivado = 0",
      )
        .bind(loja.id)
        .first<{ n: number }>(),
      contaConectada(env, loja.id),
      // Compra de teste: qualquer pedido pago pela loja (reembolsado conta), sem venda manual nem material grátis.
      env.DB.prepare(
        `SELECT 1 AS ok FROM pedidos WHERE loja_id = ? AND status IN ('pago','reembolsado') AND COALESCE(metodo,'') NOT IN ('manual','gratis') LIMIT 1`,
      )
        .bind(loja.id)
        .first<{ ok: number }>(),
      env.DB.prepare(
        `SELECT i.nome AS nome, COUNT(*) AS n FROM pedido_itens i JOIN pedidos p ON p.id = i.pedido_id
          WHERE p.loja_id = ? AND p.status = 'pago' AND p.pago_em >= ? GROUP BY COALESCE(i.produto_id, i.nome) ORDER BY n DESC LIMIT 5`,
      )
        .bind(loja.id, desde)
        .all<{ nome: string; n: number }>(),
    ]);

    // Um ponto por dia, com zero onde não houve venda. `deslocar` = períodos para trás.
    const pagosMapa = new Map(pagosDia.results.map((d) => [d.dia, d]));
    const criadosMapa = new Map(criadosDia.results.map((d) => [d.dia, d.n]));
    const serie = (deslocar: number) =>
      Array.from({ length: periodo }, (_, i) => {
        const dia = diaBR(
          hoje0 - (periodo - 1 - i + deslocar * periodo) * DIA + DIA / 2,
        );
        const d = pagosMapa.get(dia);
        return {
          dia,
          n: d?.n ?? 0,
          soma: d?.soma ?? 0,
          criados: criadosMapa.get(dia) ?? 0,
        };
      });
    const dias = serie(0);
    const diasAntes = serie(1);
    const somar = (xs: { soma: number; n: number; criados: number }[]) => ({
      soma: xs.reduce((a, d) => a + d.soma, 0),
      n: xs.reduce((a, d) => a + d.n, 0),
      criados: xs.reduce((a, d) => a + d.criados, 0),
    });
    const atual = somar(dias);
    const antesT = somar(diasAntes);
    const total = atual.soma;
    const pagos = atual.n;
    const medio = (t: { soma: number; n: number }) =>
      t.n ? Math.round(t.soma / t.n) : 0;
    const taxa = (t: { n: number; criados: number }) =>
      t.criados ? Math.round((t.n / t.criados) * 100) : 0;
    const teto = tetoDoEixo(
      Math.max(...dias.map((d) => d.soma), ...diasAntes.map((d) => d.soma)),
    );
    const hojeDia = diaBR(agoraMs);

    const url = urlDaLoja(env, loja);
    const assinatura = situacaoDaAssinatura(loja);
    // Na ordem em que a lojista faz: sem dados e Mercado Pago não há venda; a
    // compra de teste prova o caminho inteiro antes de divulgar.
    const passos = [
      {
        feito: !!(loja.documento && loja.email_contato && loja.whatsapp),
        texto: "Preencha os dados da loja",
        href: "/painel/configuracoes",
        detalhe:
          "CPF ou CNPJ, e-mail e WhatsApp: entram nas páginas de privacidade, termos e contato.",
      },
      {
        feito: !!mp,
        texto: "Conecte o Mercado Pago",
        href: "/painel/pagamentos",
        detalhe: "É por onde o dinheiro chega na sua conta, sem taxa nossa.",
      },
      {
        feito: ativos > 0,
        texto: "Cadastre o primeiro produto com o arquivo",
        href: "/painel/produtos/novo",
        detalhe: "Foto, preço e o PDF que a cliente recebe.",
      },
      {
        feito: !!(
          loja.logo_key ||
          loja.cor_marca !== "#124559" ||
          loja.cor_destaque !== "#cf3f2b"
        ),
        texto: "Ponha sua logo e suas cores",
        href: "/painel/aparencia",
        detalhe: "A loja fica com a sua cara.",
      },
      {
        feito: !!testou,
        texto: "Faça uma compra de teste",
        href: url,
        detalhe:
          "Compre um produto seu (pode ser de R$ 1,00) e veja o que a cliente vê: Pix, e-mail e download. Depois, se quiser, devolva o valor pelo Mercado Pago.",
      },
      {
        feito: assinatura.tipo === "assinante",
        texto: "Escolha seu plano",
        href: "/painel/plano",
        detalhe: "Para a loja continuar no ar depois do teste.",
      },
    ];
    const feitos = passos.filter((p) => p.feito).length;
    const maisVendido = top.results[0]?.n ?? 0;

    // O que pede a atenção da lojista agora. Só aparece o que tem.
    const pendencias = [
      (pendentes?.n ?? 0) > 0 && {
        n: pendentes!.n,
        texto: plural(
          pendentes!.n,
          "pedido aguardando pagamento",
          "pedidos aguardando pagamento",
        ),
        href: "/painel/pedidos?ver=pendentes",
        urgente: true,
      },
      !mp && {
        n: "!",
        texto: "Mercado Pago não conectado",
        href: "/painel/pagamentos",
        urgente: true,
      },
      totalProdutos &&
        totalProdutos.n > ativos && {
          n: totalProdutos.n - ativos,
          texto: plural(
            totalProdutos.n - ativos,
            "produto escondido da loja",
            "produtos escondidos da loja",
          ),
          href: "/painel/produtos",
          urgente: false,
        },
    ].filter(Boolean) as {
      n: number | string;
      texto: string;
      href: string;
      urgente: boolean;
    }[];

    const nome = c.get("usuario").nome.split(" ")[0];
    return tela(
      c,
      {
        ativo: "inicio",
        titulo: "Início",
        subtitulo: `Olá, ${nome}. Hoje é ${dataPorExtenso(agoraMs)}.`,
        acoes: (
          <div class="grupo-botoes">
            <Botao
              href="/painel/pedidos/novo"
              tipo="secundario"
              icone="mais"
              pequeno
            >
              Venda manual
            </Botao>
            <Botao href="/painel/produtos/novo" icone="mais" pequeno>
              Novo produto
            </Botao>
          </div>
        ),
      },
      <div class="grade-inicio">
        <div>
          <section class="cartao caixa" aria-labelledby="caixa-titulo">
            <div class="caixa__topo">
              <div class="caixa__total">
                <p id="caixa-titulo">Vendas pagas</p>
                <div class="caixa__valor">
                  <strong>{reais(total)}</strong>
                  <Variacao atual={total} anterior={antesT.soma} />
                </div>
                <p class="caixa__antes">
                  {reais(antesT.soma)} nos {periodo} dias anteriores
                </p>
              </div>
              <div class="caixa__controles">
                <ul class="legenda" aria-hidden="true">
                  <li class="legenda--atual">Últimos {periodo} dias</li>
                  <li class="legenda--antes">Período anterior</li>
                </ul>
                <nav class="caixa__periodos" aria-label="Período">
                  {PERIODOS.map((p) => (
                    <a
                      href={p === 30 ? "/painel" : `/painel?periodo=${p}`}
                      aria-current={p === periodo ? "true" : undefined}
                    >
                      {p} dias
                    </a>
                  ))}
                </nav>
              </div>
            </div>
            <div
              class="grafico"
              role="img"
              aria-label={`Vendas por dia nos últimos ${periodo} dias: ${reais(total)}, contra ${reais(antesT.soma)} no período anterior.`}
            >
              <div class="grafico__eixo" aria-hidden="true">
                <span>{reaisCurto(teto)}</span>
                <span>{reaisCurto(teto / 2)}</span>
                <span>R$ 0</span>
              </div>
              <div class="grafico__area">
                <GraficoLinha
                  atual={dias.map((d) => d.soma)}
                  anterior={diasAntes.map((d) => d.soma)}
                  teto={teto}
                />
                <div class="grafico__dias">
                  {dias.map((d, i) => (
                    <div
                      class={`grafico__dia${d.dia === hojeDia ? " grafico__dia--hoje" : ""}`}
                      style={`--y:${((d.soma / teto) * 100).toFixed(2)}%`}
                      tabindex={periodo <= 30 ? 0 : undefined}
                    >
                      <span class="grafico__dica">
                        <b>{d.dia === hojeDia ? "Hoje" : diaCurto(d.dia)}</b>
                        <span>
                          {reais(d.soma)} · {plural(d.n, "pedido", "pedidos")}
                        </span>
                        <span class="grafico__dica-antes">
                          {diaCurto(diasAntes[i].dia)}:{" "}
                          {reais(diasAntes[i].soma)}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
              <div class="grafico__datas" aria-hidden="true">
                <span>{diaCurto(dias[0].dia)}</span>
                <span>{diaCurto(dias[Math.floor(dias.length / 2)].dia)}</span>
                <span>Hoje</span>
              </div>
            </div>
            <dl class="metricas">
              <Metrica
                rotulo="Pedidos pagos"
                valor={String(pagos)}
                atual={pagos}
                anterior={antesT.n}
                antes={`${antesT.n} antes`}
                serie={dias.map((d) => d.n)}
              />
              <Metrica
                rotulo="Valor médio"
                valor={reais(medio(atual))}
                atual={medio(atual)}
                anterior={medio(antesT)}
                antes={`${reais(medio(antesT))} antes`}
                serie={dias.map((d) => (d.n ? d.soma / d.n : 0))}
              />
              <Metrica
                rotulo="Viraram pagamento"
                valor={`${taxa(atual)}%`}
                atual={taxa(atual)}
                anterior={taxa(antesT)}
                antes={`${taxa(antesT)}% antes`}
                serie={dias.map((d) => (d.criados ? d.n / d.criados : 0))}
              />
              <Metrica
                rotulo="Clientes"
                valor={String(clientesPer?.atual ?? 0)}
                atual={clientesPer?.atual ?? 0}
                anterior={clientesPer?.anterior ?? 0}
                antes={`${clientesPer?.anterior ?? 0} antes`}
                serie={dias.map((d) => d.n)}
              />
            </dl>
          </section>

          <Cartao
            titulo="Últimas vendas"
            class="cartao--tabela"
            acao={
              ultimos.results.length ? (
                <a href="/painel/pedidos">Ver todas</a>
              ) : undefined
            }
          >
            {ultimos.results.length ? (
              <TabelaPedidos pedidos={ultimos.results} />
            ) : (
              <Vazio titulo="Nenhuma venda ainda" icone="pedidos">
                <p>
                  Quando alguém comprar, o pedido aparece aqui e você recebe um
                  e-mail.
                </p>
              </Vazio>
            )}
          </Cartao>
        </div>

        <div>
          <Cartao titulo="Sua loja">
            <div class="endereco-loja">
              <a href={url} target="_blank" rel="noopener">
                {url.replace(/^https?:\/\//, "")}
                <span class="sr-only"> (abre em outra aba)</span>
              </a>
              <button
                type="button"
                class="botao botao--fantasma botao--pequeno"
                data-copiar={url}
              >
                <Icone nome="copiar" /> Copiar
              </button>
            </div>
            <a
              class="botao botao--secundario botao--pequeno"
              href={`https://wa.me/?text=${encodeURIComponent(`Minha loja de materiais está no ar! Dá uma olhada: ${url}`)}`}
              target="_blank"
              rel="noopener"
            >
              <Icone nome="conversa" /> Mandar o link no WhatsApp
            </a>
          </Cartao>

          {pendencias.length > 0 && (
            <Cartao titulo="Pede atenção">
              <ul class="pendencias">
                {pendencias.map((p) => (
                  <li>
                    <a href={p.href}>
                      <b class={p.urgente ? "urgente" : undefined}>{p.n}</b>
                      <span>{p.texto}</span>
                      <Icone nome="seguir" />
                    </a>
                  </li>
                ))}
              </ul>
            </Cartao>
          )}

          {feitos < passos.length && (
            <Cartao
              titulo="Primeiros passos"
              acao={
                <span class="campo__ajuda">{`${feitos} de ${passos.length}`}</span>
              }
            >
              <div
                class="progresso"
                role="progressbar"
                aria-label="Primeiros passos"
                aria-valuemin={0}
                aria-valuemax={passos.length}
                aria-valuenow={feitos}
              >
                <span
                  style={`width:${Math.round((feitos / passos.length) * 100)}%`}
                ></span>
              </div>
              <ol class="passos-lista">
                {passos.map((p) => (
                  <li class={p.feito ? "feito" : undefined}>
                    <span class="passos-lista__marca">
                      {p.feito ? <Icone nome="check" /> : null}
                    </span>
                    <div>
                      {p.feito ? (
                        <strong>
                          {p.texto}
                          <span class="sr-only"> (feito)</span>
                        </strong>
                      ) : (
                        <a href={p.href}>
                          {/* A última palavra vai grudada na setinha: ela nunca desce sozinha. */}
                          {p.texto.slice(0, p.texto.lastIndexOf(" ") + 1)}
                          <span class="sem-quebra">
                            {p.texto.slice(p.texto.lastIndexOf(" ") + 1)}
                            <Icone nome="seguir" />
                          </span>
                        </a>
                      )}
                      {!p.feito && <small>{p.detalhe}</small>}
                    </div>
                  </li>
                ))}
              </ol>
            </Cartao>
          )}

          <Cartao
            titulo="Mais vendidos"
            descricao={`Últimos ${periodo} dias`}
            acao={<a href="/painel/relatorios">Relatórios</a>}
          >
            {top.results.length ? (
              <ol class="ranking">
                {top.results.map((t) => (
                  <li>
                    <span>{t.nome}</span>
                    <span>{t.n}</span>
                    <span class="ranking__trilho" aria-hidden="true">
                      <i
                        style={`width:${Math.round((t.n / maisVendido) * 100)}%`}
                      />
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p class="texto-suave">Nenhuma venda paga no período.</p>
            )}
          </Cartao>
        </div>
      </div>,
    );
  });
}
