/**
 * Regras que não podem mudar sem querer: dinheiro, endereço de loja, situação
 * da assinatura, senha e cifra. Rodar com `npm test`.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { centavosDeTexto, centavosParaCampo, emailValido, normalizarWhatsapp, reais, slugificar, tamanhoArquivo, whatsappVisivel } from '../src/lib/formato'
import { enderecoVisivel, nomeDoRegistro, normalizarDominio, resolverHost, slugDoNome, slugValido, urlDaLoja } from '../src/lib/dominio'
import { consultarHostname, criarHostname, hostnameAtivo, usarCloudflareDeTeste } from '../src/lib/cloudflare'
import { podeTerDominio, situacao, situacaoDaAssinatura } from '../src/lib/lojas'
import { abrirAssinado, assinar, cifrar, conferirSenha, decifrar, hashSenha } from '../src/lib/seguranca'
import { resumir } from '../src/lib/texto'
import { escaparHtml, moldeEmail } from '../src/lib/email'
import type { Env, Loja } from '../src/tipos'

const env = {
  DOMINIO_RAIZ: 'lojinhapronta.com.br',
  APP_URL: 'https://app.lojinhapronta.com.br',
  SUBDOMINIOS_ATIVOS: 'sim',
  SEGREDO_APP: 'um-segredo-de-teste-com-mais-de-32-caracteres',
} as Env

const DIA = 86_400_000
const daqui = (dias: number) => new Date(Date.now() + dias * DIA).toISOString()

function loja(parcial: Partial<Loja> = {}): Loja {
  return {
    teste_ate: daqui(-1),
    assinatura_status: null,
    assinatura_valida_ate: null,
    assinatura_cancelada: 0,
    assinatura_atrasada_desde: null,
    isenta: 0,
    aberta: 1,
    ...parcial,
  } as Loja
}

describe('dinheiro', () => {
  it('escreve reais com milhar e centavos', () => {
    assert.equal(reais(0), 'R$\u00a00,00')
    assert.equal(reais(1990), 'R$\u00a019,90')
    assert.equal(reais(123456), 'R$\u00a01.234,56')
    assert.equal(reais(-150), '-R$\u00a01,50')
  })
  it('lê o preço do jeito que a lojista digita', () => {
    assert.equal(centavosDeTexto('19,90'), 1990)
    assert.equal(centavosDeTexto('19.90'), 1990)
    assert.equal(centavosDeTexto('1.234,56'), 123456)
    assert.equal(centavosDeTexto('1.234'), 123400)
    assert.equal(centavosDeTexto('R$ 19'), 1900)
    assert.equal(centavosDeTexto('0'), 0)
    assert.equal(centavosDeTexto(''), null)
    assert.equal(centavosDeTexto('abc'), null)
  })
  it('devolve o preço ao campo no mesmo formato', () => {
    assert.equal(centavosParaCampo(1990), '19,90')
    assert.equal(centavosParaCampo(5), '0,05')
    assert.equal(centavosParaCampo(123456), '1.234,56')
    assert.equal(centavosDeTexto(centavosParaCampo(123456)), 123456)
    assert.equal(centavosParaCampo(null), '')
  })
})

describe('textos de formulário', () => {
  it('slug sem acento nem símbolo', () => {
    assert.equal(slugificar('Ateliê da Ana!'), 'atelie-da-ana')
    assert.equal(slugificar('  --Moldes & Cia--  '), 'moldes-cia')
  })
  it('WhatsApp com DDI e de volta', () => {
    assert.equal(normalizarWhatsapp('(16) 99999-9999'), '5516999999999')
    assert.equal(whatsappVisivel('5516999999999'), '(16) 99999-9999')
  })
  it('e-mail e tamanho de arquivo', () => {
    assert.ok(emailValido('ana@exemplo.com'))
    assert.ok(!emailValido('ana@exemplo'))
    assert.ok(!emailValido('ana exemplo.com'))
    assert.equal(tamanhoArquivo(2048), '2 KB')
    assert.equal(tamanhoArquivo(5 * 1024 * 1024), '5,0 MB')
  })
  it('resumo para o Google corta em palavra inteira', () => {
    const r = resumir('## Título\n- item um\n' + 'palavra '.repeat(40), 60)
    assert.ok(r.length <= 60)
    assert.ok(r.endsWith('…'))
    assert.ok(!r.includes('#'))
  })
})

describe('endereço da loja', () => {
  it('recusa endereço curto, inválido ou reservado', () => {
    assert.match(slugValido('ab') ?? '', /3 letras/)
    assert.match(slugValido('Ana') ?? '', /letras sem acento/)
    assert.match(slugValido('loja--ana') ?? '', /dois hífens/)
    assert.match(slugValido('admin') ?? '', /reservado/)
    assert.equal(slugValido('loja-da-ana'), null)
  })
  it('decide plataforma ou loja pelo host', () => {
    assert.equal(resolverHost('app.lojinhapronta.com.br', env), null)
    assert.equal(resolverHost('lojinhapronta.com.br', env), null)
    assert.equal(resolverHost('localhost', env), null)
    assert.deepEqual(resolverHost('kiwi.lojinhapronta.com.br', env), { slug: 'kiwi', base: '' })
    assert.equal(resolverHost('a.b.lojinhapronta.com.br', env), null)
    assert.deepEqual(resolverHost('lojadaana.com.br', env), { dominio: 'lojadaana.com.br', base: '' })
  })
  it('monta o link público', () => {
    assert.equal(urlDaLoja(env, { slug: 'kiwi', dominio: null }), 'https://kiwi.lojinhapronta.com.br')
    assert.equal(urlDaLoja(env, { slug: 'kiwi', dominio: 'www.kiwi.com.br', dominio_status: 'ativo' }), 'https://www.kiwi.com.br')
    // Pendente: os links continuam no subdomínio até a Cloudflare confirmar.
    assert.equal(urlDaLoja(env, { slug: 'kiwi', dominio: 'www.kiwi.com.br', dominio_status: 'pendente' }), 'https://kiwi.lojinhapronta.com.br')
    assert.equal(enderecoVisivel(env, { slug: 'kiwi', dominio: 'www.kiwi.com.br', dominio_status: 'pendente' }), 'kiwi.lojinhapronta.com.br')
    assert.equal(urlDaLoja({ ...env, SUBDOMINIOS_ATIVOS: 'nao' }, { slug: 'kiwi', dominio: null }), 'https://app.lojinhapronta.com.br/loja/kiwi')
  })
})

describe('situação da assinatura (o que mantém a loja no ar)', () => {
  it('teste grátis valendo', () => {
    assert.equal(situacaoDaAssinatura(loja({ teste_ate: daqui(3) })).tipo, 'teste')
  })
  it('teste acabou e ninguém assinou: fora do ar', () => {
    const s = situacaoDaAssinatura(loja())
    assert.equal(s.tipo, 'vencida')
    assert.equal(s.noAr, false)
  })
  it('assinatura ativa', () => {
    assert.deepEqual(situacaoDaAssinatura(loja({ assinatura_status: 'active' })), { noAr: true, tipo: 'assinante', atrasada: false })
  })
  it('cartão recusado: segue no ar por até 14 dias', () => {
    const dez = situacaoDaAssinatura(loja({ assinatura_status: 'past_due', assinatura_atrasada_desde: daqui(-10) }))
    assert.deepEqual(dez, { noAr: true, tipo: 'assinante', atrasada: true })
    const vinte = situacaoDaAssinatura(loja({ assinatura_status: 'past_due', assinatura_atrasada_desde: daqui(-20) }))
    assert.equal(vinte.tipo, 'vencida')
  })
  it('cancelou: fica no ar até o fim do período pago', () => {
    const s = situacaoDaAssinatura(loja({ assinatura_status: 'active', assinatura_cancelada: 1, assinatura_valida_ate: daqui(9) }))
    assert.equal(s.tipo, 'cancelada')
    const encerrada = situacaoDaAssinatura(loja({ assinatura_status: 'canceled', assinatura_valida_ate: daqui(2) }))
    assert.equal(encerrada.tipo, 'cancelada')
  })
  it('loja fechada pela lojista não abre, mesmo pagando', () => {
    assert.equal(situacao(loja({ assinatura_status: 'active', aberta: 0 })).tipo, 'fechada')
  })
})

describe('senha, cifra e assinatura', () => {
  it('senha confere só com a senha certa', async () => {
    const h = await hashSenha('cavalo bateria grampo')
    assert.ok(h.startsWith('pbkdf2$'))
    assert.ok(await conferirSenha('cavalo bateria grampo', h))
    assert.ok(!(await conferirSenha('cavalo bateria', h)))
    assert.ok(!(await conferirSenha('qualquer', 'formato-estranho')))
  })
  it('token do Mercado Pago volta igual e muda a cada cifra', async () => {
    const a = await cifrar(env, 'APP_USR-123')
    const b = await cifrar(env, 'APP_USR-123')
    assert.notEqual(a, b)
    assert.equal(await decifrar(env, a), 'APP_USR-123')
  })
  it('state do OAuth adulterado é recusado', async () => {
    const s = await assinar(env, 'loja-1|123')
    assert.equal(await abrirAssinado(env, s), 'loja-1|123')
    const [corpo, sig] = s.split('.')
    const outro = Buffer.from('loja-2|123').toString('base64url')
    assert.equal(await abrirAssinado(env, `${outro}.${sig}`), null)
    assert.equal(await abrirAssinado(env, `${corpo}.x${sig}`), null)
    // Pedaço que nem base64 é: recusa, sem estourar erro.
    assert.equal(await abrirAssinado(env, `${corpo}.%%%`), null)
    assert.equal(await abrirAssinado(env, 'a.b'), null)
  })
})

describe('e-mail', () => {
  it('escapa o que vem de fora e recusa cor inválida', () => {
    assert.equal(escaparHtml('<b>"Ana" & cia</b>'), '&lt;b&gt;&quot;Ana&quot; &amp; cia&lt;/b&gt;')
    const html = moldeEmail({ cor: 'red;background:url(x)', titulo: '<script>', paragrafos: [], rodape: '' })
    assert.ok(html.includes('&lt;script&gt;'))
    assert.ok(!html.includes('url(x)'))
  })
})

describe('endereço automático no cadastro', () => {
  it('sai do nome da loja', () => {
    assert.equal(slugDoNome('Ateliê da Ana'), 'atelie-da-ana')
    assert.equal(slugDoNome('Ateliê da Ana', 2), 'atelie-da-ana-2')
  })
  it('é sempre um endereço válido', () => {
    for (const nome of ['Bo', 'app', 'Loja', '!!!', '', 'x'.repeat(80), 'a-'.repeat(30)]) {
      for (const n of [1, 2, 37, 4321]) {
        const s = slugDoNome(nome, n)
        assert.equal(slugValido(s), null, `${JSON.stringify(nome)} #${n} → ${s}`)
      }
    }
    assert.equal(slugDoNome('Bo'), 'loja-bo')
    assert.equal(slugDoNome('app'), 'loja-app')
    assert.equal(slugDoNome('!!!'), 'minha-loja')
  })
})

describe('domínio próprio', () => {
  const ok = (e: string) => {
    const r = normalizarDominio(e, env)
    assert.ok('dominio' in r, `${e}: ${'erro' in r ? r.erro : ''}`)
    return r.dominio
  }
  const erro = (e: string) => assert.ok('erro' in normalizarDominio(e, env), e)

  it('limpa o que a lojista digita e põe www na raiz', () => {
    assert.equal(ok('lojadaana.com.br'), 'www.lojadaana.com.br')
    assert.equal(ok('  https://WWW.LojaDaAna.com.br/produtos?x=1 '), 'www.lojadaana.com.br')
    assert.equal(ok('lojadaana.com'), 'www.lojadaana.com')
    assert.equal(ok('loja.anaprofessora.com.br'), 'loja.anaprofessora.com.br')
    assert.equal(ok('lojadaana.com.br.'), 'www.lojadaana.com.br')
  })

  it('sem www, quando a lojista escolhe: a raiz fica raiz', () => {
    const sem = (e: string) => {
      const r = normalizarDominio(e, env, { semWww: true })
      assert.ok('dominio' in r)
      return r.dominio
    }
    assert.equal(sem('lojadokiwi.com.br'), 'lojadokiwi.com.br')
    assert.equal(sem('www.lojadokiwi.com.br'), 'lojadokiwi.com.br')
    assert.equal(sem('https://LojaDoKiwi.com/'), 'lojadokiwi.com')
    assert.equal(sem('loja.anaprofessora.com.br'), 'loja.anaprofessora.com.br')
    assert.ok('erro' in normalizarDominio('lojinhapronta.com.br', env, { semWww: true }))
  })

  it('recusa domínio inválido ou da própria plataforma', () => {
    erro('')
    erro('lojadaana')
    erro('loja da ana.com.br')
    erro('lojadeção.com.br')
    erro('192.168.0.1')
    erro('-loja.com.br')
    erro('kiwi.lojinhapronta.com.br')
    erro('lojinhapronta.com.br')
  })

  it('diz o nome do registro CNAME', () => {
    assert.equal(nomeDoRegistro('www.lojadaana.com.br'), 'www')
    assert.equal(nomeDoRegistro('loja.anaprofessora.com.br'), 'loja')
    assert.equal(nomeDoRegistro('www.lojadaana.com'), 'www')
    assert.equal(nomeDoRegistro('lojadokiwi.com.br'), '@')
    assert.equal(nomeDoRegistro('lojadaana.com'), '@')
  })

  it('conversa com a Cloudflare: reaproveita duplicado e trata 404', async () => {
    const original = globalThis.fetch
    const chamadas: string[] = []
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      chamadas.push(`${init?.method ?? 'GET'} ${url}`)
      const json = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status })
      if (init?.method === 'POST') return json({ success: false, errors: [{ code: 1406, message: 'Duplicate custom hostname found.' }], result: null }, 409)
      if (url.includes('?hostname=')) return json({ success: true, result: [{ id: 'h1', hostname: 'www.lojadaana.com.br', status: 'active', ssl: { status: 'active' } }] })
      return json({ success: false, errors: [{ code: 1436, message: 'Custom hostname not found' }], result: null }, 404)
    }) as typeof fetch
    try {
      usarCloudflareDeTeste('https://cf.teste/v4')
      const e = { ...env, CF_ZONE_ID: 'z1', CF_API_TOKEN: 't' } as Env
      const h = await criarHostname(e, 'www.lojadaana.com.br')
      assert.equal(h.id, 'h1')
      assert.ok(hostnameAtivo(h))
      assert.equal(await consultarHostname(e, 'sumiu'), null)
      assert.deepEqual(chamadas, [
        'POST https://cf.teste/v4/zones/z1/custom_hostnames',
        'GET https://cf.teste/v4/zones/z1/custom_hostnames?hostname=www.lojadaana.com.br',
        'GET https://cf.teste/v4/zones/z1/custom_hostnames/sumiu',
      ])
    } finally {
      globalThis.fetch = original
    }
  })

  it('só está pronto com o domínio e o certificado ativos', () => {
    assert.ok(!hostnameAtivo({ id: 'x', hostname: 'a', status: 'active', ssl: { status: 'pending_validation' } }))
    assert.ok(!hostnameAtivo({ id: 'x', hostname: 'a', status: 'pending', ssl: { status: 'active' } }))
    assert.ok(!hostnameAtivo(null))
  })
})

describe('quem pode ter domínio próprio', () => {
  const comPlanos = {
    ...env,
    DB: {
      prepare: () => ({ bind: (id: string) => ({ first: async () => ({ id, dominio_proprio: id === 'profissional' ? 1 : 0 }) }) }),
    },
  } as unknown as Env

  it('só assinante pagante do plano que dá direito', async () => {
    assert.equal(await podeTerDominio(comPlanos, loja({ teste_ate: daqui(5), plano_id: 'profissional' })), false)
    assert.equal(await podeTerDominio(comPlanos, loja({ assinatura_status: 'active', plano_id: 'profissional' })), true)
    assert.equal(await podeTerDominio(comPlanos, loja({ assinatura_status: 'active', plano_id: 'essencial' })), false)
    assert.equal(await podeTerDominio(comPlanos, loja({ assinatura_status: 'canceled', plano_id: 'profissional' })), false)
  })

  it('loja da casa (isenta) tem domínio pelo plano, sem pagar', async () => {
    assert.equal(await podeTerDominio(comPlanos, loja({ isenta: 1, plano_id: 'profissional' })), true)
    assert.equal(await podeTerDominio(comPlanos, loja({ isenta: 1, plano_id: 'essencial' })), false)
  })
})

describe('loja da casa', () => {
  it('fica no ar sem assinatura nem teste', () => {
    const s = situacaoDaAssinatura(loja({ isenta: 1, teste_ate: daqui(-30) }))
    assert.equal(s.noAr, true)
    assert.equal(s.tipo, 'assinante')
  })
  it('fechada pela lojista continua fechada', () => {
    assert.equal(situacao(loja({ isenta: 1, aberta: 0 })).tipo, 'fechada')
  })
})
