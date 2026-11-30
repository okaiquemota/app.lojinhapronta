-- Personalização da vitrine (pesquisa: Nuvemshop, Shopify, Loja Integrada).
--
-- Ícone da aba (favicon) separado da logo: logo larga fica ilegível em 16 px.
ALTER TABLE lojas ADD COLUMN icone_key TEXT;
-- Tema: fontes, cor de fundo, cabeçalho, rodapé, cantos e seções da página
-- inicial, num JSON só (src/lib/tema.ts lê com valores padrão, então um tema
-- vazio é a vitrine de sempre).
ALTER TABLE lojas ADD COLUMN tema TEXT NOT NULL DEFAULT '{}';

-- Páginas criadas pela lojista (Dúvidas, Como imprimir, Quem somos...).
CREATE TABLE paginas (
  id            TEXT PRIMARY KEY,
  loja_id       TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  titulo        TEXT NOT NULL,
  slug          TEXT NOT NULL,
  conteudo      TEXT NOT NULL DEFAULT '',
  no_menu       INTEGER NOT NULL DEFAULT 1,
  no_rodape     INTEGER NOT NULL DEFAULT 1,
  publicada     INTEGER NOT NULL DEFAULT 1,
  ordem         INTEGER NOT NULL DEFAULT 0,
  criada_em     TEXT NOT NULL,
  atualizada_em TEXT NOT NULL,
  UNIQUE (loja_id, slug)
);

-- Vários banners, em lugares diferentes da loja:
--   carrossel  topo da página inicial, passa sozinho
--   meio       página inicial, depois dos destaques (lado a lado, até 3 por linha)
--   fim        página inicial, antes do "Como funciona"
--   produtos   topo da lista de produtos e das categorias
--   pagina     dentro de uma página criada pela lojista (pagina_id)
CREATE TABLE banners (
  id                  TEXT PRIMARY KEY,
  loja_id             TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  posicao             TEXT NOT NULL CHECK (posicao IN ('carrossel', 'meio', 'fim', 'produtos', 'pagina')),
  pagina_id           TEXT REFERENCES paginas(id) ON DELETE CASCADE,
  imagem_key          TEXT NOT NULL,
  imagem_celular_key  TEXT,
  link                TEXT NOT NULL DEFAULT '',
  texto               TEXT NOT NULL DEFAULT '',   -- descrição da imagem (Google e leitor de tela)
  ordem               INTEGER NOT NULL DEFAULT 0,
  ativo               INTEGER NOT NULL DEFAULT 1,
  criado_em           TEXT NOT NULL
);

CREATE INDEX banners_loja ON banners(loja_id, posicao, ordem);

-- O banner único de antes vira o 1º do carrossel.
INSERT INTO banners (id, loja_id, posicao, imagem_key, imagem_celular_key, link, texto, ordem, ativo, criado_em)
  SELECT lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)), 2) || '-a' || substr(hex(randomblob(2)), 2) || '-' || hex(randomblob(6))),
         id, 'carrossel', banner_key, banner_celular_key, banner_link, COALESCE(NULLIF(chamada_texto, ''), chamada_titulo, ''), 1, 1, atualizada_em
    FROM lojas WHERE banner_key IS NOT NULL;
