// Aviso por e-mail das rotinas do GitHub Actions (verificação diária e backup).
// Usa o Resend com os secrets RESEND_API_KEY e ALERTA_EMAIL do GitHub. Sem eles,
// só escreve no log (o GitHub ainda manda o e-mail padrão de execução falhada).
//
// Uso nos workflows: node ferramentas/rotina/alerta.mjs falha "Backup do banco"

const REMETENTE = 'Lojinha Pronta <pedidos@lojinhapronta.com.br>'

export function linkExecucao() {
  const { GITHUB_SERVER_URL = 'https://github.com', GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env
  return GITHUB_REPOSITORY && GITHUB_RUN_ID ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}` : ''
}

export async function alertar(assunto, html) {
  const chave = (process.env.RESEND_API_KEY || '').trim()
  const para = (process.env.ALERTA_EMAIL || '').split(',').map((s) => s.trim()).filter(Boolean)
  if (!chave || !para.length) {
    console.log('::notice::E-mail de alerta não enviado (falta RESEND_API_KEY ou ALERTA_EMAIL no GitHub).')
    return false
  }
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${chave}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: REMETENTE, to: para, subject: `[Lojinha Pronta] ${assunto}`, html }),
      signal: AbortSignal.timeout(30_000),
    })
    if (!r.ok) console.log(`::warning::Resend recusou o e-mail (${r.status}): ${(await r.text()).slice(0, 300)}`)
    return r.ok
  } catch (e) {
    console.log(`::warning::Falha ao falar com o Resend: ${e}`)
    return false
  }
}

if (process.argv[2] === 'falha') {
  const nome = process.argv[3] || 'Rotina'
  const link = linkExecucao()
  await alertar(
    `${nome} falhou`,
    `<p>A rotina <b>${nome}</b> da Lojinha Pronta falhou.</p>` +
      (link ? `<p><a href="${link}">Abrir a execução no GitHub</a> para ver o motivo.</p>` : '') +
      '<p>Se for um token da Cloudflare que venceu ou mudou, atualize o secret em ' +
      'Settings → Secrets and variables → Actions.</p>',
  )
}
