export type TipoDesconto = "percentual" | "valor";

export interface DescontoConta {
  /** Valor em reais abatido da conta. */
  desconto: number;
  /** Percentual digitado; null quando o desconto é em reais. */
  percentual: number | null;
  /** Valor a cobrar, já com o desconto. */
  total: number;
  erro: string | null;
}

export const arredondarCentavos = (valor: number) => Math.round((valor + Number.EPSILON) * 100) / 100;

/** Aceita "10", "10,5", "10.5" e "1.250,90". */
function lerNumero(texto: string): number {
  const limpo = texto.trim();
  return Number(limpo.includes(",") ? limpo.replace(/\./g, "").replace(",", ".") : limpo);
}

export function calcularDescontoConta(subtotal: number, tipo: TipoDesconto, texto: string): DescontoConta {
  const base = arredondarCentavos(subtotal);
  const semDesconto = (erro: string | null): DescontoConta => ({ desconto: 0, percentual: null, total: base, erro });

  if (!texto.trim()) return semDesconto(null);
  const numero = arredondarCentavos(lerNumero(texto));
  if (!Number.isFinite(numero) || numero < 0) return semDesconto("Digite um desconto válido.");
  if (numero === 0) return semDesconto(null);

  if (tipo === "percentual") {
    if (numero > 100) return semDesconto("O desconto não pode passar de 100%.");
    const desconto = arredondarCentavos((base * numero) / 100);
    return { desconto, percentual: numero, total: arredondarCentavos(base - desconto), erro: null };
  }

  if (numero > base) return semDesconto("O desconto não pode ser maior que o valor da conta.");
  return { desconto: numero, percentual: null, total: arredondarCentavos(base - numero), erro: null };
}

/** Parte do desconto da conta que cabe a um pedido, proporcional ao valor dele. */
export function descontoDoPedido(
  valorPedido: number,
  conta: { total: number | null; desconto: number | null } | null | undefined,
): number {
  const desconto = Number(conta?.desconto || 0);
  const subtotalConta = Number(conta?.total || 0) + desconto;
  if (desconto <= 0 || subtotalConta <= 0 || valorPedido <= 0) return 0;
  return Math.min(arredondarCentavos((desconto * valorPedido) / subtotalConta), valorPedido);
}
