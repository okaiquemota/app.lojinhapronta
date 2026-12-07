import type { Child, PropsWithChildren } from 'hono/jsx'
import { raw } from 'hono/html'
import type { Env, Loja, Usuario } from '../tipos'
import { urlDaLoja, enderecoVisivel } from '../lib/dominio'
import { situacaoDaAssinatura } from '../lib/lojas'
import { diasAte, plural } from '../lib/formato'
import { ehAdmin } from '../lib/sessao'
import { urlEstatico } from '../estaticos'
import { CaixaAviso, Icone, type Aviso } from './ui'
import { EMPRESA } from './legal'
import { AVISOS_VENDA } from './maquete-site'

export function Documento(p: PropsWithChildren<{ titulo: string; descricao?: string; indexar?: boolean; classe?: string }>) {
  return (
    <>
      {raw('<!doctype html>')}
      <html lang="pt-BR">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <title>{p.titulo}</title>
          {p.descricao && <meta name="description" content={p.descricao} />}
          {!p.indexar && <meta name="robots" content="noindex" />}
          <meta name="theme-color" content="#fbf5ec" />
          <link rel="icon" type="image/svg+xml" href={urlEstatico('favicon.svg')} />
          <link rel="preload" href={urlEstatico('instrument-sans.woff2')} as="font" type="font/woff2" crossorigin="" />
          <link rel="stylesheet" href={urlEstatico('plataforma.css')} />
          <script src={urlEstatico('plataforma.js')} defer></script>
        </head>
        <body class={p.classe}>{p.children}</body>
      </html>
    </>
  )
}

export function Marca({ href = '/' }: { href?: string }) {
  return (
    <a class="marca" href={href}>
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect width="64" height="64" rx="15" fill="#0a2531" />
        <path d="M16 24 19.5 13.5h25L48 24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M19 24v25.5h26V24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round" />
        <path d="m25.5 36 5 5 9-9.5" fill="none" stroke="#f7f5f2" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <span>Lojinha Pronta</span>
    </a>
  )
}

type ItemMenu = { href: string; texto: string; icone: string; chave: string }

/**
 * O menu em grupos curtos, do que se usa todo dia ao que se mexe uma vez.
 * O último grupo (ajustes) fica recolhido, a não ser que a tela atual esteja nele.
 */
export const MENU: { titulo?: string; recolhido?: boolean; itens: ItemMenu[] }[] = [
  { itens: [{ href: '/painel', texto: 'Início', icone: 'inicio', chave: 'inicio' }] },
  {
    titulo: 'Vender',
    itens: [
      { href: '/painel/pedidos', texto: 'Vendas', icone: 'pedidos', chave: 'pedidos' },
      { href: '/painel/produtos', texto: 'Produtos', icone: 'produtos', chave: 'produtos' },
      { href: '/painel/categorias', texto: 'Categorias', icone: 'categorias', chave: 'categorias' },
      { href: '/painel/clientes', texto: 'Clientes', icone: 'clientes', chave: 'clientes' },
    ],
  },
  {
    titulo: 'Crescer',
    itens: [
      { href: '/painel/descontos', texto: 'Descontos', icone: 'descontos', chave: 'descontos' },
      { href: '/painel/avaliacoes', texto: 'Avaliações', icone: 'avaliacoes', chave: 'avaliacoes' },
      { href: '/painel/relatorios', texto: 'Relatórios', icone: 'relatorios', chave: 'relatorios' },
    ],
  },
  {
    titulo: 'Ajustes da loja',
    recolhido: true,
    itens: [
      { href: '/painel/aparencia', texto: 'Aparência', icone: 'aparencia', chave: 'aparencia' },
      { href: '/painel/banners', texto: 'Banners', icone: 'imagem', chave: 'banners' },
      { href: '/painel/paginas', texto: 'Páginas', icone: 'arquivo', chave: 'paginas' },
      { href: '/painel/configuracoes', texto: 'Dados da loja', icone: 'config', chave: 'configuracoes' },
      { href: '/painel/pagamentos', texto: 'Recebimento', icone: 'pagamentos', chave: 'pagamentos' },
      { href: '/painel/plano', texto: 'Plano', icone: 'plano', chave: 'plano' },
    ],
  },
]

/** Menu da administração da plataforma (só para quem está em ADMIN_EMAILS). */
export const MENU_ADMIN: { titulo?: string; recolhido?: boolean; itens: ItemMenu[] }[] = [
  {
    titulo: 'Plataforma',
    itens: [
      { href: '/admin', texto: 'Visão geral', icone: 'relatorios', chave: 'admin' },
      { href: '/admin/lojas', texto: 'Lojas', icone: 'loja', chave: 'admin-lojas' },
    ],
  },
  { titulo: 'Sua loja', itens: [{ href: '/painel', texto: 'Voltar ao painel da loja', icone: 'voltar', chave: 'voltar-loja' }] },
]

function MenuLateral({ ativo, menu = MENU }: { ativo: string; menu?: typeof MENU }) {
  const link = (m: ItemMenu) => (
    <a href={m.href} aria-current={m.chave === ativo ? 'page' : undefined}>
      <Icone nome={m.icone} />
      {m.texto}
    </a>
  )
  return (
    <nav class="lateral__menu" aria-label="Painel">
      {menu.map((g) =>
        g.recolhido ? (
          <details class="lateral__grupo lateral__grupo--recolhe" open={g.itens.some((m) => m.chave === ativo)}>
            <summary class="lateral__titulo">
              {g.titulo}
              <Icone nome="seguir" />
            </summary>
            <div class="lateral__itens">{g.itens.map(link)}</div>
          </details>
        ) : (
          <div class="lateral__grupo">
            {g.titulo && <p class="lateral__titulo">{g.titulo}</p>}
            <div class="lateral__itens">{g.itens.map(link)}</div>
          </div>
        ),
      )}
    </nav>
  )
}

/** Dúvidas que mais aparecem no suporte. Resposta curta; link quando ajuda. */
const PERGUNTAS: { pergunta: string; chaves: string; resposta: Child }[] = [
  {
    pergunta: 'Como a cliente recebe o arquivo?',
    chaves: 'arquivo receber recebe download baixar link pdf entrega email entregar',
    resposta: 'Assim que o pagamento é confirmado, o link para baixar aparece na tela do pedido e chega no e-mail dela. Você não precisa fazer nada.',
  },
  {
    pergunta: 'Quando o dinheiro cai na minha conta?',
    chaves: 'dinheiro cai conta saque receber prazo mercado pago pagamento repasse',
    resposta: (
      <>
        A venda cai direto no seu Mercado Pago. O prazo para o dinheiro ficar disponível é o do próprio Mercado Pago e aparece na sua conta de lá. Veja a
        conexão em <a href="/painel/pagamentos">Recebimento</a>.
      </>
    ),
  },
  {
    pergunta: 'A Lojinha Pronta cobra taxa por venda?',
    chaves: 'taxa cobra cobranca porcentagem venda tarifa custo',
    resposta: 'Não. Você paga só a mensalidade do plano e a tarifa do Mercado Pago, que fica com ele.',
  },
  {
    pergunta: 'Como divulgo a minha loja?',
    chaves: 'divulgar divulgo link instagram bio whatsapp vender mais compartilhar',
    resposta: (
      <>
        Copie o link da loja na tela <a href="/painel">Início</a> e ponha na bio do Instagram, no status e nos grupos de WhatsApp.
      </>
    ),
  },
  {
    pergunta: 'Posso usar um domínio meu?',
    chaves: 'dominio proprio endereco site com br url',
    resposta: (
      <>
        Pode, no plano Profissional. Em <a href="/painel/dominio">Usar domínio próprio</a> você vê o passo a passo.
      </>
    ),
  },
  {
    pergunta: 'Como troco o cartão ou cancelo o plano?',
    chaves: 'cartao cancelar cancelo plano assinatura trocar mensalidade',
    resposta: (
      <>
        Na tela <a href="/painel/plano">Plano</a>. Se cancelar, a loja fica no ar até o fim do mês já pago.
      </>
    ),
  },
]

/**
 * Botão redondo de ajuda no canto inferior direito do painel, em forma de chat:
 * o suporte dá oi, as dúvidas comuns aparecem como respostas rápidas e a
 * resposta chega em balão. O que a lojista digita e não tem resposta pronta
 * vai para o WhatsApp do suporte, já escrito. É um <details> com um <form>
 * que aponta para o WhatsApp, então sem JS ainda abre e ainda manda a
 * mensagem; o plataforma.js monta a conversa.
 */
function BotaoAjuda({ env, loja, usuario }: { env: Env; loja: Loja; usuario: Usuario }) {
  const contexto = `Loja ${loja.nome} (${enderecoVisivel(env, loja)})`
  const primeiroNome = usuario.nome.trim().split(/\s+/)[0]
  return (
    <details class="ajuda" data-ajuda data-contexto={contexto} data-zap={EMPRESA.whatsappLink}>
      <summary class="ajuda__botao" title="Ajuda e suporte">
        <Icone nome="ajuda" />
        <span class="ajuda__rotulo">Ajuda</span>
      </summary>
      <div class="ajuda__painel" role="dialog" aria-label="Conversa com o suporte">
        <div class="ajuda__topo">
          <span class="ajuda__avatar" aria-hidden="true">
            <Icone nome="loja" />
          </span>
          <div>
            <h2>Suporte Lojinha Pronta</h2>
            <p>
              <span class="ajuda__online" aria-hidden="true" />
              Resposta na hora ou pelo WhatsApp
            </p>
          </div>
        </div>
        <div class="ajuda__conversa" data-conversa aria-live="polite">
          <p class="balao balao--suporte">Oi{primeiroNome ? `, ${primeiroNome}` : ''}! Em que posso ajudar? Escolha uma dúvida ou escreva a sua.</p>
          <div class="ajuda__rapidas" data-rapidas>
            {PERGUNTAS.map((q, i) => (
              <button type="button" class="ajuda__rapida" data-pergunta={i} data-chaves={q.chaves}>
                {q.pergunta}
              </button>
            ))}
          </div>
          {PERGUNTAS.map((q, i) => (
            <template data-resposta={i}>{q.resposta}</template>
          ))}
        </div>
        <form class="ajuda__escrever" action={EMPRESA.whatsappLink} method="get" target="_blank" data-escrever>
          <label class="sr-only" for="ajuda-texto">
            Sua mensagem
          </label>
          <input id="ajuda-texto" name="text" type="text" autocomplete="off" placeholder="Escreva sua dúvida…" required />
          <button type="submit" class="ajuda__enviar" title="Enviar">
            <Icone nome="enviar" />
            <span class="sr-only">Enviar</span>
          </button>
        </form>
      </div>
    </details>
  )
}

/**
 * Estado do teste e da assinatura. O que é rotina (teste correndo, plano em dia)
 * vira um selo discreto no topo; o que pede ação (cartão recusado, loja fora do
 * ar) vira faixa de largura inteira, acima do conteúdo.
 */
function estadoDoPlano(loja: Loja): { selo?: { texto: Child; href: string; tom: 'neutro' | 'teste' }; faixa?: { tipo: 'alerta' | 'erro'; texto: Child; link: { href: string; texto: string } } } {
  const s = situacaoDaAssinatura(loja)
  if (s.tipo === 'assinante' && s.atrasada) {
    return {
      faixa: {
        tipo: 'erro',
        texto: (
          <>
            <strong>O pagamento da mensalidade falhou.</strong> Atualize o cartão para a loja não sair do ar.
          </>
        ),
        link: { href: '/painel/plano/cartao', texto: 'Atualizar cartão' },
      },
    }
  }
  if (s.tipo === 'assinante') {
    const nome = loja.plano_id ? loja.plano_id.charAt(0).toUpperCase() + loja.plano_id.slice(1) : 'Assinante'
    return { selo: { texto: <>Plano {nome}</>, href: '/painel/plano', tom: 'neutro' } }
  }
  if (s.tipo === 'teste') {
    const d = diasAte(s.ate)
    return {
      selo: {
        texto: <>Teste grátis: {d <= 1 ? 'termina hoje' : `${plural(d, 'dia', 'dias')}`}</>,
        href: '/painel/plano',
        tom: 'teste',
      },
    }
  }
  if (s.tipo === 'cancelada') {
    return {
      faixa: { tipo: 'alerta', texto: <>Assinatura cancelada. A loja sai do ar em {plural(diasAte(s.ate), 'dia', 'dias')}.</>, link: { href: '/painel/plano', texto: 'Reativar' } },
    }
  }
  if (loja.assinatura_status === 'past_due') {
    return {
      faixa: {
        tipo: 'erro',
        texto: (
          <>
            <strong>Sua loja está fora do ar.</strong> A mensalidade está atrasada há mais de 14 dias. Assim que o cartão passar, ela volta.
          </>
        ),
        link: { href: '/painel/plano/cartao', texto: 'Atualizar cartão' },
      },
    }
  }
  return {
    faixa: {
      tipo: 'erro',
      texto: (
        <>
          <strong>Sua loja está fora do ar.</strong> {loja.assinatura_id ? 'A assinatura terminou' : 'O teste grátis acabou'}: assine um plano para voltar a vender.
        </>
      ),
      link: { href: '/painel/plano', texto: 'Assinar agora' },
    },
  }
}

/** Onde a tela está, para o caminho no topo: a seção do menu e, dentro dela, a tela. */
function caminho(ativo: string, titulo: string, voltar?: { href: string; texto: string }, menu = MENU): { href?: string; texto: string }[] {
  const item = menu.flatMap((g) => g.itens).find((m) => m.chave === ativo)
  const secao = item ? { href: item.href, texto: item.texto } : ativo === 'conta' ? { href: '/painel/conta', texto: 'Minha conta' } : null
  if (voltar) return [{ href: voltar.href, texto: voltar.texto }, { texto: titulo }]
  if (!secao || secao.texto === titulo) return [{ texto: secao?.texto ?? titulo }]
  return [secao, { texto: titulo }]
}

export function Painel(
  p: PropsWithChildren<{
    env: Env
    usuario: Usuario
    loja: Loja
    ativo: string
    titulo: string
    subtitulo?: Child
    aviso?: Aviso | null
    acoes?: Child
    voltar?: { href: string; texto: string }
    busca?: string
    /** 'admin': a administração da plataforma, com menu e busca próprios. */
    area?: 'loja' | 'admin'
  }>,
) {
  const admin = p.area === 'admin'
  const url = urlDaLoja(p.env, p.loja)
  const plano = admin ? {} : estadoDoPlano(p.loja)
  const trilha = admin ? [{ href: '/admin', texto: 'Administração' }, ...caminho(p.ativo, p.titulo, p.voltar, MENU_ADMIN)] : caminho(p.ativo, p.titulo, p.voltar)
  const inicial = (p.loja.nome.trim()[0] || 'L').toUpperCase()
  return (
    <Documento titulo={`${p.titulo} · ${admin ? 'Administração' : p.loja.nome}`} classe={admin ? 'corpo-painel corpo-admin' : 'corpo-painel'}>
      <a class="pular" href="#conteudo">
        Pular para o conteúdo
      </a>
      {/* Sem JS, o menu do celular abre por esta caixa. Ela recebe o foco do
          teclado no celular e acende o botão de menu (ver plataforma.css). */}
      <input type="checkbox" id="menu-aberto" class="menu-chave" aria-label="Menu do painel" aria-controls="menu-lateral" />
      <aside class="lateral" id="menu-lateral">
        <div class="lateral__topo">
          {admin ? (
            <a class="lateral__loja" href="/admin" title="Administração da Lojinha Pronta">
              <span class="lateral__selo lateral__selo--admin" aria-hidden="true">
                <Icone nome="admin" />
              </span>
              <span class="lateral__loja-texto">
                <span class="lateral__loja-nome">Administração</span>
                <span class="lateral__loja-url">Lojinha Pronta</span>
              </span>
            </a>
          ) : (
            <a class="lateral__loja" href="/painel" title={p.loja.nome}>
              <span class="lateral__selo" aria-hidden="true">
                {inicial}
              </span>
              <span class="lateral__loja-texto">
                <span class="lateral__loja-nome">{p.loja.nome}</span>
                <span class="lateral__loja-url">{enderecoVisivel(p.env, p.loja)}</span>
              </span>
            </a>
          )}
          <label for="menu-aberto" class="botao-icone lateral__fechar" aria-hidden="true">
            <Icone nome="fechar" />
          </label>
        </div>
        <MenuLateral ativo={p.ativo} menu={admin ? MENU_ADMIN : MENU} />
        <div class="lateral__rodape">
          {!admin && ehAdmin(p.env, p.usuario.email) && (
            <a class="lateral__admin" href="/admin" aria-current={p.ativo === 'admin' ? 'page' : undefined}>
              <Icone nome="admin" /> Administração
            </a>
          )}
          <div class="lateral__conta">
            <a class="lateral__pessoa" href="/painel/conta" aria-current={p.ativo === 'conta' ? 'page' : undefined} title="Minha conta">
              <span class="lateral__avatar" aria-hidden="true">
                {(p.usuario.nome.trim()[0] || '?').toUpperCase()}
              </span>
              <span class="lateral__pessoa-texto">
                <b>{p.usuario.nome.trim()}</b>
                <small>{p.usuario.email}</small>
              </span>
            </a>
            <form method="post" action="/sair">
              <button type="submit" class="lateral__sair" title="Sair">
                <Icone nome="sair" />
                <span class="sr-only">Sair</span>
              </button>
            </form>
          </div>
          <Marca href="/painel" />
        </div>
      </aside>
      <label for="menu-aberto" class="veu" aria-hidden="true"></label>
      <div class="principal">
        <header class="topo">
          <label for="menu-aberto" class="botao-icone topo__menu" aria-hidden="true">
            <Icone nome="menu" />
          </label>
          <nav class="trilha" aria-label="Você está em">
            <ol>
              {trilha.map((t, i) => (
                <li>
                  {t.href && i < trilha.length - 1 ? <a href={t.href}>{t.texto}</a> : <span aria-current={i === trilha.length - 1 ? 'page' : undefined}>{t.texto}</span>}
                </li>
              ))}
            </ol>
          </nav>
          {admin ? (
            <form class="topo__busca" method="get" action="/admin/lojas" role="search">
              <Icone nome="busca" />
              <input type="search" name="q" value={p.busca ?? ''} placeholder="Buscar loja, endereço ou e-mail da dona" aria-label="Buscar loja" autocomplete="off" data-busca-global />
              <kbd class="topo__atalho" aria-hidden="true">
                Ctrl K
              </kbd>
            </form>
          ) : (
          <form class="topo__busca" method="get" action="/painel/buscar" role="search">
              <Icone nome="busca" />
              <input
                type="search"
                name="q"
                value={p.busca ?? ''}
                placeholder="Buscar vendas, produtos e clientes"
                aria-label="Buscar no painel"
                autocomplete="off"
                role="combobox"
                aria-expanded="false"
                aria-controls="sugestoes-busca"
                aria-autocomplete="list"
                data-busca-global
              />
              <div class="sugestoes" id="sugestoes-busca" role="listbox" aria-label="Sugestões" hidden></div>
              <kbd class="topo__atalho" aria-hidden="true">
                Ctrl K
              </kbd>
            </form>
          )}
          <div class="topo__direita">
            {'selo' in plano && plano.selo && (
              <a class={`selo-plano selo-plano--${plano.selo.tom}`} href={plano.selo.href}>
                {plano.selo.texto}
              </a>
            )}
            {admin ? (
              <a class="botao botao--secundario botao--pequeno topo__ver" href="/painel">
                <Icone nome="voltar" />
                <span>Painel da loja</span>
              </a>
            ) : (
              <>
                <a class="botao botao--secundario botao--pequeno topo__ver" href={url} target="_blank" rel="noopener">
                  <Icone nome="externo" />
                  <span>Ver loja</span>
                  <span class="sr-only">(abre em outra aba)</span>
                </a>
                <BotaoAjuda env={p.env} loja={p.loja} usuario={p.usuario} />
              </>
            )}
          </div>
        </header>
        {'faixa' in plano && plano.faixa && (
          <div class={`faixa-plano faixa-plano--${plano.faixa.tipo}`} role={plano.faixa.tipo === 'erro' ? 'alert' : undefined}>
            <span>{plano.faixa.texto}</span>
            <a href={plano.faixa.link.href}>{plano.faixa.link.texto}</a>
          </div>
        )}
        <main class="conteudo" id="conteudo" tabindex={-1}>
          <header class="cabecalho-pagina">
            <div class="cabecalho-pagina__titulo">
              {p.voltar && (
                <a class="voltar" href={p.voltar.href}>
                  <Icone nome="voltar" />
                  {p.voltar.texto}
                </a>
              )}
              <h1>{p.titulo}</h1>
              {p.subtitulo && <p class="cabecalho-pagina__sub">{p.subtitulo}</p>}
            </div>
            {p.acoes && <div class="cabecalho-pagina__acoes">{p.acoes}</div>}
          </header>
          <CaixaAviso aviso={p.aviso} />
          {p.children}
        </main>
      </div>
    </Documento>
  )
}

/** Tela simples centralizada: entrar, cadastro, redefinir senha. */
export function TelaCentral(p: PropsWithChildren<{ titulo: string; subtitulo?: Child; aviso?: Aviso | null; largo?: boolean; rodape?: Child; lado?: boolean }>) {
  const tela = (
    <main class={`central${p.largo ? ' central--largo' : ''}`}>
      <Marca />
      <div class="central__caixa">
        <h1>{p.titulo}</h1>
        {p.subtitulo && <p class="central__sub">{p.subtitulo}</p>}
        <CaixaAviso aviso={p.aviso} />
        {p.children}
      </div>
      {p.rodape && <p class="central__rodape">{p.rodape}</p>}
    </main>
  )
  return (
    <Documento titulo={`${p.titulo} · Lojinha Pronta`} classe={p.lado ? 'corpo-central corpo-central--lado' : 'corpo-central'}>
      {p.lado ? (
        <div class="acesso">
          {tela}
          {/* No computador, ao lado do formulário: como cada venda chega. */}
          <aside class="acesso__lado" aria-label="Como chega cada venda">
            <p class="acesso__frase">Cada venda chega assim, com o arquivo já entregue.</p>
            {raw(AVISOS_VENDA)}
          </aside>
        </div>
      ) : (
        tela
      )}
    </Documento>
  )
}

/** Página de erro da plataforma (404, 500), com saída para algum lugar. */
export function PaginaErro({ titulo, texto, codigo }: { titulo: string; texto: string; codigo?: string }) {
  return (
    <TelaCentral titulo={titulo}>
      <p class="central__texto">{texto}</p>
      {codigo && (
        <p class="central__texto">
          Se falar com o suporte, informe o código <code>{codigo}</code>.
        </p>
      )}
      <div class="pilha-botoes">
        <a class="botao botao--principal botao--largo" href="/painel">
          Ir para o painel
        </a>
        <a class="botao botao--fantasma botao--largo" href="/">
          Página inicial
        </a>
      </div>
    </TelaCentral>
  )
}
