-- Produtos que só podem ser consumidos no estabelecimento.
-- Continuam no sistema (mesas, balcão, delivery lançado pelo dono), mas
-- não aparecem no cardápio digital nem no atendimento automático do WhatsApp.

ALTER TABLE public.produtos
  ADD COLUMN IF NOT EXISTS somente_local boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.produtos.somente_local IS
  'Quando true, o produto não aparece no cardápio digital (delivery); só o dono lança no sistema.';

-- Leitura anônima (cardápio público) deixa de enxergar esses produtos.
DROP POLICY IF EXISTS "produtos_anon_select" ON public.produtos;
CREATE POLICY "produtos_anon_select"
  ON public.produtos FOR SELECT TO anon
  USING (disponivel = true AND somente_local = false);

-- Pedido feito pelo cardápio público (cliente anônimo) não pode incluir esses produtos,
-- mesmo que alguém monte o pedido manualmente.
CREATE OR REPLACE FUNCTION public.bloquear_produto_somente_local_publico()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(auth.role(), '') = 'anon' AND EXISTS (
    SELECT 1 FROM public.produtos p
    WHERE p.id = NEW.produto_id AND p.somente_local = true
  ) THEN
    RAISE EXCEPTION 'Este produto está disponível apenas para consumo no local';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_bloquear_produto_somente_local_publico ON public.pedido_itens;
CREATE TRIGGER trg_bloquear_produto_somente_local_publico
  BEFORE INSERT ON public.pedido_itens
  FOR EACH ROW
  EXECUTE FUNCTION public.bloquear_produto_somente_local_publico();
