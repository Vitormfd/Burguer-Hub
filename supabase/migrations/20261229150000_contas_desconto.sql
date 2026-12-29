-- Desconto dado pelo dono no fechamento da comanda (mesa).
-- "desconto" é sempre o valor em reais já aplicado; "desconto_percentual" só é
-- preenchido quando o dono digitou em %. contas.total continua sendo o valor cobrado.
ALTER TABLE public.contas
  ADD COLUMN IF NOT EXISTS desconto numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS desconto_percentual numeric(5,2);

ALTER TABLE public.contas DROP CONSTRAINT IF EXISTS contas_desconto_valido;
ALTER TABLE public.contas ADD CONSTRAINT contas_desconto_valido CHECK (
  desconto >= 0
  AND (desconto_percentual IS NULL OR (desconto_percentual > 0 AND desconto_percentual <= 100))
);

-- Se um item mudar depois do fechamento, o recálculo não pode apagar o desconto do total.
CREATE OR REPLACE FUNCTION public.refresh_conta_total_from_pedido_itens()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pedido_id uuid;
  v_conta_id uuid;
BEGIN
  v_pedido_id := COALESCE(NEW.pedido_id, OLD.pedido_id);

  SELECT conta_id
  INTO v_conta_id
  FROM public.pedidos
  WHERE id = v_pedido_id;

  IF v_conta_id IS NULL THEN
    RETURN COALESCE(NEW, OLD);
  END IF;

  UPDATE public.contas c
  SET total = GREATEST(COALESCE(calc.total, 0) - c.desconto, 0)
  FROM (
    SELECT p.conta_id,
           SUM(pi.quantidade * pi.preco_unitario)::numeric(10,2) AS total
    FROM public.pedidos p
    JOIN public.pedido_itens pi ON pi.pedido_id = p.id
    WHERE p.conta_id = v_conta_id
      AND p.status <> 'cancelado'
      AND p.cancelado_em IS NULL
      AND COALESCE(pi.cancelado, false) = false
    GROUP BY p.conta_id
  ) AS calc
  WHERE c.id = v_conta_id
    AND c.id = calc.conta_id;

  UPDATE public.contas
  SET total = 0
  WHERE id = v_conta_id
    AND NOT EXISTS (
      SELECT 1
      FROM public.pedidos p
      JOIN public.pedido_itens pi ON pi.pedido_id = p.id
      WHERE p.conta_id = v_conta_id
        AND p.status <> 'cancelado'
        AND p.cancelado_em IS NULL
        AND COALESCE(pi.cancelado, false) = false
    );

  RETURN COALESCE(NEW, OLD);
END;
$$;
