-- Avaliações: só quem comprou avalia (uma por item comprado), pela página do
-- pedido. Aparecem na hora; a lojista pode esconder em Avaliações.
CREATE TABLE avaliacoes (
  id          TEXT PRIMARY KEY,
  loja_id     TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  produto_id  TEXT NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  item_id     TEXT NOT NULL UNIQUE REFERENCES pedido_itens(id) ON DELETE CASCADE,
  nome        TEXT NOT NULL,                 -- "Ana S." (primeiro nome e inicial)
  nota        INTEGER NOT NULL CHECK (nota BETWEEN 1 AND 5),
  texto       TEXT NOT NULL DEFAULT '',
  visivel     INTEGER NOT NULL DEFAULT 1,
  criado_em   TEXT NOT NULL
);
CREATE INDEX avaliacoes_produto ON avaliacoes(produto_id, visivel, criado_em);
CREATE INDEX avaliacoes_loja ON avaliacoes(loja_id, criado_em);

-- Três dias depois da compra, um e-mail pede a avaliação (src/lib/lembretes.ts).
ALTER TABLE pedidos ADD COLUMN avaliacao_pedida_em TEXT;
ALTER TABLE lojas ADD COLUMN pedir_avaliacao INTEGER NOT NULL DEFAULT 1;
