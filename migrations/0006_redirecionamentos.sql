-- Endereços antigos de uma loja que veio de outro site (ex.: Loja do Kiwi, que
-- era lojadokiwi.com.br/produtos/?produto=...). Só são consultados quando
-- nenhuma rota da vitrine atende o endereço, então não pesam nas páginas
-- normais. Preenchidos por ferramentas/importar-loja.mjs.
CREATE TABLE redirecionamentos (
  loja_id  TEXT NOT NULL REFERENCES lojas(id) ON DELETE CASCADE,
  de       TEXT NOT NULL,   -- caminho + consulta normalizados (chaveRedirecionamento)
  para     TEXT NOT NULL,   -- caminho na vitrine, começando com /
  PRIMARY KEY (loja_id, de)
);
