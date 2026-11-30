-- Oferta no carrinho (order bump): cada produto pode sugerir outro produto da
-- loja, com um preço especial opcional, numa caixinha que a compradora marca
-- antes de pagar. O item extra entra no mesmo pedido e no mesmo pagamento.
ALTER TABLE produtos ADD COLUMN oferta_produto_id TEXT;      -- produto oferecido (NULL = sem oferta)
ALTER TABLE produtos ADD COLUMN oferta_preco_centavos INTEGER; -- preço especial (NULL = preço normal do oferecido)

-- O item do pedido que veio da oferta, para os relatórios.
ALTER TABLE pedido_itens ADD COLUMN oferta INTEGER NOT NULL DEFAULT 0;
