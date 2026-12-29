// Product cards of the public menu: highlights strip, promotions grid and the category list.
//
// In every card the product name is the one real <button>; its ::after stretches over the whole
// card (above the photo) so a tap anywhere still opens the product, while keyboard and screen
// reader users get a single, named control per product instead of a clickable <article>.
import { Plus, UtensilsCrossed } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import ImgOtimizada from "@/components/cardapio/ImgOtimizada";
import { brl } from "@/lib/format";
import { precoEfetivo } from "@/lib/produtos";
import { semAcento } from "@/lib/cardapioPublico";
import { cn } from "@/lib/utils";
import type { Produto } from "@/types/db";

const BOTAO_ESTICADO =
  "w-full text-left [text-transform:inherit] after:absolute after:inset-0 after:z-10 after:content-[''] focus:outline-none";
/** Focus ring drawn on the card while its button has keyboard focus. */
const CARTAO_FOCO = "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-zinc-900 has-[:focus-visible]:ring-offset-2";

const emPromocao = (p: Produto) => p.promocao && p.preco_promocional != null;

function SemFoto({ className }: { className: string }) {
  return (
    <div className="w-full h-full grid place-items-center">
      <UtensilsCrossed className={cn(className, "opacity-35")} />
    </div>
  );
}

/** Small card in the horizontal "Mais Pedidos" and "Destaques" strips. */
function CardDestaque({ produto: p, onOpen }: { produto: Produto; onOpen: (p: Produto) => void }) {
  return (
    <article className={cn("relative shrink-0 w-[132px] cursor-pointer", CARTAO_FOCO)}>
      <div className="relative h-[132px] rounded-md overflow-hidden bg-zinc-200 shadow-sm">
        {p.imagem_url ? (
          <>
            {/* The whole photo always shows; a blurred copy fills what is left when it is not square. */}
            <ImgOtimizada src={p.imagem_url} largura={132} alt="" className="absolute inset-0 w-full h-full object-cover scale-110 blur-md" />
            <ImgOtimizada src={p.imagem_url} largura={132} alt="" className="relative w-full h-full object-contain" />
          </>
        ) : (
          <SemFoto className="w-7 h-7" />
        )}
      </div>
      <div className="pt-1 px-0.5">
        <h3 className="font-semibold text-[12px] leading-4 line-clamp-2 min-h-[24px] uppercase tracking-tight text-zinc-800">
          <button type="button" onClick={() => onOpen(p)} className={cn(BOTAO_ESTICADO, "line-clamp-2")}>
            {p.nome}
          </button>
        </h3>
        {emPromocao(p) ? (
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="text-[11px] line-through text-zinc-400">{brl(Number(p.preco))}</span>
            <span className="text-[17px] font-semibold">{brl(precoEfetivo(p))}</span>
          </div>
        ) : (
          <p className="text-[17px] font-semibold mt-0.5">{brl(precoEfetivo(p))}</p>
        )}
      </div>
    </article>
  );
}

/** Titled horizontal strip of products; renders nothing without products. */
export function FaixaProdutos({ titulo, produtos, onOpen }: { titulo: string; produtos: Produto[]; onOpen: (p: Produto) => void }) {
  if (produtos.length === 0) return null;
  return (
    <section className="mt-2">
      <h2 className="text-[16px] sm:text-[17px] font-semibold mb-2 text-center tracking-tight">{titulo}</h2>
      <div className="mx-auto w-full max-w-[708px] flex gap-3 overflow-x-auto no-scrollbar pb-1">
        {produtos.map((p) => (
          <CardDestaque key={p.id} produto={p} onOpen={onOpen} />
        ))}
      </div>
    </section>
  );
}

/** Card in the "Promoções" grid: always shows the old price struck through. */
export function CardPromocao({ produto: p, onOpen }: { produto: Produto; onOpen: (p: Produto) => void }) {
  return (
    <article className={cn("relative rounded-2xl border bg-white p-3 cursor-pointer hover:shadow-md transition", CARTAO_FOCO)}>
      <div className="flex gap-3">
        <div className="w-16 h-16 rounded-xl overflow-hidden bg-zinc-100 shrink-0">
          {p.imagem_url ? (
            <ImgOtimizada src={p.imagem_url} largura={96} alt="" className="w-full h-full object-cover" />
          ) : (
            <SemFoto className="w-5 h-5" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="font-bold text-sm line-clamp-1">
            <button
              type="button"
              onClick={() => onOpen(p)}
              aria-label={`${p.nome}, de ${brl(Number(p.preco))} por ${brl(precoEfetivo(p))}`}
              className={cn(BOTAO_ESTICADO, "line-clamp-1")}
            >
              {p.nome}
            </button>
          </h4>
          {p.descricao && <p className="text-xs text-zinc-500 line-clamp-2 mt-0.5">{p.descricao}</p>}
          <div className="flex items-end gap-2 mt-1">
            <span className="text-xs line-through text-zinc-400">{brl(Number(p.preco))}</span>
            <span className="font-semibold brand-text">{brl(precoEfetivo(p))}</span>
          </div>
        </div>
      </div>
    </article>
  );
}

/** Row in a category list. `mostrarMais` shows the round "+" cue (only while the store is open). */
export function CardProduto({
  produto: p,
  maisPedido,
  mostrarMais,
  cor,
  onOpen,
}: {
  produto: Produto;
  maisPedido: boolean;
  mostrarMais: boolean;
  cor: string;
  onOpen: (p: Produto) => void;
}) {
  return (
    <article className={cn("relative px-3 sm:px-3.5 py-3 sm:py-3.5 cursor-pointer hover:bg-zinc-50/70", CARTAO_FOCO)}>
      <div className="grid grid-cols-[1fr_76px] sm:grid-cols-[1fr_88px] gap-2.5 sm:gap-3 items-start">
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-2">
            <h4 className="font-semibold text-[14px] sm:text-[15px] leading-tight line-clamp-1 uppercase text-zinc-700">
              <button
                type="button"
                onClick={() => onOpen(p)}
                aria-label={`${p.nome}, ${brl(precoEfetivo(p))}`}
                className={cn(BOTAO_ESTICADO, "line-clamp-1")}
              >
                {p.nome}
              </button>
            </h4>
            {maisPedido && <Badge className="bg-amber-100 text-amber-700 rounded-full text-xs">Mais pedido</Badge>}
          </div>
          <p className="text-[11px] sm:text-[12px] text-zinc-500 mt-1 line-clamp-2">{p.descricao || "Sem descrição"}</p>
          {/* "Serve 1 pessoa" is the column default, so it says nothing; show only real portion info. */}
          {p.serve_texto?.trim() && semAcento(p.serve_texto.trim()) !== "serve 1 pessoa" && (
            <div className="mt-1 inline-flex rounded-full bg-zinc-200/80 text-zinc-600 px-2 py-0.5 text-[9px] font-medium">{p.serve_texto}</div>
          )}
          <div className="mt-2.5 flex items-end gap-1.5 text-zinc-600">
            {emPromocao(p) && <span className="text-xs line-through text-zinc-400 mb-0.5">{brl(Number(p.preco))}</span>}
            <span className="font-semibold text-[18px] leading-none text-zinc-700">{brl(precoEfetivo(p))}</span>
          </div>
        </div>

        <div className="relative justify-self-end mt-1">
          <div className="w-[76px] h-[76px] sm:w-[88px] sm:h-[88px] rounded-lg overflow-hidden bg-zinc-100">
            {p.imagem_url ? (
              <ImgOtimizada src={p.imagem_url} largura={132} alt="" className="w-full h-full object-cover" />
            ) : (
              <SemFoto className="w-7 h-7" />
            )}
          </div>
          {/* Visual cue only: the whole card is already the button, so this must not be a second one. */}
          {mostrarMais && (
            <span
              aria-hidden="true"
              className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full text-white shadow-md ring-2 ring-white"
              style={{ background: cor }}
            >
              <Plus className="h-4 w-4" />
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
