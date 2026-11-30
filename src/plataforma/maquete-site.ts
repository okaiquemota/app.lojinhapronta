// A capa da apresentação: a tela bloqueada de um celular de manhã cedo, com os
// avisos de venda que chegaram de madrugada. É o momento que a Lojinha Pronta
// vende: a loja trabalhou sozinha enquanto a dona dormia. Só HTML e CSS
// (site.css, "celular"); os avisos descem um a um quando a página abre.
const SELO = `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="15" fill="#0a2531"/><path d="M16 24 19.5 13.5h25L48 24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M19 24v25.5h26V24" fill="none" stroke="#ff6b5b" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/><path d="m25.5 36 5 5 9-9.5" fill="none" stroke="#f7f5f2" stroke-width="4.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`

const AVISOS = [
  { hora: '03:12', titulo: 'Nova venda no Pix', texto: 'Mariana comprou Alfabeto ilustrado, R$ 19,90. O arquivo já está no e-mail dela.' },
  { hora: '05:40', titulo: 'Nova venda no cartão', texto: 'Patrícia comprou Kit Amigo Secreto, R$ 9,90. Arquivo entregue.' },
  { hora: '06:58', titulo: 'Nova venda no Pix', texto: 'Luciana comprou Planner 2027 e Jogos bíblicos, R$ 31,80. Arquivos entregues.' },
]

/** Os avisos de venda, do mais novo para o mais antigo (também na tela de cadastro). */
export const AVISOS_VENDA = `<ol class="notifs">
${AVISOS.map(
  (a, i) => `  <li class="notif" style="--ordem:${i}">
    <span class="notif__selo">${SELO}</span>
    <span class="notif__corpo"><b>${a.titulo}</b><span>${a.texto}</span></span>
    <time class="notif__hora">${a.hora}</time>
  </li>`,
)
  .reverse()
  .join('\n')}
</ol>`

export const CELULAR = `<div class="iphone celular" aria-hidden="true">
  <div class="iphone__tela celular__tela">
    <p class="celular__data">segunda-feira</p>
    <p class="celular__hora">7:02</p>
    ${AVISOS_VENDA}
  </div>
</div>`
