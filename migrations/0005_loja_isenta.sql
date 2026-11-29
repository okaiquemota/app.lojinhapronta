-- Loja da casa (a Loja do Kiwi, lojas de parceiros): fica no ar sem mensalidade
-- e conta como assinante do plano em plano_id (domínio próprio, limites).
-- Marcar é um UPDATE feito à mão, sem tela:
--   UPDATE lojas SET isenta = 1, plano_id = 'profissional' WHERE slug = 'kiwi';
ALTER TABLE lojas ADD COLUMN isenta INTEGER NOT NULL DEFAULT 0;
