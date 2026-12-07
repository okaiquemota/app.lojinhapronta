/**
 * Registro (log) estruturado: uma linha JSON por acontecimento, que o
 * Observability do Worker na Cloudflare indexa campo a campo. Dá para filtrar
 * por `evento`, `loja`, `codigo` ou `ms` em vez de procurar texto solto.
 *
 * O `codigo` de uma requisição é o mesmo que aparece para a pessoa na página
 * de erro e no cabeçalho X-Codigo: com ele, o suporte acha a linha exata.
 */
import type { MiddlewareHandler } from 'hono'

type Nivel = 'info' | 'aviso' | 'erro'
const SAIDA: Record<Nivel, 'log' | 'warn' | 'error'> = { info: 'log', aviso: 'warn', erro: 'error' }

/** Requisição que passar disto entra no registro como lenta. */
export const LIMITE_LENTA_MS = 1500

export function registrar(nivel: Nivel, evento: string, dados: Record<string, unknown> = {}): void {
  const linha: Record<string, unknown> = { nivel, evento }
  for (const [k, v] of Object.entries(dados)) {
    if (v === undefined) continue
    linha[k] = v instanceof Error ? descreverErro(v) : v
  }
  console[SAIDA[nivel]](JSON.stringify(linha))
}

export function descreverErro(e: unknown): { nome: string; mensagem: string; pilha?: string } {
  if (e instanceof Error) return { nome: e.name, mensagem: e.message, pilha: e.stack?.split('\n').slice(0, 6).join('\n') }
  return { nome: 'Desconhecido', mensagem: String(e) }
}

/**
 * Código curto da requisição: os 8 primeiros caracteres do cf-ray (o mesmo
 * que aparece nos registros da Cloudflare) ou, sem ele (no computador), um
 * sorteado. Só letras e números, para a pessoa conseguir ditar.
 */
export function codigoDaRequisicao(req: Request): string {
  const ray = (req.headers.get('cf-ray') ?? '').replace(/[^a-z0-9]/gi, '').slice(0, 8)
  return (ray || crypto.randomUUID().replace(/-/g, '').slice(0, 8)).toUpperCase()
}

export type VarsRegistro = { codigo: string }

/**
 * Põe o código na requisição e na resposta e registra o que foge do normal:
 * erro do servidor (5xx) e requisição lenta. O caminho normal já aparece no
 * Observability sem precisar de linha nossa.
 */
export const registroDeRequisicao: MiddlewareHandler<{ Variables: VarsRegistro & { loja?: { id: string } } }> = async (c, next) => {
  const codigo = codigoDaRequisicao(c.req.raw)
  c.set('codigo', codigo)
  const inicio = Date.now()
  await next()
  const ms = Date.now() - inicio
  c.header('X-Codigo', codigo)
  const status = c.res.status
  if (status >= 500 || ms > LIMITE_LENTA_MS) {
    registrar(status >= 500 ? 'erro' : 'aviso', status >= 500 ? 'resposta_5xx' : 'requisicao_lenta', {
      codigo,
      metodo: c.req.method,
      caminho: new URL(c.req.url).pathname,
      status,
      ms,
      loja: c.get('loja')?.id,
    })
  }
}

/**
 * Roda uma tarefa do cron isolada: se ela falhar, o erro vai para o registro
 * e as outras seguem. Devolve o resultado, ou `null` quando falhou.
 */
export async function etapa<T>(nome: string, tarefa: () => Promise<T>): Promise<T | null> {
  const inicio = Date.now()
  try {
    const r = await tarefa()
    return r
  } catch (e) {
    registrar('erro', 'cron_falhou', { etapa: nome, ms: Date.now() - inicio, erro: e })
    return null
  }
}
