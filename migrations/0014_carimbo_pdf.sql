-- Carimbo da compradora no PDF: no download, cada página ganha no rodapé uma
-- linha discreta com o nome, o e-mail e o número do pedido de quem comprou.
-- Ligado por padrão; a lojista desliga em Dados da loja.
ALTER TABLE lojas ADD COLUMN carimbo_pdf INTEGER NOT NULL DEFAULT 1;
