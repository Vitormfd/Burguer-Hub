-- Faixa "Mais Pedidos" do cardápio digital, escolhida pelo dono no painel.
-- É independente de produtos.destaque (faixa "Destaques"). A ordem do array é a ordem de exibição.

ALTER TABLE public.configuracoes
  ADD COLUMN IF NOT EXISTS mais_pedidos_ids uuid[] NOT NULL DEFAULT '{}'::uuid[];

COMMENT ON COLUMN public.configuracoes.mais_pedidos_ids IS
  'Produtos da faixa Mais Pedidos do cardápio público, na ordem escolhida pelo dono. Vazio = faixa oculta.';
