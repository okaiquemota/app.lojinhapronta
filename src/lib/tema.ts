/**
 * Tema da vitrine: o que a lojista escolhe em Aparência além das duas cores.
 * Fica num JSON em lojas.tema; tudo tem valor padrão, então tema vazio (ou
 * estragado) desenha a vitrine de sempre.
 *
 * Como a Nuvemshop e a Shopify: lista curta de fontes do Google (não dá para
 * subir fonte), cor de fundo, estilo do cabeçalho e do rodapé, cantos, e quais
 * seções aparecem na página inicial.
 */
import type { Loja } from '../tipos'

export type Fonte = { nome: string; familia: string | null; pilha: string; pesos: string; estilo: string }

/** Fontes oferecidas. `familia` null = a do sistema (não baixa nada, abre mais rápido). */
export const FONTES: Record<string, Fonte> = {
  padrao: { nome: 'Padrão (do aparelho)', familia: null, pilha: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif', pesos: '', estilo: 'Limpa' },
  inter: { nome: 'Inter', familia: 'Inter', pilha: '"Inter", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Limpa' },
  nunito: { nome: 'Nunito', familia: 'Nunito', pilha: '"Nunito", system-ui, sans-serif', pesos: '400;600;700;800', estilo: 'Arredondada' },
  poppins: { nome: 'Poppins', familia: 'Poppins', pilha: '"Poppins", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Geométrica' },
  montserrat: { nome: 'Montserrat', familia: 'Montserrat', pilha: '"Montserrat", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Geométrica' },
  quicksand: { nome: 'Quicksand', familia: 'Quicksand', pilha: '"Quicksand", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Arredondada' },
  fredoka: { nome: 'Fredoka', familia: 'Fredoka', pilha: '"Fredoka", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Divertida' },
  baloo: { nome: 'Baloo 2', familia: 'Baloo 2', pilha: '"Baloo 2", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Divertida' },
  lato: { nome: 'Lato', familia: 'Lato', pilha: '"Lato", system-ui, sans-serif', pesos: '400;700', estilo: 'Limpa' },
  raleway: { nome: 'Raleway', familia: 'Raleway', pilha: '"Raleway", system-ui, sans-serif', pesos: '400;500;600;700', estilo: 'Elegante' },
  lora: { nome: 'Lora', familia: 'Lora', pilha: '"Lora", Georgia, serif', pesos: '400;500;600;700', estilo: 'Clássica' },
  playfair: { nome: 'Playfair Display', familia: 'Playfair Display', pilha: '"Playfair Display", Georgia, serif', pesos: '400;600;700', estilo: 'Elegante' },
  dmserif: { nome: 'DM Serif Display', familia: 'DM Serif Display', pilha: '"DM Serif Display", Georgia, serif', pesos: '400', estilo: 'Elegante' },
  patrick: { nome: 'Patrick Hand', familia: 'Patrick Hand', pilha: '"Patrick Hand", "Comic Sans MS", cursive', pesos: '400', estilo: 'Escrita à mão' },
}

export type Tema = {
  fonte_titulo: string
  fonte_texto: string
  /** Cor de fundo da página. Vazio = cinza claro puxado para a cor da loja. */
  cor_fundo: string
  cabecalho: 'claro' | 'cor'
  rodape: 'claro' | 'escuro' | 'cor'
  cantos: 'retos' | 'suaves' | 'redondos'
  titulos: 'normal' | 'maiusculas'
  /** Página inicial */
  titulo_destaques: string
  mostrar_categorias: boolean
  mostrar_blocos_categoria: boolean
  mostrar_como_funciona: boolean
}

export const TEMA_PADRAO: Tema = {
  fonte_titulo: 'padrao',
  fonte_texto: 'padrao',
  cor_fundo: '',
  cabecalho: 'claro',
  rodape: 'claro',
  cantos: 'suaves',
  titulos: 'normal',
  titulo_destaques: '',
  mostrar_categorias: true,
  mostrar_blocos_categoria: true,
  mostrar_como_funciona: true,
}

const COR = /^#[0-9a-f]{6}$/i
const um = <T extends string>(v: unknown, opcoes: readonly T[], padrao: T): T => (opcoes.includes(v as T) ? (v as T) : padrao)
const sim = (v: unknown, padrao: boolean) => (typeof v === 'boolean' ? v : padrao)

/** Lê o tema guardado (ou um objeto vindo do formulário), sempre completo e válido. */
export function lerTema(bruto: string | object | null | undefined): Tema {
  let o: Record<string, unknown> = {}
  try {
    o = typeof bruto === 'string' ? JSON.parse(bruto || '{}') : ((bruto as Record<string, unknown>) ?? {})
    if (!o || typeof o !== 'object' || Array.isArray(o)) o = {}
  } catch {
    o = {}
  }
  const p = TEMA_PADRAO
  return {
    fonte_titulo: typeof o.fonte_titulo === 'string' && FONTES[o.fonte_titulo] ? o.fonte_titulo : p.fonte_titulo,
    fonte_texto: typeof o.fonte_texto === 'string' && FONTES[o.fonte_texto] ? o.fonte_texto : p.fonte_texto,
    cor_fundo: typeof o.cor_fundo === 'string' && COR.test(o.cor_fundo) ? o.cor_fundo.toLowerCase() : '',
    cabecalho: um(o.cabecalho, ['claro', 'cor'] as const, p.cabecalho),
    rodape: um(o.rodape, ['claro', 'escuro', 'cor'] as const, p.rodape),
    cantos: um(o.cantos, ['retos', 'suaves', 'redondos'] as const, p.cantos),
    titulos: um(o.titulos, ['normal', 'maiusculas'] as const, p.titulos),
    titulo_destaques: typeof o.titulo_destaques === 'string' ? o.titulo_destaques.replace(/\s+/g, ' ').trim().slice(0, 40) : '',
    mostrar_categorias: sim(o.mostrar_categorias, p.mostrar_categorias),
    mostrar_blocos_categoria: sim(o.mostrar_blocos_categoria, p.mostrar_blocos_categoria),
    mostrar_como_funciona: sim(o.mostrar_como_funciona, p.mostrar_como_funciona),
  }
}

export const temaDaLoja = (l: Pick<Loja, 'tema'>) => lerTema(l.tema)

/** Endereço do Google Fonts com as fontes escolhidas, ou null se as duas são do aparelho. */
export function urlFontes(t: Tema): string | null {
  const familias = [...new Set([t.fonte_titulo, t.fonte_texto])].map((k) => FONTES[k]!).filter((f) => f.familia)
  if (!familias.length) return null
  const q = familias.map((f) => `family=${encodeURIComponent(f.familia!).replace(/%20/g, '+')}:wght@${f.pesos}`).join('&')
  return `https://fonts.googleapis.com/css2?${q}&display=swap`
}

/** Luminância relativa (WCAG) de um #rrggbb. */
export function luminancia(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
}

/** Branco ou quase-preto, o que ler melhor sobre a cor. */
export function textoSobre(hex: string): string {
  const l = luminancia(hex)
  const escuro = luminancia('#15191c')
  return 1.05 / (l + 0.05) >= (l + 0.05) / (escuro + 0.05) ? '#ffffff' : '#15191c'
}

const RAIOS = { retos: ['0px', '0px', '2px', '2px'], suaves: ['6px', '8px', '12px', '16px'], redondos: ['10px', '14px', '20px', '28px'] } as const

/** CSS do tema, escrito no <head> depois das cores. Só valores já validados entram aqui. */
export function cssDoTema(l: Pick<Loja, 'cor_marca' | 'cor_destaque' | 'tema'>): string {
  const t = temaDaLoja(l)
  const ft = FONTES[t.fonte_titulo]!
  const fx = FONTES[t.fonte_texto]!
  const r = RAIOS[t.cantos]
  const v: string[] = [`--marca:${l.cor_marca}`, `--destaque:${l.cor_destaque}`, `--r-1:${r[0]}`, `--r-2:${r[1]}`, `--r-3:${r[2]}`, `--r-4:${r[3]}`]
  if (fx.familia) v.push(`--fonte:${fx.pilha}`)
  v.push(`--fonte-loja-titulo:${ft.familia ? ft.pilha : 'var(--fonte)'}`)
  if (t.cor_fundo) v.push(`--fundo-vitrine:${t.cor_fundo}`)
  const partes = [`:root{${v.join(';')}}`]
  if (t.titulos === 'maiusculas') partes.push('.bloco__topo h2,.titulo-pagina,.listagem__topo h1,.texto h1{text-transform:uppercase;letter-spacing:.03em}')
  // As regras de cada estilo estão no loja.css (body[data-cabecalho], body[data-rodape]); aqui só a cor do texto.
  if (t.cabecalho === 'cor') partes.push(`:root{--cabecalho-texto:${textoSobre(l.cor_marca)}}`)
  if (t.rodape === 'cor') partes.push(`:root{--rodape-texto-cor:${textoSobre(l.cor_marca)}}`)
  return partes.join('')
}
