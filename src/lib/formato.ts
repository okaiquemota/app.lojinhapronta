/** "R$ 1.234,56" a partir de centavos, com espaço que não quebra (o "R$" nunca fica sozinho no fim da linha). Sem Intl de propósito: igual em todo lugar. */
export function reais(centavos: number): string {
  const neg = centavos < 0
  const v = Math.abs(Math.round(centavos))
  const inteiro = Math.floor(v / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${neg ? '-' : ''}R$\u00a0${inteiro},${String(v % 100).padStart(2, '0')}`
}

/** "19,90" · "19.90" · "1.234,56" · "R$ 19" → centavos. Inválido → null. */
export function centavosDeTexto(texto: string | null | undefined): number | null {
  let t = String(texto ?? '').replace(/[^\d,.]/g, '')
  if (!t) return null
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.')
  else if (/\.\d{3}$/.test(t)) t = t.replace(/\./g, '')
  const n = Number(t)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.round(n * 100)
}

/** Centavos → "19,90" / "1.234,56" para preencher campo de formulário (o mesmo formato da máscara do painel). */
export function centavosParaCampo(centavos: number | null | undefined): string {
  if (centavos == null) return ''
  return reais(centavos).replace(/^-?R\$\u00a0/, '')
}

export function slugificar(texto: string, max = 60): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '')
}

export function agora(): string {
  return new Date().toISOString()
}

export function somarDias(iso: string, dias: number): string {
  return new Date(Date.parse(iso) + dias * 86_400_000).toISOString()
}

// O Brasil não tem horário de verão desde 2019: Brasília é UTC−3 o ano todo.
function brasilia(iso: string): Date {
  return new Date(Date.parse(iso) - 3 * 3_600_000)
}

const p2 = (n: number) => String(n).padStart(2, '0')

export function dataBR(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = brasilia(iso)
  return `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}

export function dataHoraBR(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = brasilia(iso)
  return `${dataBR(iso)} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`
}

/** Dias inteiros que faltam até a data (arredonda para cima; 0 se passou). */
export function diasAte(iso: string): number {
  return Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 86_400_000))
}

export function soNumeros(texto: string): string {
  return String(texto ?? '').replace(/\D/g, '')
}

/** Aceita "(16) 99999-9999", "16999999999" ou "5516999999999"; devolve com 55. */
export function normalizarWhatsapp(texto: string): string {
  const n = soNumeros(texto)
  if (!n) return ''
  if (n.length === 10 || n.length === 11) return `55${n}`
  return n
}

export function whatsappVisivel(numero: string): string {
  const n = soNumeros(numero).replace(/^55(?=\d{10,11}$)/, '')
  if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`
  if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`
  return numero
}

export function linkWhatsapp(numero: string, texto = ''): string {
  const n = soNumeros(numero)
  return `https://wa.me/${n}${texto ? `?text=${encodeURIComponent(texto)}` : ''}`
}

export function tamanhoArquivo(bytes: number | null | undefined): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} MB`
}

export function emailValido(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) && email.length <= 200
}

export function corValida(cor: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(cor)
}

/** Lê um JSON de lista guardado em coluna de texto. */
export function lista(json: string | null | undefined): string[] {
  try {
    const v = JSON.parse(json || '[]')
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []
  } catch {
    return []
  }
}

/** Texto limpo de formulário, com tamanho máximo. */
export function campo(valor: unknown, max = 500): string {
  return String(valor ?? '').trim().slice(0, max)
}

export function plural(n: number, um: string, varios: string): string {
  return `${n} ${n === 1 ? um : varios}`
}

/**
 * Uma linha de planilha CSV no jeito do Excel brasileiro (separada por ";").
 * Texto que começa com = + - @ ganha um apóstrofo na frente: abrir a planilha
 * nunca executa fórmula vinda do nome de uma compradora.
 */
export function linhaCsv(campos: (string | number | null | undefined)[]): string {
  return campos
    .map((v) => {
      if (v == null) return ''
      if (typeof v === 'number') return String(v)
      let t = v.replace(/\r?\n/g, ' ')
      if (/^[=+\-@\t]/.test(t)) t = `'${t}`
      return /[";]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
    })
    .join(';')
}

/** Planilha inteira: com BOM, para o Excel abrir os acentos certo. */
export function planilhaCsv(cabecalho: string[], linhas: (string | number | null | undefined)[][]): string {
  return '﻿' + [linhaCsv(cabecalho), ...linhas.map(linhaCsv)].join('\r\n') + '\r\n'
}

/** Centavos → "19,90" para planilha (número que o Excel brasileiro entende). */
export function reaisCsv(centavos: number): string {
  return (centavos / 100).toFixed(2).replace('.', ',')
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** "2026-11" → "nov/26" */
export function nomeDoMes(am: string): string {
  const [a, m] = am.split('-')
  return `${MESES[Number(m) - 1] ?? m}/${(a ?? '').slice(2)}`
}

/** Os últimos N meses em Brasília, do mais antigo ao atual: ["2025-12", …, "2026-11"]. */
export function ultimosMeses(n: number, agoraMs = Date.now()): string[] {
  const d = new Date(agoraMs - 3 * 3_600_000)
  const out: string[] = []
  for (let i = n - 1; i >= 0; i--) {
    const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1))
    out.push(`${x.getUTCFullYear()}-${String(x.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

/**
 * Texto digitado numa busca, pronto para `LIKE ?`: sem os curingas do SQL
 * (% e _), que a pessoa não quis dizer, e envolto em % para achar no meio.
 * Toda busca do painel e da vitrine passa por aqui.
 */
export function termoDeBusca(texto: string): string {
  return `%${texto.replace(/[%_\\]/g, '')}%`
}
