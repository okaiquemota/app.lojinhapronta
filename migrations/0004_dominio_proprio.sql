-- Domínio próprio da loja (www.lojadaana.com.br), pelo Cloudflare for SaaS.
-- lojas.dominio já existia; agora ele só vale como endereço da loja depois que
-- a Cloudflare confirma o apontamento e emite o certificado (status 'ativo').
ALTER TABLE lojas ADD COLUMN dominio_status TEXT;   -- NULL | 'pendente' | 'ativo'
ALTER TABLE lojas ADD COLUMN dominio_cf_id TEXT;    -- id do custom hostname na Cloudflare

-- Quais planos dão direito a domínio próprio. Trocar é um UPDATE, não um deploy.
ALTER TABLE planos ADD COLUMN dominio_proprio INTEGER NOT NULL DEFAULT 0;
UPDATE planos SET dominio_proprio = 1 WHERE id = 'profissional';

UPDATE planos
   SET recursos = replace(recursos, 'Domínio próprio (em breve)', 'Domínio próprio (www.sualoja.com.br)')
 WHERE id = 'profissional';
