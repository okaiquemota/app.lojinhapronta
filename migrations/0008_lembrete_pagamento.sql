-- Lembrete de pagamento: o Pix ou o boleto ficou para depois? Um e-mail só,
-- entre 1 e 24 horas depois do pedido (src/lib/lembretes.ts, no cron de hora em hora).
ALTER TABLE pedidos ADD COLUMN lembrete_enviado_em TEXT;
-- A lojista pode desligar em Dados da loja.
ALTER TABLE lojas ADD COLUMN lembrete_pagamento INTEGER NOT NULL DEFAULT 1;
CREATE INDEX pedidos_pendentes ON pedidos(status, criado_em);
