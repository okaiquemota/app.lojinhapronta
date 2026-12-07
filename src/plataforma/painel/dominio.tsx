import type { AppPainel, Ctx } from './comum'
import { tela } from './comum'
import { Botao, Campo, Cartao, Etiqueta, Marcador, Nota, avisar, type Aviso } from '../ui'
import { agora, campo, dataHoraBR } from '../../lib/formato'
import { ehRaizDoDominio, nomeDoRegistro, normalizarDominio } from '../../lib/dominio'
import { cloudflarePronta } from '../../lib/cloudflare'
import { ErroDominio, cadastrarDominio, conferirDominio, removerDominio } from '../../lib/dominio-proprio'
import { podeTerDominio } from '../../lib/lojas'
import type { Loja } from '../../tipos'
import { registrar } from '../../lib/registro'

function raizDe(dominio: string): string {
  if (ehRaizDoDominio(dominio)) return dominio
  return dominio.slice(nomeDoRegistro(dominio).length + 1)
}

function Remover({ dominio }: { dominio: string }) {
  return (
    <form method="post" action="/painel/dominio/remover">
      <Botao
        tipo="perigo"
        pequeno
        confirmar={`Desligar ${dominio}? A loja volta a abrir só no endereço da Lojinha Pronta.`}
        confirmarCom="Desligar domínio"
      >
        Desligar domínio
      </Botao>
    </form>
  )
}

function Instrucoes({ env, loja, motivo, conferidoAs }: { env: Ctx['env']; loja: Loja; motivo: string | null; conferidoAs: string | null }) {
  const d = loja.dominio!
  const naRaiz = ehRaizDoDominio(d)
  return (
    <Cartao titulo={d} acao={<Etiqueta cor="amarelo">Esperando o apontamento</Etiqueta>}>
      {naRaiz ? (
        <p>
          Falta um passo, feito onde fica o DNS do domínio. Sem o www, o registro só funciona num DNS que aceita CNAME na raiz, como a{' '}
          <strong>Cloudflare</strong> (grátis). No Registro.br não funciona: lá, use o endereço com www.
        </p>
      ) : (
        <p>Falta um passo, feito no site onde você comprou o domínio (Registro.br, GoDaddy, Hostinger…).</p>
      )}
      <ol class="pilha-botoes">
        {naRaiz ? (
          <li>
            Na Cloudflare, abra o domínio e depois <strong>DNS → Records</strong>. Se já houver um registro <code>A</code>, <code>AAAA</code> ou{' '}
            <code>CNAME</code> com o nome <code>@</code> (ou o próprio domínio), apague antes.
          </li>
        ) : (
          <li>Entre na sua conta lá e abra a parte de <strong>DNS</strong> (no Registro.br: clique no domínio e depois em “Configurar zona DNS”).</li>
        )}
        <li>
          Crie um registro novo com estes dados:
          <dl class="dados">
            <dt>Tipo</dt>
            <dd>
              <code>CNAME</code>
            </dd>
            <dt>Nome</dt>
            <dd>
              <code>{nomeDoRegistro(d)}</code>
            </dd>
            <dt>Valor / destino</dt>
            <dd>
              <code>{env.DOMINIO_ALVO}</code>
            </dd>
          </dl>
        </li>
        <li>Salve e volte aqui. Costuma levar de alguns minutos a algumas horas. A gente confere sozinho uma vez por dia também.</li>
      </ol>
      {motivo && (
        <Nota tipo="alerta">
          Ainda não encontramos o registro. Se você acabou de criar, espere um pouco e clique em “Conferir agora”. Se já passou um dia, confira se o
          nome e o destino estão escritos exatamente como acima.
        </Nota>
      )}
      <p>Enquanto isso, a loja continua funcionando normalmente no endereço de sempre.</p>
      {conferidoAs && <p class="campo__ajuda">Última conferência: hoje às {conferidoAs}.</p>}
      <div class="form--linha">
        <form method="post" action="/painel/dominio/conferir" data-enviando="Conferindo…">
          <Botao tipo="secundario" pequeno>
            Conferir agora
          </Botao>
        </form>
        <Remover dominio={d} />
      </div>
    </Cartao>
  )
}

export function rotasDominio(app: AppPainel) {
  app.get('/dominio', async (c) => {
    let l = c.get('loja')
    const env = c.env
    const titulo = { ativo: 'configuracoes', titulo: 'Domínio próprio', voltar: { href: '/painel/configuracoes', texto: 'Dados da loja' } }

    if (!cloudflarePronta(env)) {
      return tela(
        c,
        titulo,
        <div class="pilha pilha--texto">
          <Cartao titulo="Em breve">
            <p>O domínio próprio está quase pronto. Por enquanto a loja abre em {`${l.slug}.${env.DOMINIO_RAIZ}`}.</p>
          </Cartao>
        </div>,
      )
    }

    // Pendente: confere na hora, para quem acabou de apontar não esperar o cron.
    // Quem clicou em "Conferir agora" (?conferido=1) sempre recebe uma resposta,
    // mesmo quando nada mudou, com o horário da conferência.
    const pediuConferir = c.req.query('conferido') === '1'
    let motivo: string | null = null
    let conferidoAs: string | null = null
    let aviso: Aviso | null | undefined = undefined
    if (l.dominio && l.dominio_status !== 'ativo') {
      try {
        const r = await conferirDominio(env, l)
        motivo = r.motivo
        conferidoAs = dataHoraBR(agora()).slice(-5)
        if (r.ativo) {
          l = { ...l, dominio_status: 'ativo' }
          c.set('loja', l)
        }
        if (pediuConferir) {
          aviso = r.ativo
            ? { tipo: 'ok', texto: `Conferido às ${conferidoAs}: tudo certo! A loja já abre em ${l.dominio}.` }
            : { tipo: 'erro', texto: `Conferido às ${conferidoAs}: o registro ainda não apareceu. Se você acabou de criar, espere um pouco e confira de novo. Se já passou um dia, veja se o nome e o destino estão exatamente como abaixo.` }
        }
      } catch (e) {
        registrar('erro', 'dominio', { contexto: 'conferir', detalhe: l.id, erro: e })
        if (pediuConferir) aviso = { tipo: 'erro', texto: 'Não conseguimos conferir agora. Tente de novo em instantes.' }
      }
    } else if (pediuConferir && l.dominio_status === 'ativo') {
      aviso = { tipo: 'ok', texto: `Tudo certo! A loja já abre em ${l.dominio}.` }
    }

    const pode = await podeTerDominio(env, l)
    let conteudo
    if (l.dominio && l.dominio_status === 'ativo') {
      const raiz = raizDe(l.dominio)
      conteudo = (
        <Cartao titulo={l.dominio} acao={<Etiqueta cor="verde">No ar</Etiqueta>}>
          <p>
            Sua loja abre em{' '}
            <a href={`https://${l.dominio}`} target="_blank" rel="noopener">
              https://{l.dominio}
            </a>
            , com cadeado de site seguro. Quem entrar pelo endereço antigo ({`${l.slug}.${env.DOMINIO_RAIZ}`}) é levado para ele.
          </p>
          {l.dominio === raiz && (
            <p class="campo__ajuda">
              Quem digitar <strong>www.{raiz}</strong> chega na loja se você criar, na Cloudflare, a regra pronta “Redirect from WWW to root” (em{' '}
              <strong>Rules → Templates</strong>) e um registro <code>CNAME</code> com o nome <code>www</code> apontando para <code>{raiz}</code>, com a nuvem
              laranja.
            </p>
          )}
          {l.dominio !== raiz && (
            <p class="campo__ajuda">
              Quem digitar só <strong>{raiz}</strong>, sem o “{nomeDoRegistro(l.dominio)}.”, chega na loja se o site do seu domínio tiver a opção de
              redirecionar {raiz} para https://{l.dominio}. Procure por “redirecionamento” no painel de lá.
            </p>
          )}
          <Remover dominio={l.dominio} />
        </Cartao>
      )
    } else if (l.dominio) {
      conteudo = <Instrucoes env={env} loja={l} motivo={aviso ? null : motivo} conferidoAs={conferidoAs} />
    } else if (!pode) {
      conteudo = (
        <Cartao titulo="Disponível para assinantes do plano Profissional">
          <p>Com o domínio próprio, sua loja abre em um endereço só seu, como www.sualoja.com.br. Ele fica liberado assim que a assinatura do plano Profissional estiver ativa (não vale no teste grátis).</p>
          <div>
            <Botao href="/painel/plano">Ver planos</Botao>
          </div>
        </Cartao>
      )
    } else {
      conteudo = (
        <Cartao titulo="Usar um domínio seu" descricao={`Hoje a loja abre em ${l.slug}.${env.DOMINIO_RAIZ}. Com um domínio seu, ela abre em um endereço como www.sualoja.com.br.`}>
          <form method="post" action="/painel/dominio" class="form" data-enviando="Conectando…">
            <Campo
              rotulo="Seu domínio"
              nome="dominio"
              obrigatorio
              max={253}
              placeholder="www.sualoja.com.br"
              ajuda={
                <>
                  Ainda não tem um? Dá para comprar no <a href="https://registro.br" target="_blank" rel="noopener">Registro.br</a> por cerca de R$ 40 por ano.
                </>
              }
            />
            <Marcador
              nome="sem_www"
              rotulo="Usar sem o www (sualoja.com.br)"
              ajuda="Só funciona se o DNS do domínio estiver na Cloudflare ou num provedor com registro ALIAS/ANAME. No Registro.br, deixe desmarcado."
            />
            <div>
              <Botao>Conectar domínio</Botao>
            </div>
          </form>
        </Cartao>
      )
    }

    return tela(c, { ...titulo, aviso }, <div class="pilha pilha--texto">{conteudo}</div>)
  })

  app.post('/dominio', async (c) => {
    const l = c.get('loja')
    if (!cloudflarePronta(c.env)) return c.redirect('/painel/dominio')
    if (!(await podeTerDominio(c.env, l))) {
      avisar(c, 'O domínio próprio é para assinantes do plano Profissional (não vale no teste grátis).', 'erro')
      return c.redirect('/painel/dominio')
    }
    const corpo = await c.req.parseBody()
    const n = normalizarDominio(campo(corpo.dominio, 300), c.env, { semWww: corpo.sem_www === '1' })
    if ('erro' in n) {
      avisar(c, n.erro, 'erro')
      return c.redirect('/painel/dominio')
    }
    try {
      const { ativo } = await cadastrarDominio(c.env, l, n.dominio)
      avisar(c, ativo ? `Pronto! A loja já abre em ${n.dominio}.` : `Domínio ${n.dominio} cadastrado. Agora falta apontar o DNS, como explicado abaixo.`)
    } catch (e) {
      if (e instanceof ErroDominio) avisar(c, e.message, 'erro')
      else {
        registrar('erro', 'dominio', { contexto: 'cadastrar', detalhe: [l.id, n.dominio], erro: e })
        avisar(c, 'Não conseguimos cadastrar esse domínio agora. Confira se ele está escrito certo e tente de novo em instantes.', 'erro')
      }
    }
    return c.redirect('/painel/dominio')
  })

  // O botão é um formulário só para mostrar "Conferindo…" enquanto a página
  // seguinte (que faz a conferência de verdade) carrega.
  app.post('/dominio/conferir', (c) => c.redirect('/painel/dominio?conferido=1'))

  app.post('/dominio/remover', async (c) => {
    const l = c.get('loja')
    if (!l.dominio) return c.redirect('/painel/dominio')
    try {
      await removerDominio(c.env, l)
      avisar(c, 'Domínio desligado. A loja voltou a abrir no endereço da Lojinha Pronta.')
    } catch (e) {
      registrar('erro', 'dominio', { contexto: 'remover', detalhe: l.id, erro: e })
      avisar(c, 'Não conseguimos desligar o domínio agora. Tente de novo em instantes.', 'erro')
    }
    return c.redirect('/painel/dominio')
  })
}
