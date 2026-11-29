-- Meta Pixel (Facebook e Instagram) da lojista, para medir anúncios. Vazio = desligado.
ALTER TABLE lojas ADD COLUMN meta_pixel TEXT NOT NULL DEFAULT '';
