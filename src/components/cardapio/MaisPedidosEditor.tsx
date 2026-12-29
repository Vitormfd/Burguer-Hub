// Settings block where the owner picks, and orders, the products of the menu's "Mais Pedidos" strip.
import { ArrowDown, ArrowUp, UtensilsCrossed, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { produtosNaOrdem } from "@/lib/cardapioPublico";

export interface ProdutoMaisPedidoOpt {
  id: string;
  nome: string;
  imagem_url: string | null;
  disponivel: boolean;
  somente_local?: boolean;
}

export default function MaisPedidosEditor({
  produtos,
  ids,
  onChange,
}: {
  produtos: ProdutoMaisPedidoOpt[];
  ids: string[];
  onChange: (ids: string[]) => void;
}) {
  // Deleted products drop out here, and leave the saved list on the next change.
  const escolhidos = produtosNaOrdem(produtos, ids);
  const idsValidos = escolhidos.map((p) => p.id);
  const restantes = produtos.filter((p) => !idsValidos.includes(p.id));

  const mover = (idx: number, passo: -1 | 1) => {
    const novo = [...idsValidos];
    [novo[idx], novo[idx + passo]] = [novo[idx + passo], novo[idx]];
    onChange(novo);
  };

  return (
    <div className="space-y-3">
      <Label htmlFor="mais-pedidos-add">Mais pedidos</Label>
      <p className="text-xs text-muted-foreground">
        Produtos da faixa "Mais Pedidos" do cardápio, na ordem abaixo. A foto é a do cadastro do produto.
      </p>
      {escolhidos.length === 0 ? (
        <div className="rounded-md border border-dashed p-4 text-sm text-muted-foreground">
          Nenhum produto escolhido ainda. Sem produtos, a faixa não aparece no cardápio.
        </div>
      ) : (
        <ul className="space-y-2">
          {escolhidos.map((p, idx) => (
            <li key={p.id} className="flex items-center gap-3 rounded-md border bg-muted/30 p-2">
              <div className="h-12 w-16 shrink-0 overflow-hidden rounded bg-muted">
                {p.imagem_url ? (
                  <img src={p.imagem_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center">
                    <UtensilsCrossed className="h-4 w-4 opacity-40" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{p.nome}</p>
                {(!p.disponivel || p.somente_local) && (
                  <p className="text-xs text-muted-foreground">
                    Oculto no cardápio: {p.disponivel ? "somente no local" : "indisponível"}
                  </p>
                )}
              </div>
              <div className="flex shrink-0 gap-1">
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Subir ${p.nome}`} disabled={idx === 0} onClick={() => mover(idx, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Descer ${p.nome}`} disabled={idx === escolhidos.length - 1} onClick={() => mover(idx, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button type="button" size="icon" variant="ghost" className="h-8 w-8" aria-label={`Remover ${p.nome}`} onClick={() => onChange(idsValidos.filter((id) => id !== p.id))}>
                  <X className="h-4 w-4" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      <Select value="" onValueChange={(id) => id && onChange([...idsValidos, id])} disabled={restantes.length === 0}>
        <SelectTrigger id="mais-pedidos-add">
          <SelectValue placeholder={restantes.length === 0 ? "Nenhum outro produto para adicionar" : "Adicionar produto..."} />
        </SelectTrigger>
        <SelectContent>
          {restantes.map((p) => (
            <SelectItem key={p.id} value={p.id}>{p.nome}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
