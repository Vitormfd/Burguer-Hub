// Top of the public menu: store info card with the search, the banner carousel, the loyalty strip
// and the sticky category bar. Presentational only: all state lives in CardapioPublico.
import type { MutableRefObject, RefObject } from "react";
import { Bike, ChevronRight, Clock, Search, Store, Timer, Trophy, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import ImgOtimizada from "@/components/cardapio/ImgOtimizada";
import { slideIsClickable } from "@/lib/carrossel";
import { withAlpha } from "@/lib/cardapioPublico";
import { cn } from "@/lib/utils";
import type { Categoria, CarrosselSlide } from "@/types/db";

export function InfoLoja({
  nomeLoja,
  logoUrl,
  cor,
  aberta,
  diaHojeNome,
  horarioHojeTexto,
  tempoEntregaTexto,
  taxaEntregaBanner,
  busca,
  onBuscaChange,
  onBuscar,
}: {
  nomeLoja: string;
  logoUrl: string | null | undefined;
  cor: string;
  aberta: boolean;
  diaHojeNome: string;
  horarioHojeTexto: string;
  tempoEntregaTexto: string;
  taxaEntregaBanner: string | null;
  busca: string;
  onBuscaChange: (valor: string) => void;
  onBuscar: () => void;
}) {
  const buscaAtiva = busca.trim() !== "";
  return (
    <div className="max-w-4xl mx-auto px-3 pb-2 -mt-6 relative z-10">
      <div className="rounded-lg bg-transparent overflow-hidden">
        <div className="p-0 sm:p-0">
          <div className="rounded-lg border border-zinc-200/80 bg-white/92 backdrop-blur px-2.5 py-2 sm:px-3 sm:py-2.5">
            <div className="flex items-start gap-2 sm:gap-2.5">
              <div className="shrink-0">
                {logoUrl ? (
                  <ImgOtimizada src={logoUrl} largura={56} loading="eager" alt={nomeLoja} className="w-12 h-12 sm:w-14 sm:h-14 rounded-md object-cover ring-2" style={{ borderColor: cor }} />
                ) : (
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-md grid place-items-center text-white" style={{ background: cor }}>
                    <Store className="w-4 h-4" />
                  </div>
                )}
              </div>

              <div className="flex-1 min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 mb-1">
                  <Badge className={cn("rounded-full px-2.5 text-[11px]", aberta ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700")}>
                    {aberta ? "Aberto agora" : "Loja fechada"}
                  </Badge>
                  <Badge variant="secondary" className="rounded-full px-2.5 text-[11px] bg-zinc-100 text-zinc-700">
                    <Clock className="w-3 h-3 mr-1" /> {diaHojeNome}: {horarioHojeTexto}
                  </Badge>
                </div>

                <h1 className="text-[15px] sm:text-lg font-bold tracking-tight line-clamp-2">{nomeLoja}</h1>

                {/* One compact line instead of three stacked cards; today's hours are already in the badge above. */}
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-zinc-600">
                  <span className="inline-flex items-center gap-1">
                    <Timer className="w-3.5 h-3.5" />
                    <span className="font-semibold text-zinc-800">{tempoEntregaTexto}</span>
                  </span>
                  {taxaEntregaBanner && (
                    <span className="inline-flex items-center gap-1 min-w-0">
                      <Bike className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Entrega <span className="font-semibold text-zinc-800">{taxaEntregaBanner}</span>
                      </span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* The list filters while typing; Enter (the keyboard's "Buscar") jumps down to the results. */}
            <form
              role="search"
              className="relative mt-2"
              onSubmit={(e) => {
                e.preventDefault();
                (document.activeElement as HTMLElement | null)?.blur();
                onBuscar();
              }}
            >
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
              <Input
                type="search"
                enterKeyHint="search"
                value={busca}
                onChange={(e) => onBuscaChange(e.target.value)}
                placeholder="Buscar lanche, bebida..."
                aria-label="Buscar produtos"
                className="pl-8 pr-8 h-9 rounded-md border-zinc-300 text-sm [&::-webkit-search-cancel-button]:hidden"
              />
              {buscaAtiva && (
                <button
                  type="button"
                  onClick={() => onBuscaChange("")}
                  aria-label="Limpar busca"
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 grid h-6 w-6 place-items-center rounded-full text-zinc-500 hover:bg-zinc-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}

export function CarrosselBanners({
  slides,
  indice,
  onIndiceChange,
  onSlideClick,
  cor,
  nomeLoja,
}: {
  slides: CarrosselSlide[];
  indice: number;
  onIndiceChange: (idx: number) => void;
  onSlideClick: (slide: CarrosselSlide) => void;
  cor: string;
  nomeLoja: string;
}) {
  return (
    <div className="mx-auto w-full max-w-[620px]">
      <div className="relative overflow-hidden rounded-[12px] bg-zinc-100" style={{ aspectRatio: "16 / 10.4" }}>
        {slides.length > 0 ? (
          <>
            {slides.map((slide, idx) => {
              const clickable = slideIsClickable(slide);
              return (
                <button
                  key={`${slide.url}-${idx}`}
                  type="button"
                  disabled={!clickable}
                  aria-label={clickable ? `Adicionar promoção do banner ${idx + 1}` : `Banner ${idx + 1}`}
                  onClick={() => onSlideClick(slide)}
                  className={cn(
                    "absolute inset-0 block h-full w-full p-0 border-0 bg-transparent transition-opacity duration-500",
                    idx === indice ? "opacity-100" : "opacity-0 pointer-events-none",
                    clickable ? "cursor-pointer" : "cursor-default",
                  )}
                >
                  <ImgOtimizada
                    src={slide.url}
                    largura={620}
                    alt={`Banner ${idx + 1}`}
                    className="h-full w-full object-cover"
                    loading={idx === 0 ? "eager" : "lazy"}
                    draggable={false}
                  />
                </button>
              );
            })}
          </>
        ) : (
          <div
            className="absolute inset-0 grid place-items-center text-white text-center p-4"
            style={{ background: `linear-gradient(135deg, ${cor}, #111827)` }}
          >
            <div>
              <p className="text-sm uppercase tracking-[0.2em] opacity-80">Destaque da casa</p>
              <p className="text-2xl sm:text-4xl font-black">{nomeLoja}</p>
            </div>
          </div>
        )}
      </div>

      {slides.length > 1 && (
        <div className="mt-1.5 flex items-center justify-center gap-1">
          {slides.map((_, idx) => (
            <button
              key={`dot-${idx}`}
              type="button"
              aria-label={`Ir para banner ${idx + 1}`}
              onClick={() => onIndiceChange(idx)}
              className={cn(
                "h-1.5 rounded-full transition-all",
                idx === indice ? "w-4 bg-zinc-500" : "w-1.5 bg-zinc-300 hover:bg-zinc-400"
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/** Thin loyalty strip so the products start sooner; the full rules open in the rewards dialog. */
export function FaixaFidelidade({ texto, cor, onOpen }: { texto: string; cor: string; onOpen: () => void }) {
  return (
    <div className="max-w-4xl mx-auto px-3 mt-3">
      <button
        type="button"
        onClick={onOpen}
        className="relative w-full overflow-hidden rounded-2xl border px-3 py-2.5 text-left text-white shadow-sm"
        style={{
          borderColor: withAlpha(cor, 0.55),
          backgroundImage: `linear-gradient(120deg, ${withAlpha(cor, 0.96)}, ${withAlpha(cor, 0.78)})`,
        }}
      >
        <div className="pointer-events-none absolute inset-0 opacity-20 loyalty-shimmer" />
        <div className="relative flex items-center gap-3">
          <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/20">
            <Trophy className="h-4 w-4" />
          </div>
          <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug line-clamp-2">{texto}</p>
          <span
            className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-white px-2.5 py-1 text-[12px] font-semibold"
            style={{ color: withAlpha(cor, 0.95) }}
          >
            Ver
            <ChevronRight className="h-3.5 w-3.5" />
          </span>
        </div>
      </button>
    </div>
  );
}

/** Sticky category bar that appears after scrolling past the header; the active tab is underlined. */
export function NavCategorias({
  categorias,
  ativa,
  visivel,
  cor,
  onSelect,
  navRef,
  tabRefs,
}: {
  categorias: Categoria[];
  ativa: string;
  visivel: boolean;
  cor: string;
  onSelect: (id: string) => void;
  navRef: RefObject<HTMLDivElement>;
  tabRefs: MutableRefObject<Record<string, HTMLButtonElement | null>>;
}) {
  return (
    <nav
      className={cn(
        "fixed top-0 left-0 right-0 z-40 border-b border-zinc-200 bg-white shadow-sm transition-all duration-300",
        visivel ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2 pointer-events-none"
      )}
    >
      <div ref={navRef} className="max-w-4xl mx-auto px-3 overflow-x-auto no-scrollbar">
        <div className="flex items-center min-w-max">
          {categorias.map((c) => {
            const active = ativa === c.id;
            return (
              <button
                key={c.id}
                ref={(el) => (tabRefs.current[c.id] = el)}
                onClick={() => onSelect(c.id)}
                aria-current={active ? "true" : undefined}
                className={cn(
                  "px-3 py-2.5 text-[13px] sm:text-sm font-medium whitespace-nowrap border-b-2 transition-colors",
                  active ? "text-zinc-900 font-semibold" : "text-zinc-500 border-transparent hover:text-zinc-700"
                )}
                style={active ? { borderColor: cor } : undefined}
              >
                {c.nome}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
}
