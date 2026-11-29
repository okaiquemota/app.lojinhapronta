-- Kit: um produto com vários arquivos. O primeiro continua em produtos.arquivo_*
-- (é ele que decide se o produto pode ir à venda); os outros moram aqui.
CREATE TABLE produto_arquivos (
  id               TEXT PRIMARY KEY,
  produto_id       TEXT NOT NULL REFERENCES produtos(id) ON DELETE CASCADE,
  loja_id          TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  arquivo_key      TEXT NOT NULL,
  arquivo_nome     TEXT NOT NULL,
  arquivo_tamanho  INTEGER,
  ordem            INTEGER NOT NULL DEFAULT 0,
  criado_em        TEXT NOT NULL
);
CREATE INDEX produto_arquivos_produto ON produto_arquivos(produto_id, ordem);

-- Downloads de cada arquivo extra, por item comprado. O limite de downloads do
-- produto vale para cada arquivo do kit (o principal continua em pedido_itens.downloads).
CREATE TABLE downloads_extras (
  item_id     TEXT NOT NULL REFERENCES pedido_itens(id) ON DELETE CASCADE,
  arquivo_id  TEXT NOT NULL,
  downloads   INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (item_id, arquivo_id)
);
