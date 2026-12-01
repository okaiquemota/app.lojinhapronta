-- Recuperação de carrinho abandonado (src/lib/recuperacao.ts, no cron de hora em hora).
--
-- Duas situações:
-- 1. A compradora escreveu o e-mail no carrinho e não clicou em pagar: vira uma
--    linha em carrinhos_abandonados (o loja.js manda o e-mail assim que ela
--    termina de digitar).
-- 2. Ela foi para o Mercado Pago e não pagou: é o pedido pendente, que já tinha
--    o lembrete de 1 a 24 horas (0008). Agora ganha um segundo, de 24 a 72 horas.
--
-- Os dois respeitam o liga/desliga lojas.lembrete_pagamento e o descadastro.

ALTER TABLE pedidos ADD COLUMN lembrete2_enviado_em TEXT;

CREATE TABLE carrinhos_abandonados (
  id TEXT PRIMARY KEY,
  loja_id TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,            -- vai no link "voltar ao carrinho"
  cliente_nome TEXT NOT NULL DEFAULT '',
  cliente_email TEXT NOT NULL,
  produtos TEXT NOT NULL,                -- ids separados por ponto, como o cookie do carrinho
  cupom TEXT NOT NULL DEFAULT '',
  oferta TEXT NOT NULL DEFAULT '',       -- id do produto da oferta marcada
  total_centavos INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  atualizado_em TEXT NOT NULL,           -- os lembretes contam a partir daqui
  lembrete1_em TEXT,
  lembrete2_em TEXT,
  voltou_em TEXT,                        -- clicou no link do e-mail
  pedido_id TEXT                         -- virou pedido (pago ou não)
);
CREATE INDEX carrinhos_abandonados_abertos ON carrinhos_abandonados(pedido_id, atualizado_em);
CREATE INDEX carrinhos_abandonados_email ON carrinhos_abandonados(loja_id, cliente_email);

-- Quem pediu para não receber mais lembretes desta loja.
CREATE TABLE descadastros (
  loja_id TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  criado_em TEXT NOT NULL,
  PRIMARY KEY (loja_id, email)
);

-- Relatório: pedidos pagos que vieram de um lembrete.
CREATE INDEX pedidos_lembrete ON pedidos(loja_id, lembrete_enviado_em);
