-- No cartão do Profissional, "Domínio próprio (www.sualoja.com.br)" parecia
-- dizer que o domínio vem incluso. O plano dá suporte a um domínio que a
-- lojista já tem (ou compra à parte).
UPDATE planos
   SET recursos = replace(recursos, 'Domínio próprio (www.sualoja.com.br)', 'Suporte a domínio próprio')
 WHERE id = 'profissional';
