import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronLeft, Clock, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { brl } from "@/lib/format";
import { buscarGruposProduto, gruposProdutoEmCache, type GrupoComAdicionais } from "@/lib/adicionais";
import { imagemOtimizada } from "@/lib/imagemOtimizada";
import ImgOtimizada from "@/components/cardapio/ImgOtimizada";
import type { Adicional, Produto } from "@/types/db";
import type { CartItem } from "@/components/cardapio/cartTypes";

interface Props {
  open: boolean;
  produto: Produto | null;
  onClose: () => void;
  onConfirm: (item: CartItem) => void;
  priceResolver?: (produto: Produto) => number;
  color?: string;
  fallbackAllGroups?: boolean;
  /** Show one screen per linked group (public menu) instead of one long list (staff). */
  stepped?: boolean;
  /** Store is closed: show the product read-only with this notice instead of the add button. */
  fechadoMsg?: string;
}

type Selections = Record<string, Record<string, number>>;

export default function ProdutoCascadeDialog({
  open,
  produto: produtoProp,
  onClose,
  onConfirm,
  priceResolver,
  color,
  fallbackAllGroups,
  stepped,
  fechadoMsg,
}: Props) {
  // Keep showing the last product while the close animation runs (the parent clears it at once).
  const ultimoProduto = useRef(produtoProp);
  if (produtoProp) ultimoProduto.current = produtoProp;
  const produto = produtoProp ?? ultimoProduto.current;

  const [loading, setLoading] = useState(false);
  const [qtd, setQtd] = useState(1);
  const [obs, setObs] = useState("");
  const [grupos, setGrupos] = useState<GrupoComAdicionais[]>([]);
  const [selecionados, setSelecionados] = useState<Selections>({});
  const [step, setStep] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const advanceTimer = useRef<number>();
  const stepRef = useRef(step);
  stepRef.current = step;

  const precoBase = useMemo(() => {
    if (!produto) return 0;
    return priceResolver ? priceResolver(produto) : Number(produto.preco);
  }, [priceResolver, produto]);

  // Layout effect: the reset must land before the first paint, or the previous product's groups flash.
  useLayoutEffect(() => {
    if (!open || !produto) return;

    setQtd(1);
    setObs("");
    setSelecionados({});
    setStep(0);

    if (fechadoMsg) {
      setGrupos([]);
      setLoading(false);
      return;
    }

    // Open at once with the groups in memory, then refresh them in the background.
    const opcoes = { fallbackAllAvailable: fallbackAllGroups };
    const emCache = gruposProdutoEmCache(produto, opcoes);
    setGrupos(emCache ?? []);
    setLoading(!emCache);

    let atual = true;
    buscarGruposProduto(produto, opcoes)
      .then((data) => {
        // Never swap the steps under a customer who is already choosing.
        if (atual && (!emCache || stepRef.current === 0)) setGrupos(data);
      })
      .catch((error) => console.error("Falha ao carregar adicionais", error))
      .finally(() => {
        if (atual) setLoading(false);
      });
    return () => {
      atual = false;
    };
  }, [open, produto, fallbackAllGroups, fechadoMsg]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [step]);

  useEffect(() => () => window.clearTimeout(advanceTimer.current), []);

  const adicionaisSelecionados = useMemo(() => {
    const list: CartItem["adicionais"] = [];

    grupos.forEach((grupo) => {
      const selected = selecionados[grupo.id] || {};
      Object.entries(selected).forEach(([adicionalId, quantidade]) => {
        if (quantidade <= 0) return;
        const adicional = grupo.adicionais.find((a) => a.id === adicionalId);
        if (!adicional) return;

        list.push({
          grupoId: grupo.id,
          grupoNome: grupo.nome,
          adicionalId: adicional.id,
          adicionalNome: adicional.nome,
          quantidade,
          precoUnitario: Number(adicional.preco),
        });
      });
    });

    return list;
  }, [grupos, selecionados]);

  const precoAdicionais = adicionaisSelecionados.reduce(
    (sum, adicional) => sum + adicional.precoUnitario * adicional.quantidade,
    0
  );

  const subtotalUnit = precoBase + precoAdicionais;
  const total = subtotalUnit * qtd;

  const regraGrupo = (grupo: GrupoComAdicionais) => {
    if (grupo.obrigatorio) {
      if (grupo.max_escolhas > 1) return `Obrigatório, escolha de ${grupo.min_escolhas} a ${grupo.max_escolhas} opções`;
      return `Obrigatório, escolha ${grupo.min_escolhas || 1}`;
    }
    if (grupo.max_escolhas > 1) return `Opcional, até ${grupo.max_escolhas} opções`;
    return "Opcional, até 1 opção";
  };

  const quantidadeGrupo = (grupoId: string) =>
    Object.values(selecionados[grupoId] || {}).reduce((sum, qty) => sum + qty, 0);

  const minimoGrupo = (grupo: GrupoComAdicionais) => Math.max(1, grupo.min_escolhas);

  const grupoPendente = (grupo: GrupoComAdicionais) =>
    grupo.obrigatorio && quantidadeGrupo(grupo.id) < minimoGrupo(grupo);

  const gruposObrigatoriosPendentes = grupos.filter(grupoPendente);
  const canConfirm = gruposObrigatoriosPendentes.length === 0;

  const updateAdicionalQuantidade = (
    grupoId: string,
    adicionalId: string,
    delta: number,
    max: number,
    disponivel: boolean
  ) => {
    if (!disponivel) return;

    setSelecionados((prev) => {
      const currentGroup = prev[grupoId] || {};
      const currentQty = currentGroup[adicionalId] || 0;
      const currentTotal = Object.values(currentGroup).reduce((sum, qty) => sum + qty, 0);

      if (delta > 0 && currentTotal >= max) {
        return prev;
      }

      const nextQty = Math.max(0, currentQty + delta);

      const nextGroup = { ...currentGroup };
      if (nextQty <= 0) delete nextGroup[adicionalId];
      else nextGroup[adicionalId] = nextQty;

      return {
        ...prev,
        [grupoId]: nextGroup,
      };
    });
  };

  const toggleAdicional = (grupoId: string, adicionalId: string, max: number, disponivel: boolean) => {
    if (!disponivel) return;
    const currentQty = (selecionados[grupoId] || {})[adicionalId] || 0;
    if (currentQty > 0) {
      setSelecionados((prev) => {
        const currentGroup = prev[grupoId] || {};
        const nextGroup = { ...currentGroup };
        delete nextGroup[adicionalId];
        return { ...prev, [grupoId]: nextGroup };
      });
      return;
    }
    // Single-choice group: picking another option replaces the previous one.
    if (max === 1) {
      setSelecionados((prev) => ({ ...prev, [grupoId]: { [adicionalId]: 1 } }));
      return;
    }
    updateAdicionalQuantidade(grupoId, adicionalId, 1, max, disponivel);
  };

  const grupoCheio = (grupoId: string, max: number) => quantidadeGrupo(grupoId) >= max;

  const isSelecionado = (grupoId: string, adicionalId: string) =>
    ((selecionados[grupoId] || {})[adicionalId] || 0) > 0;

  const quantidadeSelecionada = (grupoId: string, adicionalId: string) =>
    (selecionados[grupoId] || {})[adicionalId] || 0;

  // ---- Steps: 0 = product, 1..n = one per group, n + 1 = summary ----
  const useSteps = !!stepped && grupos.length > 0;
  const lastStep = grupos.length + 1;
  const totalSteps = grupos.length + 2;
  const grupoAtual = useSteps && step >= 1 && step <= grupos.length ? grupos[step - 1] : null;

  const goTo = (next: number) => {
    window.clearTimeout(advanceTimer.current);
    setStep(Math.max(0, Math.min(lastStep, next)));
  };

  const handleOptionClick = (grupo: GrupoComAdicionais, adicional: Adicional) => {
    const wasSelected = isSelecionado(grupo.id, adicional.id);
    toggleAdicional(grupo.id, adicional.id, grupo.max_escolhas, adicional.disponivel);

    // One-choice step: picking an option moves on by itself.
    if (useSteps && grupo.max_escolhas === 1 && !wasSelected && adicional.disponivel) {
      window.clearTimeout(advanceTimer.current);
      const from = step;
      advanceTimer.current = window.setTimeout(
        () => setStep((s) => (s === from ? Math.min(lastStep, s + 1) : s)),
        350
      );
    }
  };

  const handleConfirm = () => {
    if (!produto || !canConfirm) return;

    onConfirm({
      id: crypto.randomUUID(),
      produto,
      quantidade: qtd,
      observacao: obs.trim().slice(0, 200),
      adicionais: adicionaisSelecionados,
      precoBaseUnit: precoBase,
      precoAdicionaisUnit: precoAdicionais,
      precoUnit: subtotalUnit,
    });

    onClose();
  };

  const primaryStyle = color ? { backgroundColor: color } : undefined;

  // ---- Pieces ----
  const renderQuantidade = () => (
    <div className="flex items-center gap-3 border rounded-lg p-3">
      <Label className="flex-1 font-semibold">Quantidade</Label>
      <Button size="icon" variant="outline" aria-label="Diminuir quantidade" onClick={() => setQtd((v) => Math.max(1, v - 1))}>
        <Minus className="w-4 h-4" />
      </Button>
      <span className="text-2xl font-bold w-10 text-center" aria-live="polite">{qtd}</span>
      <Button size="icon" variant="outline" aria-label="Aumentar quantidade" onClick={() => setQtd((v) => v + 1)}>
        <Plus className="w-4 h-4" />
      </Button>
    </div>
  );

  const renderProduto = () =>
    produto && (
      <div className="space-y-4">
        {produto.imagem_url && (
          // The card's small photo is already downloaded: show it until the large one arrives.
          <div
            className="mx-auto w-full max-w-[280px] aspect-square rounded-xl overflow-hidden border bg-muted bg-cover bg-center"
            style={{ backgroundImage: `url("${imagemOtimizada(produto.imagem_url, 132)}")` }}
          >
            <ImgOtimizada src={produto.imagem_url} largura={420} loading="eager" alt={produto.nome} className="w-full h-full object-cover" />
          </div>
        )}

        <DialogHeader>
          <DialogTitle className="text-2xl">{produto.nome}</DialogTitle>
        </DialogHeader>

        {produto.descricao && <p className="text-sm text-muted-foreground">{produto.descricao}</p>}

        <div className="text-xl font-bold text-primary">{brl(precoBase)}</div>

        {!fechadoMsg && renderQuantidade()}
      </div>
    );

  const renderGrupo = (grupo: GrupoComAdicionais, big = false) => {
    const single = grupo.max_escolhas === 1;
    return (
      <div key={grupo.id} className="space-y-4">
        <div>
          <h3 className={cn("font-bold", big ? "text-2xl" : "text-xl")}>{grupo.nome}</h3>
          <p className="text-sm text-muted-foreground">{regraGrupo(grupo)}</p>
        </div>

        <div className="grid sm:grid-cols-2 gap-3">
          {grupo.adicionais.map((adicional) => {
            const selected = isSelecionado(grupo.id, adicional.id);
            const qtdAdicional = quantidadeSelecionada(grupo.id, adicional.id);
            const precoTexto = Number(adicional.preco) > 0 ? `+ ${brl(Number(adicional.preco))}` : "Grátis";
            // The card is a plain container: the name is the main button (its ::after covers the
            // card so a tap anywhere still selects), and the -/+ stepper sits above it as siblings.
            return (
              <div
                key={adicional.id}
                className={cn(
                  "relative text-left border rounded-xl p-3 transition",
                  "has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
                  selected ? "border-primary ring-2 ring-primary/30" : "border-border",
                  adicional.disponivel ? "cursor-pointer" : "opacity-50 cursor-not-allowed bg-muted"
                )}
              >
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={!adicional.disponivel}
                      onClick={() => handleOptionClick(grupo, adicional)}
                      aria-pressed={selected}
                      aria-label={`${adicional.nome}, ${precoTexto}${adicional.disponivel ? "" : ", indisponível"}`}
                      className="block w-full text-left font-semibold leading-tight focus:outline-none after:absolute after:inset-0 after:rounded-xl after:content-[''] disabled:cursor-not-allowed"
                    >
                      {adicional.nome}
                    </button>
                    <div className="text-sm text-muted-foreground mt-0.5" aria-hidden="true">
                      {precoTexto}
                    </div>
                  </div>
                  {adicional.imagem_url && (
                    <div className="h-14 w-14 shrink-0 rounded-md overflow-hidden border bg-muted">
                      <ImgOtimizada
                        src={adicional.imagem_url}
                        largura={84}
                        alt=""
                        className="w-full h-full object-cover"
                        onError={(e) => ((e.currentTarget.parentElement as HTMLDivElement).style.display = "none")}
                      />
                    </div>
                  )}
                  {single && (
                    <span
                      className={cn(
                        "mt-0.5 h-5 w-5 shrink-0 rounded-full border-2 flex items-center justify-center",
                        selected ? "border-primary bg-primary text-primary-foreground" : "border-muted-foreground/40"
                      )}
                      aria-hidden
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  )}
                </div>

                {!single && (
                  <div className="relative z-10 mt-2 flex w-fit items-center gap-2">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      aria-label={`Remover um ${adicional.nome}`}
                      onClick={() => updateAdicionalQuantidade(grupo.id, adicional.id, -1, grupo.max_escolhas, adicional.disponivel)}
                      disabled={!adicional.disponivel || qtdAdicional === 0}
                    >
                      <Minus className="h-3 w-3" />
                    </Button>
                    <span className="w-6 text-center text-sm font-semibold" aria-live="polite" aria-label={`${qtdAdicional} ${adicional.nome}`}>
                      {qtdAdicional}
                    </span>
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-7 w-7"
                      aria-label={`Adicionar mais um ${adicional.nome}`}
                      onClick={() => updateAdicionalQuantidade(grupo.id, adicional.id, 1, grupo.max_escolhas, adicional.disponivel)}
                      disabled={!adicional.disponivel || grupoCheio(grupo.id, grupo.max_escolhas)}
                    >
                      <Plus className="h-3 w-3" />
                    </Button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {grupo.max_escolhas > 1 && (
          <p className="text-xs text-muted-foreground">
            Selecionados: {quantidadeGrupo(grupo.id)}/{grupo.max_escolhas}
          </p>
        )}
      </div>
    );
  };

  const renderObs = () => (
    <div className="space-y-2">
      <Label>Observação</Label>
      <Textarea
        value={obs}
        onChange={(e) => setObs(e.target.value)}
        maxLength={200}
        placeholder="Ex.: sem cebola"
      />
    </div>
  );

  const renderTotais = () => (
    <div className="border rounded-xl p-4 space-y-2">
      {adicionaisSelecionados.map((adicional) => (
        <div key={adicional.adicionalId} className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {adicional.grupoNome}: {adicional.adicionalNome}
            {adicional.quantidade > 1 && ` x${adicional.quantidade}`}
          </span>
          <span>{adicional.precoUnitario > 0 ? `+ ${brl(adicional.precoUnitario * adicional.quantidade)}` : "Grátis"}</span>
        </div>
      ))}
      <div className="border-t pt-2 text-sm flex items-center justify-between">
        <span>Unitário</span>
        <span>{brl(subtotalUnit)}</span>
      </div>
      <div className="text-lg font-bold flex items-center justify-between">
        <span>Total x{qtd}</span>
        <span>{brl(total)}</span>
      </div>
    </div>
  );

  const renderResumo = () =>
    produto && (
      <div className="space-y-4">
        <DialogHeader>
          <DialogTitle className="text-2xl">Confira seu pedido</DialogTitle>
        </DialogHeader>

        <div className="flex items-center gap-3">
          {produto.imagem_url && (
            <div className="h-16 w-16 shrink-0 rounded-lg overflow-hidden border bg-muted">
              <ImgOtimizada src={produto.imagem_url} largura={96} loading="eager" alt={produto.nome} className="w-full h-full object-cover" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="font-semibold leading-tight">{produto.nome}</div>
            <div className="text-sm text-muted-foreground">{brl(precoBase)}</div>
          </div>
        </div>

        <div className="divide-y border rounded-xl">
          {grupos.map((grupo, i) => {
            const escolhidos = adicionaisSelecionados.filter((a) => a.grupoId === grupo.id);
            return (
              <div key={grupo.id} className="flex items-start gap-3 p-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold">{grupo.nome}</div>
                  <div className="text-sm text-muted-foreground">
                    {escolhidos.length
                      ? escolhidos
                          .map((a) => (a.quantidade > 1 ? `${a.adicionalNome} x${a.quantidade}` : a.adicionalNome))
                          .join(", ")
                      : "Nenhum"}
                  </div>
                </div>
                <button
                  type="button"
                  className="text-sm font-semibold text-primary shrink-0"
                  style={color ? { color } : undefined}
                  onClick={() => goTo(i + 1)}
                  aria-label={`Alterar ${grupo.nome}`}
                >
                  Alterar
                </button>
              </div>
            );
          })}
        </div>

        {renderQuantidade()}
        {renderObs()}
        {renderTotais()}
      </div>
    );

  const renderStepHeader = () => (
    <div className="space-y-2">
      <div className="flex gap-1" aria-hidden>
        {Array.from({ length: totalSteps }).map((_, i) => (
          <div
            key={i}
            className={cn("h-1.5 flex-1 rounded-full transition-colors", i <= step ? "bg-primary" : "bg-muted")}
            style={i <= step && color ? { backgroundColor: color } : undefined}
          />
        ))}
      </div>
      <p className="text-xs font-medium text-muted-foreground">
        Etapa {step + 1} de {totalSteps}
        {grupoAtual && produto && ` · ${produto.nome}`}
      </p>
    </div>
  );

  // ---- Footer (stepped) ----
  const renderStepFooter = () => {
    let hint: string | null = null;
    let label: string;
    let action: () => void = () => goTo(step + 1);
    let disabled = false;
    let skip = false;

    if (step === 0) {
      label = "Continuar";
      hint = `A seguir: ${grupos.map((g) => g.nome).join(", ")}`;
    } else if (grupoAtual) {
      const pendente = grupoPendente(grupoAtual);
      const vazio = quantidadeGrupo(grupoAtual.id) === 0;
      if (pendente) {
        disabled = true;
        label = "Próximo";
        const falta = minimoGrupo(grupoAtual) - quantidadeGrupo(grupoAtual.id);
        hint = `Escolha ${falta === 1 ? "1 opção" : `mais ${falta} opções`} para continuar`;
      } else if (vazio) {
        skip = true;
        label = "Pular";
      } else {
        label = "Próximo";
      }
    } else {
      label = `Adicionar ao carrinho - ${brl(total)}`;
      action = handleConfirm;
      disabled = !canConfirm;
      if (!canConfirm) {
        hint = `Complete: ${gruposObrigatoriosPendentes.map((g) => g.nome).join(", ")}`;
      }
    }

    return (
      <div className="border-t p-4 space-y-2">
        {(hint || step !== lastStep) && (
          <div className="flex items-center justify-between text-sm">
            <span className={cn("text-muted-foreground", disabled && "text-destructive")}>{hint}</span>
            {step !== lastStep && <span className="font-bold shrink-0 ml-3">{brl(total)}</span>}
          </div>
        )}
        <div className="flex gap-2">
          {step > 0 && (
            <Button variant="outline" onClick={() => goTo(step - 1)}>
              <ChevronLeft className="w-4 h-4" />
              Voltar
            </Button>
          )}
          <Button
            className={cn("flex-1", !skip && "text-white")}
            variant={skip ? "outline" : "default"}
            style={skip ? undefined : primaryStyle}
            onClick={action}
            disabled={disabled}
          >
            {label}
          </Button>
        </div>
      </div>
    );
  };

  // ---- Render ----
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-2xl p-0 overflow-hidden">
        <div ref={scrollRef} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {useSteps && renderStepHeader()}

          {/* The product never waits for the add-ons; only what depends on them does. */}
          {(!useSteps || step === 0) && renderProduto()}

          {grupoAtual && (
            <>
              <DialogHeader className="sr-only">
                <DialogTitle>{produto?.nome}</DialogTitle>
              </DialogHeader>
              {renderGrupo(grupoAtual, true)}
            </>
          )}
          {useSteps && step === lastStep && renderResumo()}

          {!loading && !useSteps && !fechadoMsg && (
            <>
              {grupos.map((grupo) => renderGrupo(grupo))}
              {produto && renderObs()}
              {renderTotais()}
            </>
          )}
        </div>

        {fechadoMsg ? (
          <div className="border-t p-4 space-y-3">
            <div className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-sm text-red-700">
              <Clock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{fechadoMsg}</span>
            </div>
            <Button className="w-full" variant="outline" onClick={onClose}>
              Entendi
            </Button>
          </div>
        ) : useSteps ? (
          renderStepFooter()
        ) : (
          <div className="border-t p-4 space-y-2">
            {loading && <p className="text-sm text-muted-foreground">Carregando opções...</p>}
            {!canConfirm && (
              <p className="text-xs text-destructive">
                Complete os grupos obrigatórios: {gruposObrigatoriosPendentes.map((g) => g.nome).join(", ")}
              </p>
            )}
            <div className="flex justify-end">
              <Button
                className="text-white"
                style={primaryStyle}
                onClick={handleConfirm}
                disabled={!canConfirm || loading}
              >
                Adicionar ao carrinho - {brl(total)}
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
