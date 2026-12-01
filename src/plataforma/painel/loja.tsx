import type { AppPainel } from './comum'
import { tela } from './comum'
import { AreaTexto, BarraAcoes, Botao, Campo, CampoArquivo, Cartao, Marcador, Selecao, avisar } from '../ui'
import { FONTES, lerTema, temaDaLoja } from '../../lib/tema'
import { agora, campo, corValida, emailValido, normalizarWhatsapp, soNumeros, whatsappVisivel } from '../../lib/formato'
import { apagar, arquivoEnviado, guardarImagem } from '../../lib/arquivos'
import { urlImagem } from '../../lib/lojas'
import { enderecoVisivel } from '../../lib/dominio'
import { conferirSenha, hashSenha } from '../../lib/seguranca'
import { problemaNaSenha } from '../../lib/protecao'
import { fecharOutrasSessoes } from '../../lib/sessao'

/** Combinações testadas para contraste do texto branco sobre o botão. */
const PALETAS = [
  { nome: 'Petróleo', marca: '#124559', destaque: '#cf3f2b' },
  { nome: 'Floresta', marca: '#1f4d3a', destaque: '#c2581f' },
  { nome: 'Ameixa', marca: '#4a2545', destaque: '#c23a6b' },
  { nome: 'Marinho', marca: '#1d3461', destaque: '#d1495b' },
  { nome: 'Terracota', marca: '#5c2e1f', destaque: '#b5532c' },
  { nome: 'Grafite', marca: '#22262a', destaque: '#2f6fdb' },
  { nome: 'Lavanda', marca: '#3f3570', destaque: '#8a4fd6' },
  { nome: 'Rosa', marca: '#6b2340', destaque: '#d6336c' },
]

/** Lista de fontes com a família de cada uma, para a prévia ao vivo (plataforma.js). */
function SelecaoFonte({ rotulo, nome, valor }: { rotulo: string; nome: string; valor: string }) {
  const id = `c-${nome}`
  return (
    <div class="campo">
      <label for={id}>{rotulo}</label>
      <select id={id} name={nome} data-fonte={nome}>
        {Object.entries(FONTES).map(([k, f]) => (
          <option value={k} selected={k === valor} data-familia={f.familia ?? ''} data-pilha={f.pilha} data-pesos={f.pesos}>
            {f.nome} · {f.estilo}
          </option>
        ))}
      </select>
    </div>
  )
}

export function linkValido(l: string): string {
  if (!l) return ''
  if (l.startsWith('/') && !l.startsWith('//')) return l.slice(0, 300)
  if (/^https:\/\/[^\s]+$/.test(l)) return l.slice(0, 300)
  return ''
}

export function CampoImagem({ rotulo, nome, atual, ajuda, semRemover }: { rotulo: string; nome: string; atual: string | null; ajuda: string; semRemover?: boolean }) {
  return (
    <div class="campo-imagem campo">
      {atual && (
        <div class="campo-imagem__atual">
          <img src={urlImagem(atual)} alt={`${rotulo} atual`} />
          {!semRemover && (
            <label>
              <input type="checkbox" name={`remover_${nome}`} value="1" /> Remover
            </label>
          )}
        </div>
      )}
      <CampoArquivo
        rotulo={atual ? `Trocar ${rotulo.toLowerCase()}` : rotulo}
        nome={nome}
        aceita="image/jpeg,image/png,image/webp"
        reduzir={nome === 'logo' ? '600' : nome === 'icone' ? '512' : nome === 'imagem_celular' ? '1200' : '2000'}
        ajuda={ajuda}
      />
    </div>
  )
}

export function rotasLoja(app: AppPainel) {
  // ── aparência ────────────────────────────────────────────────────────────
  app.get('/aparencia', async (c) => {
    const l = c.get('loja')
    const t = temaDaLoja(l)
    const nBanners = await c.env.DB.prepare('SELECT COUNT(*) AS n FROM banners WHERE loja_id = ? AND ativo = 1').bind(l.id).first<{ n: number }>()
    const fundoModo = !t.cor_fundo ? 'auto' : t.cor_fundo === '#ffffff' ? 'branco' : 'cor'
    return tela(
      c,
      { ativo: 'aparencia', titulo: 'Aparência' },
      <form method="post" enctype="multipart/form-data" class="form pilha pilha--texto" data-enviando="Salvando…">
        <Cartao titulo="Nome, logo e ícone">
          <Campo rotulo="Nome da loja" nome="nome" valor={l.nome} obrigatorio max={60} />
          <Campo rotulo="Frase da loja" nome="descricao" valor={l.descricao} max={160} ajuda="Aparece no rodapé e no Google. Ex.: Material pedagógico para baixar e imprimir." />
          <CampoImagem rotulo="Logo" nome="logo" atual={l.logo_key} ajuda="PNG com fundo transparente fica melhor, uns 600 × 240 px. Sem logo, o nome aparece escrito." />
          <CampoImagem
            rotulo="Ícone da aba"
            nome="icone"
            atual={l.icone_key}
            ajuda="Quadrado, 512 × 512 px. Aparece na aba do navegador, nos favoritos e no atalho da tela do celular. Sem ele, a loja usa a logo, que fica pequena demais se for larga."
          />
        </Cartao>

        <Cartao titulo="Cores" descricao="Escolha uma combinação pronta ou ajuste cada cor.">
          <div class="paletas" role="group" aria-label="Combinações prontas">
            {PALETAS.map((p) => (
              <button
                type="button"
                class="paleta"
                data-paleta={`${p.marca},${p.destaque}`}
                title={p.nome}
                aria-label={p.nome}
                aria-pressed={p.marca === l.cor_marca && p.destaque === l.cor_destaque ? 'true' : 'false'}
              >
                <span style={`background:${p.marca}`}></span>
                <span style={`background:${p.destaque}`}></span>
              </button>
            ))}
          </div>
          <div class="linha-campos">
            <div class="campo">
              <label for="c-cor_marca">Cor principal</label>
              <input id="c-cor_marca" type="color" name="cor_marca" value={l.cor_marca} data-cor="marca" />
              <p class="campo__ajuda">Títulos, preço, menu e rodapé.</p>
            </div>
            <div class="campo">
              <label for="c-cor_destaque">Cor dos botões</label>
              <input id="c-cor_destaque" type="color" name="cor_destaque" value={l.cor_destaque} data-cor="destaque" />
              <p class="campo__ajuda">“Comprar agora”. Precisa ser escura o bastante para o texto branco.</p>
            </div>
          </div>
          <div class="linha-campos">
            <Selecao
              rotulo="Fundo da página"
              nome="fundo_modo"
              valor={fundoModo}
              opcoes={[
                { valor: 'auto', texto: 'Cinza claro com a cor da loja' },
                { valor: 'branco', texto: 'Branco' },
                { valor: 'cor', texto: 'Outra cor' },
              ]}
            />
            <div class="campo">
              <label for="c-cor_fundo">Cor do fundo</label>
              <input id="c-cor_fundo" type="color" name="cor_fundo" value={t.cor_fundo || '#f4f1ec'} data-cor="fundo" />
              <p class="campo__ajuda">Vale com “Outra cor”. Prefira um tom bem claro: os produtos ficam em cartões brancos.</p>
            </div>
          </div>
          <div class="previa-cores" style={`--marca:${l.cor_marca};--destaque:${l.cor_destaque}`} data-previa aria-label="Prévia das cores">
            <strong>{l.nome}</strong>
            <span class="previa-cores__preco">R$ 19,90</span>
            <span class="previa-cores__botao" aria-hidden="true">
              Comprar agora
            </span>
            <small data-contraste role="status"></small>
          </div>
        </Cartao>

        <Cartao titulo="Letras" descricao="Fontes do Google, escolhidas para ler bem no celular. Use no máximo duas: uma para os títulos e outra para o texto.">
          <div class="linha-campos">
            <SelecaoFonte rotulo="Títulos" nome="fonte_titulo" valor={t.fonte_titulo} />
            <SelecaoFonte rotulo="Texto" nome="fonte_texto" valor={t.fonte_texto} />
          </div>
          <div class="previa-fontes" data-previa-fontes>
            <strong data-previa-fonte="fonte_titulo">Kit de atividades para imprimir</strong>
            <p data-previa-fonte="fonte_texto">Material digital para baixar na hora. Pague por Pix e receba o arquivo no seu e-mail.</p>
          </div>
          <Selecao
            rotulo="Títulos das seções"
            nome="titulos"
            valor={t.titulos}
            opcoes={[
              { valor: 'normal', texto: 'Como escrito (Mais vendidos)' },
              { valor: 'maiusculas', texto: 'Em maiúsculas (MAIS VENDIDOS)' },
            ]}
          />
        </Cartao>

        <Cartao titulo="Estilo">
          <div class="linha-campos">
            <Selecao
              rotulo="Cabeçalho"
              nome="cabecalho"
              valor={t.cabecalho}
              opcoes={[
                { valor: 'claro', texto: 'Branco' },
                { valor: 'cor', texto: 'Na cor principal' },
              ]}
            />
            <Selecao
              rotulo="Rodapé"
              nome="rodape"
              valor={t.rodape}
              opcoes={[
                { valor: 'claro', texto: 'Branco' },
                { valor: 'escuro', texto: 'Escuro' },
                { valor: 'cor', texto: 'Na cor principal' },
              ]}
            />
            <Selecao
              rotulo="Cantos"
              nome="cantos"
              valor={t.cantos}
              opcoes={[
                { valor: 'retos', texto: 'Retos' },
                { valor: 'suaves', texto: 'Levemente arredondados' },
                { valor: 'redondos', texto: 'Bem arredondados' },
              ]}
            />
          </div>
        </Cartao>

        <Cartao
          titulo="Página inicial"
          descricao={
            <>
              Os banners (carrossel do topo e os do meio da página) ficam em <a href="/painel/banners">Banners</a>
              {nBanners?.n ? `: ${nBanners.n} no ar.` : '.'}
            </>
          }
        >
          <Campo rotulo="Título da chamada" nome="chamada_titulo" valor={l.chamada_titulo} max={80} placeholder={`Bem-vinda à ${l.nome}`} ajuda="Sem banner no carrossel, a chamada aparece no topo, desenhada com as suas cores." />
          <Campo rotulo="Texto da chamada" nome="chamada_texto" valor={l.chamada_texto} max={160} placeholder="Material digital para baixar na hora" />
          <Campo rotulo="Título da vitrine de destaques" nome="titulo_destaques" valor={t.titulo_destaques} max={40} placeholder="Mais vendidos" />
          <Marcador nome="mostrar_categorias" marcado={t.mostrar_categorias} rotulo="Mostrar “Navegue por categorias”" />
          <Marcador nome="mostrar_blocos_categoria" marcado={t.mostrar_blocos_categoria} rotulo="Mostrar uma fileira de produtos para cada categoria" />
          <Marcador nome="mostrar_como_funciona" marcado={t.mostrar_como_funciona} rotulo="Mostrar “Como funciona?” (compra, download e impressão)" />
        </Cartao>

        <Cartao titulo="Faixa de aviso" descricao="Barra fina no topo de todas as páginas. Vazia, não aparece.">
          <Campo rotulo="Texto" nome="aviso" valor={l.aviso} max={100} placeholder="10% de desconto no Pix até domingo" />
          <Campo rotulo="Link (opcional)" nome="aviso_link" valor={l.aviso_link} max={300} placeholder="/produtos" />
        </Cartao>
        <BarraAcoes nota="As mudanças aparecem na loja assim que você salvar.">
          <Botao>Salvar aparência</Botao>
        </BarraAcoes>
      </form>,
    )
  })

  app.post('/aparencia', async (c) => {
    const l = c.get('loja')
    const f = await c.req.parseBody()
    const nome = campo(f.nome, 60)
    if (nome.length < 2) {
      avisar(c, 'A loja precisa de um nome.', 'erro')
      return c.redirect('/painel/aparencia')
    }
    const cores = {
      marca: corValida(String(f.cor_marca)) ? String(f.cor_marca).toLowerCase() : l.cor_marca,
      destaque: corValida(String(f.cor_destaque)) ? String(f.cor_destaque).toLowerCase() : l.cor_destaque,
    }
    const modo = String(f.fundo_modo ?? 'auto')
    const tema = lerTema({
      fonte_titulo: String(f.fonte_titulo ?? ''),
      fonte_texto: String(f.fonte_texto ?? ''),
      cor_fundo: modo === 'branco' ? '#ffffff' : modo === 'cor' ? String(f.cor_fundo ?? '') : '',
      cabecalho: String(f.cabecalho ?? ''),
      rodape: String(f.rodape ?? ''),
      cantos: String(f.cantos ?? ''),
      titulos: String(f.titulos ?? ''),
      titulo_destaques: campo(f.titulo_destaques, 40),
      mostrar_categorias: !!f.mostrar_categorias,
      mostrar_blocos_categoria: !!f.mostrar_blocos_categoria,
      mostrar_como_funciona: !!f.mostrar_como_funciona,
    })

    // Cada imagem é tratada sozinha: se uma falhar, o resto (textos, cores e a
    // outra imagem) é salvo do mesmo jeito, e o aviso diz qual não entrou.
    const imagens: Record<'logo' | 'icone', string | null> = { logo: l.logo_key, icone: l.icone_key }
    const NOMES = { logo: 'o logo', icone: 'o ícone' }
    const velhas: string[] = []
    const falhas: string[] = []
    for (const k of ['logo', 'icone'] as const) {
      const novo = arquivoEnviado(f[k])
      try {
        if (novo) {
          const chave = await guardarImagem(c.env, l.id, novo)
          if (imagens[k]) velhas.push(imagens[k]!)
          imagens[k] = chave
        } else if (f[`remover_${k}`]) {
          if (imagens[k]) velhas.push(imagens[k]!)
          imagens[k] = null
        }
      } catch (e) {
        falhas.push(`${NOMES[k]} não foi trocado (${(e as Error).message.replace(/\.$/, '')})`)
      }
    }

    await c.env.DB.prepare(
      `UPDATE lojas SET nome = ?, descricao = ?, cor_marca = ?, cor_destaque = ?, logo_key = ?, icone_key = ?, tema = ?,
         chamada_titulo = ?, chamada_texto = ?, aviso = ?, aviso_link = ?, atualizada_em = ? WHERE id = ?`,
    )
      .bind(
        nome,
        campo(f.descricao, 160),
        cores.marca,
        cores.destaque,
        imagens.logo,
        imagens.icone,
        JSON.stringify(tema),
        campo(f.chamada_titulo, 80),
        campo(f.chamada_texto, 160),
        campo(f.aviso, 100),
        linkValido(campo(f.aviso_link, 300)),
        agora(),
        l.id,
      )
      .run()
    await apagar(c.env, ...velhas)
    if (falhas.length) avisar(c, `O resto foi salvo, mas ${falhas.join(' e ')}.`, 'erro')
    else avisar(c, 'Aparência salva. Abra a loja para ver.')
    return c.redirect('/painel/aparencia')
  })

  // ── dados da loja ────────────────────────────────────────────────────────
  app.get('/configuracoes', (c) => {
    const l = c.get('loja')
    return tela(
      c,
      { ativo: 'configuracoes', titulo: 'Dados da loja' },
      <form method="post" class="form pilha pilha--texto" data-enviando="Salvando…">
        <Cartao titulo="Atendimento" descricao="Como as clientes falam com você.">
          <div class="linha-campos">
            <Campo rotulo="WhatsApp" nome="whatsapp" valor={l.whatsapp ? whatsappVisivel(l.whatsapp) : ''} modo="tel" placeholder="(16) 99999-9999" ajuda="Vira o botão verde flutuante da loja." />
            <Campo rotulo="Instagram" nome="instagram" valor={l.instagram} prefixo="@" placeholder="sualoja" max={40} />
          </div>
          <Campo rotulo="E-mail de atendimento" nome="email_contato" tipo="email" valor={l.email_contato} max={200} ajuda="Aparece na página de contato e recebe as respostas dos e-mails de pedido." />
        </Cartao>

        <Cartao
          titulo="Quem vende"
          descricao="A loja já vem com as páginas de privacidade, termos e contato escritas. Estes dados completam o texto: a lei exige que a compradora saiba quem está vendendo."
        >
          <div class="linha-campos">
            <Campo rotulo="Nome do responsável" nome="responsavel" valor={l.responsavel} max={80} />
            <Campo rotulo="CPF ou CNPJ" nome="documento" valor={l.documento} max={20} modo="numeric" />
          </div>
          <Campo rotulo="Cidade / UF" nome="cidade_uf" valor={l.cidade_uf} max={60} placeholder="Ribeirão Preto / SP" />
          <AreaTexto
            rotulo="Sobre a loja"
            nome="sobre"
            valor={l.sobre}
            linhas={7}
            max={4000}
            placeholder="Quem faz o material, há quanto tempo, como ele é feito. Escreva na primeira pessoa."
            ajuda="Vazio, a página “Sobre” não aparece. Página sobre na sua voz vende mais do que texto genérico."
          />
        </Cartao>

        <Cartao titulo="Loja no ar">
          <dl class="dados">
            <dt>Endereço</dt>
            <dd>
              {enderecoVisivel(c.env, l)} · <a href="/painel/dominio">{l.dominio ? 'Domínio próprio' : 'Usar domínio próprio'}</a>
            </dd>
          </dl>
          <Marcador nome="aberta" marcado={!!l.aberta} rotulo="Loja aberta" ajuda="Desmarcada, a vitrine mostra “voltamos logo” e ninguém compra. Quem já comprou continua baixando." />
        </Cartao>

        <Cartao titulo="Proteção dos arquivos">
          <Marcador
            nome="carimbo_pdf"
            marcado={!!l.carimbo_pdf}
            rotulo="Carimbar o nome da compradora nos PDFs"
            ajuda="Cada página do PDF baixado ganha, no rodapé, uma linha discreta com o nome, o e-mail e o número do pedido de quem comprou. Quem pensa em repassar o arquivo pensa duas vezes, e se ele aparecer por aí você sabe de onde saiu. O arquivo que você enviou não muda."
          />
        </Cartao>

        <Cartao titulo="E-mails automáticos">
          <Marcador
            nome="lembrete_pagamento"
            marcado={!!l.lembrete_pagamento}
            rotulo="Recuperar compras abandonadas"
            ajuda="Quem escreveu o e-mail no carrinho ou gerou o Pix e não pagou recebe até dois lembretes, 1 hora e 24 horas depois, com o botão para terminar a compra. Quem pedir para parar não recebe mais. O resultado aparece em Relatórios."
          />
          <Marcador
            nome="pedir_avaliacao"
            marcado={!!l.pedir_avaliacao}
            rotulo="Pedir avaliação depois da compra"
            ajuda="Três dias depois da compra, a cliente recebe um e-mail para contar o que achou. A avaliação aparece na página do produto."
          />
        </Cartao>

        <Cartao titulo="Medição">
          <Campo rotulo="Google Analytics (opcional)" nome="ga4" valor={l.ga4} placeholder="G-XXXXXXXXXX" max={20} ajuda="O código de medição da sua conta do Google Analytics." />
          <Campo
            rotulo="Meta Pixel (opcional)"
            nome="meta_pixel"
            valor={l.meta_pixel}
            placeholder="123456789012345"
            max={20}
            modo="numeric"
            ajuda="O número do pixel no Gerenciador de Eventos da Meta. Mede visitas, carrinho e compras dos anúncios no Instagram e no Facebook."
          />
        </Cartao>
        <BarraAcoes nota="Os dados entram nas páginas da loja assim que você salvar.">
          <Botao>Salvar dados</Botao>
        </BarraAcoes>
      </form>,
    )
  })

  app.post('/configuracoes', async (c) => {
    const l = c.get('loja')
    const f = await c.req.parseBody()
    const email = campo(f.email_contato, 200).toLowerCase()
    if (email && !emailValido(email)) {
      avisar(c, 'O e-mail de atendimento parece errado.', 'erro')
      return c.redirect('/painel/configuracoes')
    }
    const ga4 = campo(f.ga4, 20).toUpperCase()
    const doc = soNumeros(campo(f.documento, 20))
    await c.env.DB.prepare(
      `UPDATE lojas SET whatsapp = ?, instagram = ?, email_contato = ?, responsavel = ?, documento = ?, cidade_uf = ?, sobre = ?, ga4 = ?, meta_pixel = ?,
         aberta = ?, lembrete_pagamento = ?, pedir_avaliacao = ?, carimbo_pdf = ?, atualizada_em = ? WHERE id = ?`,
    )
      .bind(
        normalizarWhatsapp(campo(f.whatsapp, 30)),
        campo(f.instagram, 40).replace(/^@/, '').replace(/[^A-Za-z0-9._]/g, ''),
        email,
        campo(f.responsavel, 80),
        formatarDocumento(doc),
        campo(f.cidade_uf, 60),
        campo(f.sobre, 4000),
        /^G-[A-Z0-9]{4,15}$/.test(ga4) ? ga4 : '',
        /^\d{10,20}$/.test(soNumeros(campo(f.meta_pixel, 30))) ? soNumeros(campo(f.meta_pixel, 30)) : '',
        f.aberta ? 1 : 0,
        f.lembrete_pagamento ? 1 : 0,
        f.pedir_avaliacao ? 1 : 0,
        f.carimbo_pdf ? 1 : 0,
        agora(),
        l.id,
      )
      .run()
    avisar(c, 'Dados salvos.')
    return c.redirect('/painel/configuracoes')
  })

  // ── minha conta ──────────────────────────────────────────────────────────
  app.get('/conta', (c) => {
    const u = c.get('usuario')
    return tela(
      c,
      { ativo: 'conta', titulo: 'Minha conta' },
      <div class="pilha pilha--texto">
        <Cartao titulo="Seus dados">
          <form method="post" action="/painel/conta" class="form">
            <Campo rotulo="Seu nome" nome="nome" valor={u.nome} obrigatorio min={2} max={80} autocomplete="name" />
            <dl class="dados">
              <dt>E-mail de acesso</dt>
              <dd>{u.email}</dd>
            </dl>
            <div>
              <Botao>Salvar</Botao>
            </div>
          </form>
        </Cartao>
        <Cartao titulo="Trocar senha" descricao="Trocar a senha encerra as outras sessões abertas, em qualquer aparelho.">
          <form method="post" action="/painel/conta/senha" class="form">
            <Campo rotulo="Senha atual" nome="atual" tipo="password" obrigatorio autocomplete="current-password" />
            <Campo rotulo="Nova senha" nome="nova" tipo="password" obrigatorio min={8} max={128} autocomplete="new-password" ajuda="Pelo menos 8 caracteres. Uma frase curta é mais forte que uma palavra com símbolos." />
            <div>
              <Botao tipo="secundario">Trocar senha</Botao>
            </div>
          </form>
        </Cartao>
      </div>,
    )
  })

  app.post('/conta', async (c) => {
    const nome = campo((await c.req.parseBody()).nome, 80)
    if (nome.length < 2) {
      avisar(c, 'O nome precisa de pelo menos 2 letras. Nada foi mudado.', 'erro')
      return c.redirect('/painel/conta')
    }
    await c.env.DB.prepare('UPDATE usuarios SET nome = ? WHERE id = ?').bind(nome, c.get('usuario').id).run()
    avisar(c, 'Dados salvos.')
    return c.redirect('/painel/conta')
  })

  app.post('/conta/senha', async (c) => {
    const f = await c.req.parseBody()
    const u = await c.env.DB.prepare('SELECT senha_hash FROM usuarios WHERE id = ?').bind(c.get('usuario').id).first<{ senha_hash: string }>()
    const nova = String(f.nova ?? '')
    if (!u || !(await conferirSenha(String(f.atual ?? ''), u.senha_hash))) {
      avisar(c, 'A senha atual não confere.', 'erro')
    } else {
      const problema = await problemaNaSenha(nova, c.get('usuario').email)
      if (problema) {
        avisar(c, problema, 'erro')
      } else {
        await c.env.DB.prepare('UPDATE usuarios SET senha_hash = ? WHERE id = ?').bind(await hashSenha(nova), c.get('usuario').id).run()
        // Quem sabia a senha antiga perde o acesso agora, em qualquer aparelho.
        await fecharOutrasSessoes(c, c.get('usuario').id)
        avisar(c, 'Senha trocada. As outras sessões abertas foram encerradas.')
      }
    }
    return c.redirect('/painel/conta')
  })
}

function formatarDocumento(n: string): string {
  if (n.length === 11) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`
  if (n.length === 14) return `${n.slice(0, 2)}.${n.slice(2, 5)}.${n.slice(5, 8)}/${n.slice(8, 12)}-${n.slice(12)}`
  return n
}
