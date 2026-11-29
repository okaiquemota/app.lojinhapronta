-- Descontos (src/lib/descontos.ts): cupom, promoção automática do carrinho e
-- desconto no Pix. Cupom e promoção não se somam; o Pix vem por cima.

CREATE TABLE cupons (
  id               TEXT PRIMARY KEY,
  loja_id          TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  codigo           TEXT NOT NULL COLLATE NOCASE,   -- FUNDADORA10 (codigoDeCupom)
  tipo             TEXT NOT NULL CHECK (tipo IN ('porcentagem', 'valor')),
  valor            INTEGER NOT NULL CHECK (valor > 0), -- % (1 a 100) ou centavos
  minimo_centavos  INTEGER NOT NULL DEFAULT 0,     -- compra mínima para valer
  usos_max         INTEGER,                        -- NULL = sem limite
  usos             INTEGER NOT NULL DEFAULT 0,     -- conta só pedido pago
  valido_ate       TEXT,                           -- NULL = sem prazo
  ativo            INTEGER NOT NULL DEFAULT 1,
  criado_em        TEXT NOT NULL,
  UNIQUE (loja_id, codigo)
);

CREATE TABLE promocoes (
  id          TEXT PRIMARY KEY,
  loja_id     TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  tipo        TEXT NOT NULL CHECK (tipo IN ('leve_pague', 'progressivo')),
  quantidade  INTEGER NOT NULL CHECK (quantidade >= 2), -- produtos no carrinho para valer
  valor       INTEGER NOT NULL CHECK (valor > 0),       -- leve_pague: quantos paga · progressivo: %
  valido_ate  TEXT,
  ativo       INTEGER NOT NULL DEFAULT 1,
  criado_em   TEXT NOT NULL
);
CREATE INDEX promocoes_loja ON promocoes(loja_id, ativo);

-- % de desconto para quem paga com Pix (0 = sem).
ALTER TABLE lojas ADD COLUMN desconto_pix INTEGER NOT NULL DEFAULT 0;

-- O pedido guarda a conta como foi feita: total_centavos continua sendo o que
-- a compradora paga (e o que o Mercado Pago precisa confirmar).
ALTER TABLE pedidos ADD COLUMN subtotal_centavos INTEGER;               -- antes dos descontos (NULL = pedido antigo, igual ao total)
ALTER TABLE pedidos ADD COLUMN desconto_centavos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE pedidos ADD COLUMN descontos TEXT NOT NULL DEFAULT '[]';    -- JSON: [{rotulo, centavos}]
ALTER TABLE pedidos ADD COLUMN cupom_id TEXT;
ALTER TABLE pedidos ADD COLUMN cupom_codigo TEXT;
ALTER TABLE pedidos ADD COLUMN so_pix INTEGER NOT NULL DEFAULT 0;      -- checkout aberto só com Pix (preço com desconto)
CREATE INDEX pedidos_cupom ON pedidos(cupom_id);
