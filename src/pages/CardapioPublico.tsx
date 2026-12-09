import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import confetti from "canvas-confetti";
import { supabase } from "@/integrations/supabase/client";
import { ehErroAssinatura } from "@/lib/assinatura";
import { formatScheduleRange, getTodaySchedule, lojaAbertaAgora as isOpenNow, normalizeTimeHHMM } from "@/lib/horarioLoja";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Clock,
  Store,
  Bike,
  UtensilsCrossed,
  Search,
  Flame,
  Target,
  CreditCard,
  Gift,
  Trophy,
  Sparkles,
  QrCode,
  Copy,
  Loader2,
  ArrowLeft,
  Timer,
  ChevronRight,
  X,
} from "lucide-react";
import {
  calcularTaxaEntrega,
  carrinhoBloqueiaFreteGratis,
  categoriasBloqueandoFreteGratis,
  freteGratisBairroResumo,
  freteGratisFaltamEfetivo,
  freteGratisResumo,
} from "@/lib/freteGratis";
import { brl } from "@/lib/format";
import { toast } from "sonner";
import { z } from "zod";
import { cn } from "@/lib/utils";
import type { BairroTaxa, CarrosselSlide, Categoria, Cliente, Configuracao, Cupom, HorarioFuncionamentoDia, Produto, Recompensa, TipoEntrega } from "@/types/db";
import ProdutoCascadeDialog from "@/components/cardapio/ProdutoCascadeDialog";
import { cartTemPromocao, type CartItem } from "@/components/cardapio/cartTypes";
import {
  calculateRewardBenefit,
  type FidelidadeLookupResult,
  isRewardAvailable,
  nextReward,
  normalizePhone,
  rewardProgress,
} from "@/lib/fidelidade";
import { buildWhatsappPedidoDados, sendWhatsapp } from "@/lib/whatsapp";
import { precoEfetivo } from "@/lib/produtos";
import {
  getCarrosselSlides,
  produtosDaPromocao,
  slideIsClickable,
} from "@/lib/carrossel";
import {
  avaliarPromocoes,
  carregarPromocoesAtivas,
  type PromoEffect,
  type Promocao,
} from "@/lib/promocoes";
import { criarPagamentoPix, consultarStatusPagamentoPix, type PagamentoPixStatus } from "@/lib/mercadoPago";
import { ETAPA_VISITA, registrarEtapaCardapio } from "@/lib/visitasCardapio";

type Forma = "dinheiro" | "pix" | "cartao";

type CouponValidationPayload = {
  codigo: string;
  telefone: string | null;
  subtotal: number;
  taxa_entrega: number;
  tipo_entrega: TipoEntrega;
  produto_ids: string[];
  commit: boolean;
  pedido_id?: string;
  cliente_id?: string | null;
};

interface CupomAplicado {
  id: string;
  codigo: string;
  tipo: Cupom["tipo"];
  valor: number | null;
  valor_minimo_pedido: number;
  valor_desconto_aplicado: number;
  taxa_entrega_zerada: boolean;
}

const checkoutSchema = z.object({
  nome: z.string().trim().min(2, "Informe seu nome").max(100),
  telefone: z.string().trim().max(20).refine((value) => {
    const normalized = normalizePhone(value);
    return normalized.length === 0 || normalized.length >= 10;
  }, "Telefone inválido"),
  endereco: z.string().trim().max(200),
  numero: z.string().trim().max(20),
  complemento: z.string().trim().max(80).optional().or(z.literal("")),
  bairro_id: z.string(),
  forma: z.enum(["dinheiro", "pix", "cartao"]),
  troco: z.string().optional(),
});

const DIAS_SEMANA_LABEL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

const normalizeHexColor = (value?: string | null) => {
  if (!value) return "#16a34a";
  const normalized = value.trim();
  return /^#[0-9A-Fa-f]{6}$/.test(normalized) ? normalized : "#16a34a";
};

const hexToRgb = (hex: string) => {
  const normalized = normalizeHexColor(hex).replace("#", "");
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
};

const withAlpha = (hex: string, alpha: number) => {
  const rgb = hexToRgb(hex);
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
};

const encodeKdsItemObservation = (produtoNome: string, observacao?: string | null) => {
  const safeName = produtoNome.replace(/\]/g, "").trim();
  const safeObs = (observacao || "").trim();
  const marker = `[item:${safeName}]`;
  return safeObs ? `${marker} ${safeObs}` : marker;
};

const CHECKOUT_PROFILE_CACHE_KEY = "burgerhub:checkout-profile:v1";

type CachedCheckoutProfile = {
  nome?: string;
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairroId?: string;
  updatedAt: number;
};

const readCheckoutProfileCache = (): Record<string, CachedCheckoutProfile> => {
  try {
    const raw = localStorage.getItem(CHECKOUT_PROFILE_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    return parsed as Record<string, CachedCheckoutProfile>;
  } catch {
    return {};
  }
};

const writeCheckoutProfileCache = (phone: string, data: Omit<CachedCheckoutProfile, "updatedAt">) => {
  if (!phone) return;
  const current = readCheckoutProfileCache();
  current[phone] = { ...data, updatedAt: Date.now() };
  try {
    localStorage.setItem(CHECKOUT_PROFILE_CACHE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage limits/private mode
  }
};

// Cart kept in the browser so a reload or a trip to WhatsApp does not empty it.
// Only ids and choices are stored; prices are re-read from the current menu on restore.
const CART_CACHE_PREFIX = "burgerhub:cart:v1:";
const CART_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

type CachedCartItem = {
  produtoId: string;
  quantidade: number;
  observacao: string;
  adicionais: CartItem["adicionais"];
};

const readCartCache = (storeKey: string): CachedCartItem[] => {
  try {
    const raw = localStorage.getItem(CART_CACHE_PREFIX + storeKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { savedAt?: number; items?: CachedCartItem[] };
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > CART_CACHE_MAX_AGE_MS) return [];
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch {
    return [];
  }
};

const writeCartCache = (storeKey: string, cart: CartItem[]) => {
  try {
    if (cart.length === 0) {
      localStorage.removeItem(CART_CACHE_PREFIX + storeKey);
      return;
    }
    const items: CachedCartItem[] = cart.map((item) => ({
      produtoId: item.produto.id,
      quantidade: item.quantidade,
      observacao: item.observacao,
      adicionais: item.adicionais,
    }));
    localStorage.setItem(CART_CACHE_PREFIX + storeKey, JSON.stringify({ savedAt: Date.now(), items }));
  } catch {
    // Ignore storage limits/private mode
  }
};

/** Lowercase without accents, so "agua" finds "Água". */
const semAcento = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

const normalizeBairroName = (value?: string | null) =>
  (value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

export default function CardapioPublico() {
  const { referencia } = useParams<{ referencia?: string }>();
  
  const [cfg, setCfg] = useState<Configuracao | null>(null);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [produtos, setProdutos] = useState<Produto[]>([]);
  const [recompensas, setRecompensas] = useState<Recompensa[]>([]);
  const [bairros, setBairros] = useState<BairroTaxa[]>([]);
  const [topSellers, setTopSellers] = useState<Set<string>>(new Set());
  // Loja sem assinatura: clientes veem "indisponível"; o dono logado vê a prévia.
  const [situacaoLoja, setSituacaoLoja] = useState<"ativa" | "previa" | "indisponivel">("ativa");
  const [cart, setCart] = useState<CartItem[]>([]);

  const [adicionando, setAdicionando] = useState<Produto | null>(null);
  const [activeCat, setActiveCat] = useState<string>("");
  const [busca, setBusca] = useState("");
  const [bannerIndex, setBannerIndex] = useState(0);
  const [showStickyCats, setShowStickyCats] = useState(false);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [nome, setNome] = useState("");
  const [tel, setTel] = useState("");
  const [endereco, setEndereco] = useState("");
  const [numero, setNumero] = useState("");
  const [complemento, setComplemento] = useState("");
  const [bairroId, setBairroId] = useState("");
  const [forma, setForma] = useState<Forma>("pix");
  const [troco, setTroco] = useState("");
  const [busy, setBusy] = useState(false);
  const [pixDialogOpen, setPixDialogOpen] = useState(false);
  const [pixData, setPixData] = useState<{
    pagamentoId: string;
    qrCode: string;
    qrCodeBase64: string | null;
    expiraEm: string | null;
  } | null>(null);
  const [pixStatus, setPixStatus] = useState<PagamentoPixStatus>("pending");
  const [pixChecking, setPixChecking] = useState(false);
  const [fidelidadeBusy, setFidelidadeBusy] = useState(false);
  const [fidelidadeBusca, setFidelidadeBusca] = useState<FidelidadeLookupResult | null>(null);
  const [telefoneBuscado, setTelefoneBuscado] = useState("");
  const [selectedRewardId, setSelectedRewardId] = useState<string | null>(null);
  const [sucessoNumero, setSucessoNumero] = useState<string | null>(null);
  const [sucessoPedidoId, setSucessoPedidoId] = useState<string | null>(null);
  const [cupomCodigo, setCupomCodigo] = useState("");
  const [cupomBusy, setCupomBusy] = useState(false);
  const [cupomAplicado, setCupomAplicado] = useState<CupomAplicado | null>(null);
  const [promocoesCampanha, setPromocoesCampanha] = useState<Promocao[]>([]);
  const [codigoCampanha, setCodigoCampanha] = useState<string | null>(null);
  const [tipoEntrega, setTipoEntrega] = useState<TipoEntrega>("delivery");
  const [sucessoTipoEntrega, setSucessoTipoEntrega] = useState<TipoEntrega>("delivery");
  const [sucessoTempoRetirada, setSucessoTempoRetirada] = useState<number>(25);

  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const catNavRef = useRef<HTMLDivElement>(null);
  const catTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const produtosInicioRef = useRef<HTMLElement | null>(null);
  const [fidelidadeDialogOpen, setFidelidadeDialogOpen] = useState(false);
  const celebradosRef = useRef<Set<string>>(new Set());
  const hydratedPhoneRef = useRef<string>("");

  useEffect(() => {
    (async () => {
      let cfgQuery = supabase.from("configuracoes").select("*");
      
      if (referencia) {
        cfgQuery = cfgQuery.eq("referencia", referencia);
      }
      
      // First fetch config to get owner_id
      const { data: c } = await cfgQuery.maybeSingle();
      
      if (c) setCfg(c as unknown as Configuracao);
      
      // Then fetch other data filtered by owner_id
      const ownerId = (c as any)?.owner_id;

      if (ownerId) {
        void (async () => {
          const { data: liberada, error } = await (supabase as any).rpc("conta_liberada", { p_owner: ownerId });
          if (error || liberada !== false) return;
          const { data: sessao } = await supabase.auth.getSession();
          setSituacaoLoja(sessao.session?.user.id === ownerId ? "previa" : "indisponivel");
        })();
      }
      
      const [{ data: cat }, { data: prod }, { data: rewards }, { data: b }, { data: itens }] = await Promise.all([
        ownerId
          ? (supabase.from("categorias") as any).select("*").eq("owner_id", ownerId).eq("ativo", true).order("ordem").order("nome")
          : supabase.from("categorias").select("*").eq("ativo", true).order("ordem").order("nome"),
        ownerId
          ? (supabase.from("produtos") as any).select("*").eq("owner_id", ownerId).eq("disponivel", true).order("ordem").order("nome")
          : supabase.from("produtos").select("*").eq("disponivel", true).order("ordem").order("nome"),
        ownerId
          ? (supabase.from("recompensas") as any).select("*").eq("owner_id", ownerId).eq("ativo", true).order("ordem").order("pedidos_necessarios")
          : supabase.from("recompensas").select("*").eq("ativo", true).order("ordem").order("pedidos_necessarios"),
        ownerId
          ? (supabase.from("bairros_taxas") as any).select("*").eq("owner_id", ownerId).eq("ativo", true).order("nome")
          : supabase.from("bairros_taxas").select("*").eq("ativo", true).order("nome"),
        supabase.from("pedido_itens").select("produto_id, quantidade").limit(1000),
      ]);

      const cs = (cat || []) as Categoria[];
      setCategorias(cs);
      setProdutos((prod || []) as Produto[]);
      setRecompensas((rewards || []) as Recompensa[]);
      setBairros((b || []) as BairroTaxa[]);
      if (cs[0]) setActiveCat(cs[0].id);

      if (ownerId) {
        void carregarPromocoesAtivas(String(ownerId)).then(setPromocoesCampanha);
      }

      const counts = new Map<string, number>();
      (itens || []).forEach((i: any) => {
        if (!i.produto_id) return;
        counts.set(i.produto_id, (counts.get(i.produto_id) || 0) + (i.quantidade || 0));
      });
      const top = [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([id]) => id);
      setTopSellers(new Set(top));
    })();
  }, [referencia]);

  const visitaOwnerId = (cfg as (Configuracao & { owner_id?: string | null }) | null)?.owner_id ?? null;

  // Restore the saved cart once the menu is loaded, re-pricing everything from current data.
  const cartRestoredRef = useRef(false);
  useEffect(() => {
    if (cartRestoredRef.current || !visitaOwnerId || produtos.length === 0) return;
    const salvos = readCartCache(visitaOwnerId);
    if (salvos.length === 0) {
      cartRestoredRef.current = true;
      return;
    }

    const porId = new Map(produtos.map((p) => [p.id, p]));
    const adicionalIds = [...new Set(salvos.flatMap((s) => (s.adicionais || []).map((a) => a.adicionalId)))];

    void (async () => {
      let precosAdicionais = new Map<string, number>();
      if (adicionalIds.length > 0) {
        const { data, error } = await supabase.from("adicionais").select("id, preco, disponivel").in("id", adicionalIds);
        if (error) {
          cartRestoredRef.current = true;
          return;
        }
        precosAdicionais = new Map((data || []).filter((a) => a.disponivel).map((a) => [a.id, Number(a.preco)]));
      }

      const restaurados: CartItem[] = [];
      for (const salvo of salvos) {
        const produto = porId.get(salvo.produtoId);
        if (!produto) continue;
        const adicionaisSalvos = salvo.adicionais || [];
        const adicionais = adicionaisSalvos
          .filter((a) => precosAdicionais.has(a.adicionalId))
          .map((a) => ({ ...a, precoUnitario: precosAdicionais.get(a.adicionalId) ?? a.precoUnitario }));
        // A choice that no longer exists would silently change the item: drop it instead.
        if (adicionais.length !== adicionaisSalvos.length) continue;
        const precoBaseUnit = precoEfetivo(produto);
        const precoAdicionaisUnit = adicionais.reduce((sum, a) => sum + a.precoUnitario * a.quantidade, 0);
        restaurados.push({
          id: crypto.randomUUID(),
          produto,
          quantidade: Math.max(1, salvo.quantidade || 1),
          observacao: salvo.observacao || "",
          adicionais,
          precoBaseUnit,
          precoAdicionaisUnit,
          precoUnit: precoBaseUnit + precoAdicionaisUnit,
        });
      }

      cartRestoredRef.current = true;
      if (restaurados.length === 0) writeCartCache(visitaOwnerId, []);
      setCart((prev) => (prev.length > 0 || restaurados.length === 0 ? prev : restaurados));
    })();
  }, [visitaOwnerId, produtos]);

  useEffect(() => {
    if (!cartRestoredRef.current || !visitaOwnerId) return;
    writeCartCache(visitaOwnerId, cart);
  }, [cart, visitaOwnerId]);

  useEffect(() => {
    if (visitaOwnerId) registrarEtapaCardapio(visitaOwnerId, ETAPA_VISITA.abriu);
  }, [visitaOwnerId]);

  useEffect(() => {
    if (visitaOwnerId && cart.length > 0) registrarEtapaCardapio(visitaOwnerId, ETAPA_VISITA.carrinho);
  }, [visitaOwnerId, cart.length]);

  useEffect(() => {
    if (visitaOwnerId && checkoutOpen) registrarEtapaCardapio(visitaOwnerId, ETAPA_VISITA.checkout);
  }, [visitaOwnerId, checkoutOpen]);

  useEffect(() => {
    if (!cfg) return;
    document.title = cfg.seo_titulo || cfg.nome_loja;
    let m = document.querySelector('meta[name="description"]');
    if (!m) {
      m = document.createElement("meta");
      m.setAttribute("name", "description");
      document.head.appendChild(m);
    }
    m.setAttribute("content", cfg.seo_descricao || "");
  }, [cfg]);

  const corStyle = useMemo(() => {
    if (!cfg) return {};
    return {
      ["--brand" as any]: cfg.cor_primaria,
    };
  }, [cfg]);

  const fidelidadeCor = useMemo(() => normalizeHexColor(cfg?.fidelidade_cor), [cfg?.fidelidade_cor]);
  const fidelidadePedidoMinimo = useMemo(() => {
    const parsed = Number(cfg?.fidelidade_pedido_minimo ?? 0);
    return Number.isFinite(parsed) ? Math.max(parsed, 0) : 0;
  }, [cfg?.fidelidade_pedido_minimo]);

  const subtotal = cart.reduce((s, i) => s + i.precoUnit * i.quantidade, 0);
  const totalItens = cart.reduce((s, i) => s + i.quantidade, 0);
  const temPromocaoNoCarrinho = useMemo(() => cartTemPromocao(cart), [cart]);
  const bairroSelecionado = bairros.find((b) => b.id === bairroId) ?? null;
  const taxa = bairroSelecionado?.taxa ?? 0;
  // Exibe retirada quando: a coluna não existe ainda no banco (undefined) OU está explicitamente ativa
  const retiradaAtiva = cfg?.retirada_ativa !== false;
  const tempoEstimadoRetirada = Math.max(Number(cfg?.tempo_estimado_retirada ?? 25), 1);

  const promocoes = useMemo(() => produtos.filter((p) => p.promocao), [produtos]);
  const recompensasOrdenadas = useMemo(
    () => [...recompensas].sort((left, right) => left.ordem - right.ordem || left.pedidos_necessarios - right.pedidos_necessarios),
    [recompensas]
  );
  const buscaAtiva = busca.trim() !== "";
  const produtosFiltrados = useMemo(() => {
    const q = semAcento(busca.trim());
    if (!q) return produtos;
    return produtos.filter((p) => semAcento(p.nome).includes(q) || semAcento(p.descricao || "").includes(q));
  }, [produtos, busca]);

  // Only categories with something to show: no empty "Nenhum item" blocks, in the list or in the tab bar.
  const categoriasVisiveis = useMemo(() => {
    const comProduto = new Set(produtosFiltrados.map((p) => p.categoria_id));
    return categorias.filter((c) => comProduto.has(c.id));
  }, [categorias, produtosFiltrados]);

  // Produtos que o dono marcou como destaque no painel têm prioridade.
  // Sem nenhum marcado, a faixa mostra os mais vendidos (ou as promoções).
  const destaquesDoDono = useMemo(() => produtos.filter((p) => p.destaque), [produtos]);
  const usandoDestaquesDoDono = destaquesDoDono.length > 0;
  const maisPedidos = useMemo(() => {
    if (destaquesDoDono.length) return destaquesDoDono;
    const top = produtos.filter((p) => topSellers.has(p.id));
    return top.length ? top : promocoes.slice(0, 6);
  }, [produtos, topSellers, promocoes, destaquesDoDono]);

  const bannerSlides = useMemo((): CarrosselSlide[] => {
    const configuradas = getCarrosselSlides(cfg);
    if (configuradas.length > 0) return configuradas;

    const fromProdutos: CarrosselSlide[] = [];
    const seen = new Set<string>();

    const pushProduto = (p: Produto) => {
      if (!p.imagem_url || seen.has(p.imagem_url)) return;
      seen.add(p.imagem_url);
      fromProdutos.push({ url: p.imagem_url, produto_id: p.id, promocao_id: null });
    };

    if (cfg?.banner_url && !seen.has(cfg.banner_url)) {
      seen.add(cfg.banner_url);
      fromProdutos.push({ url: cfg.banner_url, produto_id: null, promocao_id: null });
    }
    promocoes.forEach(pushProduto);
    maisPedidos.forEach(pushProduto);

    return fromProdutos.slice(0, 6);
  }, [cfg, promocoes, maisPedidos]);

  const categoriaById = useMemo(() => new Map(categorias.map((c) => [c.id, c])), [categorias]);
  const fidelidadeCliente = fidelidadeBusca?.cliente ?? null;
  const pedidosNoCiclo = fidelidadeCliente?.pontos ?? 0;
  const selectedReward = useMemo(
    () => recompensasOrdenadas.find((reward) => reward.id === selectedRewardId) ?? null,
    [recompensasOrdenadas, selectedRewardId]
  );
  const rewardBenefit = useMemo(
    () => selectedReward ? calculateRewardBenefit(selectedReward, subtotal, produtos) : { desconto: 0, itemGratis: null, descricao: "" },
    [selectedReward, subtotal, produtos]
  );
  const descontoCupom = cupomAplicado?.valor_desconto_aplicado ?? 0;
  const taxaBase = tipoEntrega === "retirada" ? 0 : Number(taxa);
  const bloqueiaFreteGratis = useMemo(
    () => carrinhoBloqueiaFreteGratis(cart, categorias),
    [cart, categorias],
  );
  const categoriasSemFrete = useMemo(
    () => categoriasBloqueandoFreteGratis(cart, categorias),
    [cart, categorias],
  );

  const promocaoAplicada = useMemo((): PromoEffect | null => {
    if (tipoEntrega !== "delivery" || !promocoesCampanha.length || !cart.length) return null;
    const result = avaliarPromocoes(promocoesCampanha, {
      tipoEntrega,
      subtotal,
      taxaEntrega: taxaBase,
      formaPagamento: forma,
      bairro: bairroSelecionado?.nome ?? null,
      itens: cart.map((item) => ({
        produtoId: item.produto.id,
        categoriaId: item.produto.categoria_id,
        nome: item.produto.nome,
        quantidade: item.quantidade,
        precoUnit: item.precoUnit,
      })),
      cliente: {
        id: fidelidadeCliente?.id,
        telefone: normalizePhone(tel) || null,
        totalPedidos: Number(fidelidadeCliente?.total_pedidos ?? 0),
      },
      codigoCupomDigitado: codigoCampanha,
    });
    return result.aplicada;
  }, [
    tipoEntrega,
    promocoesCampanha,
    cart,
    subtotal,
    taxaBase,
    forma,
    bairroSelecionado?.nome,
    fidelidadeCliente?.id,
    fidelidadeCliente?.total_pedidos,
    tel,
    codigoCampanha,
  ]);

  const descontoPromocao = promocaoAplicada?.desconto ?? 0;

  const taxaCalculada = useMemo(
    () => calcularTaxaEntrega({
      tipoEntrega,
      taxaBairro: taxaBase,
      subtotal,
      config: cfg,
      bairro: bairroSelecionado,
      cupomZeraFrete: cupomAplicado?.taxa_entrega_zerada,
      promoZeraFrete: Boolean(promocaoAplicada?.freteGratis),
      promoDescontoFrete: promocaoAplicada && !promocaoAplicada.freteGratis
        ? promocaoAplicada.descontoFrete
        : 0,
      bloqueiaFreteGratis,
    }),
    [
      tipoEntrega,
      taxaBase,
      subtotal,
      cfg,
      bairroSelecionado,
      cupomAplicado?.taxa_entrega_zerada,
      promocaoAplicada?.freteGratis,
      promocaoAplicada?.descontoFrete,
      bloqueiaFreteGratis,
    ],
  );
  const taxaEfetiva = taxaCalculada.taxaEfetiva;
  const freteGratisFalta = freteGratisFaltamEfetivo(subtotal, cfg, bairroSelecionado, bloqueiaFreteGratis);
  const freteGratisTexto = freteGratisResumo(cfg, bairroSelecionado, bloqueiaFreteGratis);
  const total = Math.max(
    subtotal + taxaEfetiva - rewardBenefit.desconto - descontoCupom - descontoPromocao,
    subtotal > 0 ? 0.01 : 0,
  );
  const recompensasDisponiveis = useMemo(() => {
    if (!fidelidadeCliente) return [] as Recompensa[];
    return recompensasOrdenadas.filter((reward) => isRewardAvailable(reward, pedidosNoCiclo));
  }, [fidelidadeCliente, pedidosNoCiclo, recompensasOrdenadas]);
  const proximaRecompensa = useMemo(() => {
    if (!fidelidadeCliente) return recompensasOrdenadas[0] ?? null;
    return nextReward(recompensasOrdenadas, pedidosNoCiclo);
  }, [fidelidadeCliente, pedidosNoCiclo, recompensasOrdenadas]);

  const normalize = (value: string) =>
    value
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");

  const isHamburger = (produto: Produto | null) => {
    if (!produto) return false;
    const categoria = produto.categoria_id ? categoriaById.get(produto.categoria_id) : null;
    const categoriaNome = normalize(categoria?.nome || "");
    const produtoNome = normalize(produto.nome || "");
    return (
      categoriaNome.includes("lanche") ||
      categoriaNome.includes("hamburg") ||
      categoriaNome.includes("burger") ||
      produtoNome.includes("hamburg") ||
      produtoNome.includes("burger")
    );
  };

  const openAdd = (p: Produto) => setAdicionando(p);
  const removeItem = (idx: number) => setCart((prev) => prev.filter((_, i) => i !== idx));
  const updateQty = (idx: number, delta: number) =>
    setCart((prev) => prev.map((it, i) => (i === idx ? { ...it, quantidade: Math.max(1, it.quantidade + delta) } : it)));

  const makeCartItem = (produto: Produto, quantidade = 1): CartItem => {
    const precoBaseUnit = precoEfetivo(produto);
    return {
      id: crypto.randomUUID(),
      produto,
      quantidade: Math.max(1, quantidade),
      observacao: "",
      adicionais: [],
      precoBaseUnit,
      precoAdicionaisUnit: 0,
      precoUnit: precoBaseUnit,
    };
  };

  const handleBannerClick = (slide: CarrosselSlide) => {
    if (!slideIsClickable(slide)) return;
    if (!cfg?.ativo || !isOpenNow(cfg)) {
      toast.error("A loja está fechada no momento");
      return;
    }

    if (slide.promocao_id) {
      const promo = promocoesCampanha.find((p) => p.id === slide.promocao_id);
      if (!promo) {
        toast.error("Promoção indisponível no momento");
        return;
      }
      const needs = produtosDaPromocao(promo);
      if (needs.length === 0) {
        toast.error("Esta promoção não tem produtos para adicionar. Vincule um produto na imagem.");
        return;
      }
      if (needs.length === 1) {
        const produto = produtos.find((p) => p.id === needs[0].produtoId);
        if (!produto) {
          toast.error("Produto da promoção não encontrado");
          return;
        }
        openAdd(produto);
        return;
      }

      const items: CartItem[] = [];
      for (const need of needs) {
        const produto = produtos.find((p) => p.id === need.produtoId);
        if (!produto) {
          toast.error("Um ou mais produtos da promoção estão indisponíveis");
          return;
        }
        items.push(makeCartItem(produto, need.qtd));
      }
      setCart((prev) => [...prev, ...items]);
      toast.success(`${promo.nome} adicionado ao carrinho`);
      return;
    }

    if (slide.produto_id) {
      const produto = produtos.find((p) => p.id === slide.produto_id);
      if (!produto) {
        toast.error("Produto indisponível");
        return;
      }
      openAdd(produto);
    }
  };

  useEffect(() => {
    const currentPhone = normalizePhone(tel);
    if (!telefoneBuscado || currentPhone === telefoneBuscado) return;
    setFidelidadeBusca(null);
    setTelefoneBuscado("");
    setSelectedRewardId(null);
  }, [tel, telefoneBuscado]);

  useEffect(() => {
    if (!selectedReward || !fidelidadeCliente) return;
    if (!isRewardAvailable(selectedReward, pedidosNoCiclo)) {
      setSelectedRewardId(null);
    }
  }, [selectedReward, fidelidadeCliente, pedidosNoCiclo]);

  useEffect(() => {
    setCupomAplicado(null);
    setCupomCodigo("");
    setCodigoCampanha(null);
  }, [subtotal, bairroId, tel, tipoEntrega]);

  // Evita Select com value órfão (bairro desativado/removido) — crash conhecido do Radix.
  useEffect(() => {
    if (!bairroId || !bairros.length) return;
    if (!bairros.some((b) => b.id === bairroId)) setBairroId("");
  }, [bairroId, bairros]);

  useEffect(() => {
    const phone = normalizePhone(tel);
    const ownerId = (cfg as Configuracao & { owner_id?: string | null } | null)?.owner_id ?? null;
    if (phone.length < 10 || hydratedPhoneRef.current === phone || !ownerId) return;

    hydratedPhoneRef.current = phone;

    const cached = readCheckoutProfileCache()[phone];
    if (cached) {
      if (!nome.trim() && cached.nome) setNome(cached.nome);
      if (!endereco.trim() && cached.endereco) setEndereco(cached.endereco);
      if (!numero.trim() && cached.numero) setNumero(cached.numero);
      if (!complemento.trim() && cached.complemento) setComplemento(cached.complemento);
      if (!bairroId && cached.bairroId && bairros.some((b) => b.id === cached.bairroId)) {
        setBairroId(cached.bairroId);
      }
    }

    void (async () => {
      const { data, error } = await (supabase as any).rpc("get_cliente_fidelidade", {
        p_owner_id: ownerId,
        p_telefone: phone,
      });

      if (error) return;

      const payload = (data || { cliente: null, resgates_pendentes: [] }) as FidelidadeLookupResult;
      const cliente = payload.cliente;
      if (!cliente) return;

      if (!nome.trim() && cliente.nome) {
        setNome(String(cliente.nome));
      }
      if (!endereco.trim() && cliente.endereco) {
        setEndereco(String(cliente.endereco));
      }
      if (!numero.trim() && cliente.numero) {
        setNumero(String(cliente.numero));
      }
      if (!complemento.trim() && cliente.complemento) {
        setComplemento(String(cliente.complemento));
      }
      if (!bairroId && cliente.bairro) {
        const bairro = bairros.find((item) => normalizeBairroName(item.nome) === normalizeBairroName(cliente.bairro));
        if (bairro?.id) setBairroId(bairro.id);
      }
    })();
  }, [tel, bairros, nome, endereco, numero, complemento, bairroId, cfg]);

  useEffect(() => {
    if (cfg?.retirada_ativa === false && tipoEntrega === "retirada") {
      setTipoEntrega("delivery");
    }
  }, [cfg?.retirada_ativa, tipoEntrega]);

  const validarCupom = async (payload: CouponValidationPayload) => {
    const edgeResult = await supabase.functions.invoke("cupons-validar", {
      body: payload,
    });

    if (edgeResult.data && !edgeResult.error) {
      return edgeResult.data as {
        cupom: { id: string; codigo: string; tipo: Cupom["tipo"]; valor: number | null; valor_minimo_pedido: number };
        valor_desconto_aplicado: number;
        taxa_entrega_zerada: boolean;
      };
    }

    const backendMessage =
      (edgeResult.data && typeof edgeResult.data === "object" && "error" in edgeResult.data
        ? String((edgeResult.data as { error?: unknown }).error || "")
        : "").trim();
    const errorMessage = edgeResult.error?.message || "";
    const functionUnavailable = /failed to send a request|failed to fetch|fetch failed|non-2xx/i.test(errorMessage);

    if (backendMessage && !functionUnavailable) {
      throw new Error(backendMessage);
    }

    if (!functionUnavailable) {
      throw new Error(backendMessage || errorMessage || "Cupom inválido ou inexistente");
    }

    const { data: rpcData, error: rpcError } = await (supabase as any).rpc("aplicar_cupom_checkout", {
      p_codigo: payload.codigo,
      p_telefone_cliente: payload.telefone,
      p_subtotal: payload.subtotal,
      p_taxa_entrega: payload.taxa_entrega,
      p_commit: payload.commit,
      p_pedido_id: payload.pedido_id ?? null,
      p_cliente_id: payload.cliente_id ?? null,
      p_produto_ids: payload.produto_ids,
    });
    if (rpcError) {
      const rpcBackendMessage = rpcError.message || "";
      throw new Error(rpcBackendMessage || "Cupom inválido ou inexistente");
    }

    return rpcData as unknown as {
      cupom: { id: string; codigo: string; tipo: Cupom["tipo"]; valor: number | null; valor_minimo_pedido: number };
      valor_desconto_aplicado: number;
      taxa_entrega_zerada: boolean;
    };
  };

  const applyCoupon = async () => {
    const codigo = cupomCodigo.trim().toUpperCase();

    if (!codigo) {
      return toast.error("Informe o código do cupom");
    }

    if (temPromocaoNoCarrinho) {
      return toast.error("Não é possível usar cupom com produtos em promoção");
    }

    setCupomBusy(true);

    try {
      const payload = await validarCupom({
        codigo,
        telefone: normalizePhone(tel) || null,
        subtotal,
        taxa_entrega: taxaBase,
        tipo_entrega: tipoEntrega,
        produto_ids: cart.map((item) => item.produto.id),
        commit: false,
      });

      if (!payload?.cupom) {
        throw new Error("Cupom inválido ou inexistente");
      }

      setCodigoCampanha(null);
      setCupomAplicado({
        id: payload.cupom.id,
        codigo: payload.cupom.codigo,
        tipo: payload.cupom.tipo,
        valor: payload.cupom.valor,
        valor_minimo_pedido: payload.cupom.valor_minimo_pedido,
        valor_desconto_aplicado: Number(payload.valor_desconto_aplicado || 0),
        taxa_entrega_zerada: !!payload.taxa_entrega_zerada,
      });
      setCupomCodigo(payload.cupom.codigo);
      toast.success(`Cupom aplicado ✅ ${payload.cupom.codigo}`);
      return;
    } catch (error) {
      // Fallback: código de campanha do módulo de promoções
      if (tipoEntrega === "delivery") {
        const campanha = promocoesCampanha.find(
          (p) => p.necessita_cupom && (p.codigo_cupom || "").toUpperCase() === codigo,
        );
        if (campanha) {
          const trial = avaliarPromocoes(promocoesCampanha, {
            tipoEntrega,
            subtotal,
            taxaEntrega: taxaBase,
            formaPagamento: forma,
            bairro: bairroSelecionado?.nome ?? null,
            itens: cart.map((item) => ({
              produtoId: item.produto.id,
              categoriaId: item.produto.categoria_id,
              nome: item.produto.nome,
              quantidade: item.quantidade,
              precoUnit: item.precoUnit,
            })),
            cliente: {
              id: fidelidadeCliente?.id,
              telefone: normalizePhone(tel) || null,
              totalPedidos: Number(fidelidadeCliente?.total_pedidos ?? 0),
            },
            codigoCupomDigitado: codigo,
          });

          if (trial.aplicada?.promocaoId === campanha.id) {
            setCupomAplicado(null);
            setCodigoCampanha(codigo);
            setCupomCodigo(codigo);
            toast.success(`Promoção aplicada ✅ ${campanha.nome}`);
            return;
          }
        }
      }

      return toast.error(error instanceof Error ? error.message : "Erro ao validar cupom");
    } finally {
      setCupomBusy(false);
    }
  };

  const removeCoupon = () => {
    setCupomAplicado(null);
    setCodigoCampanha(null);
    setCupomCodigo("");
    toast.message("Cupom removido");
  };

  const buscarClienteFidelidade = async () => {
    const telefoneNormalizado = normalizePhone(tel);
    const ownerId = (cfg as Configuracao & { owner_id?: string | null } | null)?.owner_id ?? null;

    if (!ownerId) {
      return toast.error("Não foi possível identificar a loja para consultar fidelidade");
    }

    if (telefoneNormalizado.length < 10) {
      return toast.error("Informe um telefone válido para consultar suas recompensas");
    }

    setFidelidadeBusy(true);
    const { data, error } = await (supabase as any).rpc("get_cliente_fidelidade", {
      p_owner_id: ownerId,
      p_telefone: telefoneNormalizado,
    });
    setFidelidadeBusy(false);

    if (error) {
      return toast.error(error.message);
    }

    const payload = (data || { cliente: null, resgates_pendentes: [] }) as unknown as FidelidadeLookupResult;
    setTelefoneBuscado(telefoneNormalizado);
    setFidelidadeBusca(payload);
    setSelectedRewardId(null);

    if (payload.cliente) {
      setNome((current) => current.trim() || payload.cliente?.nome || "");
      const pontosCliente = Number(payload.cliente.pontos || 0);
      const temDireito = recompensasOrdenadas.some((reward) => isRewardAvailable(reward, pontosCliente));
      if (temDireito && !celebradosRef.current.has(telefoneNormalizado)) {
        celebradosRef.current.add(telefoneNormalizado);
        void confetti({
          particleCount: 140,
          spread: 80,
          origin: { y: 0.65 },
          colors: ["#f59e0b", "#fbbf24", "#fde68a", "#f97316"],
        });
      }
      return toast.success(`Ola, ${payload.cliente.nome}! Programa de fidelidade carregado.`);
    }

    toast.message("Telefone ainda não cadastrado", {
      description: "Finalize o pedido para criar seu cadastro automaticamente.",
    });
  };

  const openFidelidadeDialog = () => {
    setFidelidadeDialogOpen(true);
  };

  const renderFidelidadeBox = (compact = false) => {
    if (!cfg?.fidelidade_ativa) return null;

    const telefoneIdentificado = telefoneBuscado.length >= 10;
    const mostrarCatalogoRecompensas = !!fidelidadeCliente || telefoneIdentificado;

    const titulo = fidelidadeCliente
      ? `Ola, ${fidelidadeCliente.nome}! Voce tem ${pedidosNoCiclo} pedido(s) no ciclo atual e ${recompensasDisponiveis.length} recompensa(s) disponivel(is).`
      : "Informe seu telefone para ver quantos pedidos já acumulou e quais recompensas estão liberadas.";

    return (
      <section
        className={cn(
          "relative overflow-hidden rounded-[30px] border shadow-[0_24px_46px_-34px_rgba(6,95,70,0.45)]",
          compact ? "p-4" : "p-5 sm:p-6"
        )}
        style={{
          borderColor: withAlpha(fidelidadeCor, 0.45),
          backgroundImage: `linear-gradient(135deg, ${withAlpha(fidelidadeCor, 0.12)}, ${withAlpha(fidelidadeCor, 0.2)})`,
        }}
      >
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -right-16 -top-20 h-52 w-52 rounded-full bg-white/35 blur-2xl" />
          <div className="absolute -left-12 bottom-0 h-36 w-36 rounded-full blur-xl" style={{ background: withAlpha(fidelidadeCor, 0.3) }} />
        </div>

        <div className="relative z-10 flex flex-col gap-4">
          <div
            className="rounded-3xl border bg-white/55 p-4 backdrop-blur-sm sm:p-5"
            style={{ borderColor: withAlpha(fidelidadeCor, 0.38) }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div
                  className="inline-flex items-center gap-2 rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.22em]"
                  style={{
                    background: withAlpha(fidelidadeCor, 0.2),
                    color: withAlpha(fidelidadeCor, 0.95),
                  }}
                >
                  <Trophy className="h-3.5 w-3.5" /> Fidelidade Easy Food Hub
                </div>
                <h3 className={cn("font-bold tracking-tight text-zinc-900", compact ? "text-xl" : "text-3xl")}>Suas recompensas 🎁</h3>
                <p className="max-w-2xl text-sm" style={{ color: withAlpha(fidelidadeCor, 0.9) }}>{cfg.fidelidade_texto || "A cada 10 pedidos, ganhe uma recompensa!"}</p>
                {fidelidadePedidoMinimo > 0 && (
                  <p className="max-w-2xl text-xs text-zinc-700">
                    Contam na fidelidade apenas pedidos a partir de {brl(fidelidadePedidoMinimo)}.
                  </p>
                )}
              </div>
              {proximaRecompensa && fidelidadeCliente && (
                <div className="min-w-[230px] rounded-2xl border bg-zinc-950 px-4 py-3 text-white" style={{ borderColor: withAlpha(fidelidadeCor, 0.42) }}>
                  <div className="text-[11px] uppercase tracking-[0.22em]" style={{ color: withAlpha(fidelidadeCor, 0.75) }}>Proxima meta</div>
                  <div className="mt-1 font-semibold">{proximaRecompensa.nome}</div>
                  <div className="mt-2 text-xs text-zinc-300">
                    Faltam {rewardProgress(proximaRecompensa, pedidosNoCiclo).faltam} pedido(s)
                  </div>
                  <Progress
                    value={rewardProgress(proximaRecompensa, pedidosNoCiclo).percentual}
                    className="mt-2 h-2.5 bg-zinc-800"
                  />
                </div>
              )}
            </div>
          </div>

          <div className={cn("grid gap-3", compact ? "md:grid-cols-[1fr_auto]" : "md:grid-cols-[1fr_auto] md:items-end")}>
            <div className="space-y-2">
              <Label>Seu telefone</Label>
              <Input
                value={tel}
                onChange={(event) => setTel(event.target.value)}
                maxLength={20}
                placeholder="(11) 99999-9999"
                className="bg-white/90"
                style={{ borderColor: withAlpha(fidelidadeCor, 0.45) }}
              />
            </div>
            <Button type="button" onClick={buscarClienteFidelidade} disabled={fidelidadeBusy} className="text-white shadow-md">
              {fidelidadeBusy ? "Buscando..." : "Buscar"}
            </Button>
          </div>

          <div className="rounded-2xl border bg-white/85 p-4 text-sm text-zinc-700" style={{ borderColor: withAlpha(fidelidadeCor, 0.28) }}>
            {titulo}
          </div>

          {!fidelidadeCliente && normalizePhone(tel).length >= 10 && telefoneBuscado === normalizePhone(tel) && (
            <div className="space-y-2 rounded-2xl border border-dashed bg-white/70 p-4" style={{ borderColor: withAlpha(fidelidadeCor, 0.45) }}>
              <Label>Seu nome para cadastro automatico</Label>
              <Input
                value={nome}
                onChange={(event) => setNome(event.target.value)}
                maxLength={100}
                placeholder="Como devemos te chamar?"
                className="bg-white"
                style={{ borderColor: withAlpha(fidelidadeCor, 0.45) }}
              />
              <p className="text-xs text-zinc-500">Se este telefone ainda não existir, o cadastro será criado ao confirmar o pedido.</p>
            </div>
          )}

          {!mostrarCatalogoRecompensas ? (
            <div
              className="loyalty-shimmer rounded-3xl border bg-white/50 p-5 text-sm"
              style={{ borderColor: withAlpha(fidelidadeCor, 0.45), color: withAlpha(fidelidadeCor, 0.9) }}
            >
              Digite seu telefone e toque em Buscar para desbloquear suas metas e recompensas.
            </div>
          ) : (
            <div className={cn("grid gap-3", compact ? "grid-cols-1" : "md:grid-cols-2") }>
              {recompensasOrdenadas.map((reward) => {
                const disponivel = fidelidadeCliente ? isRewardAvailable(reward, pedidosNoCiclo) : false;
                const progresso = rewardProgress(reward, pedidosNoCiclo);
                const selecionado = selectedRewardId === reward.id;

                return (
                  <button
                    key={reward.id}
                    type="button"
                    disabled={!disponivel}
                    onClick={() => setSelectedRewardId((current) => current === reward.id ? null : reward.id)}
                    className={cn(
                      "rounded-3xl border p-4 text-left transition-all duration-300",
                      disponivel
                        ? selecionado
                          ? "bg-white shadow-xl ring-2"
                          : "bg-white/90 hover:-translate-y-0.5 hover:shadow-md"
                        : "bg-white/60"
                    )}
                    style={{
                      borderColor: disponivel
                        ? selecionado
                          ? withAlpha(fidelidadeCor, 0.65)
                          : withAlpha(fidelidadeCor, 0.3)
                        : withAlpha(fidelidadeCor, 0.2),
                      boxShadow: selecionado ? `0 0 0 1px ${withAlpha(fidelidadeCor, 0.35)}` : undefined,
                    }}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2">
                          <span
                            className="inline-flex h-10 w-10 items-center justify-center rounded-2xl"
                            style={{ background: withAlpha(fidelidadeCor, 0.16), color: withAlpha(fidelidadeCor, 0.9) }}
                          >
                            <Gift className="h-4 w-4" />
                          </span>
                          <div>
                            <div className="font-semibold text-zinc-900">{reward.nome}</div>
                            <div className="text-xs text-zinc-500">{reward.descricao || "Benefício disponível no seu próximo pedido"}</div>
                          </div>
                        </div>
                      </div>
                      <Badge
                        className={cn(disponivel ? "bg-zinc-100" : "bg-zinc-100 text-zinc-700") }
                        style={disponivel ? { background: withAlpha(fidelidadeCor, 0.15), color: withAlpha(fidelidadeCor, 0.95) } : undefined}
                      >
                        {disponivel ? "Disponível ✅" : `${progresso.atual} de ${reward.pedidos_necessarios}`}
                      </Badge>
                    </div>

                    {!disponivel && (
                      <div className="mt-4 space-y-2">
                        <Progress value={progresso.percentual} className="h-2.5" style={{ background: withAlpha(fidelidadeCor, 0.15) }} />
                        <p className="text-xs text-zinc-600">{progresso.atual} de {reward.pedidos_necessarios} pedidos — faltam {progresso.faltam}!</p>
                      </div>
                    )}

                    {disponivel && (
                      <p className="mt-4 text-xs text-zinc-600">Selecione para aplicar neste pedido. Apenas uma recompensa pode ser usada por vez.</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {selectedReward && (
            <div className="rounded-3xl border bg-zinc-950 px-4 py-4 text-white shadow-xl" style={{ borderColor: withAlpha(fidelidadeCor, 0.62) }}>
              <div className="flex items-center gap-2 text-sm uppercase tracking-[0.2em]" style={{ color: withAlpha(fidelidadeCor, 0.75) }}>
                <Sparkles className="h-4 w-4" /> Recompensa selecionada
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-lg font-semibold">{selectedReward.nome}</div>
                  <div className="text-sm text-zinc-300">{rewardBenefit.descricao}</div>
                </div>
                {rewardBenefit.desconto > 0 && (
                  <Badge style={{ background: withAlpha(fidelidadeCor, 0.16), color: withAlpha(fidelidadeCor, 0.95) }}>-{brl(rewardBenefit.desconto)} no total</Badge>
                )}
                {rewardBenefit.itemGratis && (
                  <Badge style={{ background: withAlpha(fidelidadeCor, 0.16), color: withAlpha(fidelidadeCor, 0.95) }}>Item gratis: {rewardBenefit.itemGratis.nome}</Badge>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    );
  };

  const scrollToCat = (id: string) => {
    setActiveCat(id);
    const el = sectionRefs.current[id];
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - 130;
    window.scrollTo({ top, behavior: "smooth" });
  };

  useEffect(() => {
    if (bannerSlides.length <= 1) return;

    const timer = window.setInterval(() => {
      setBannerIndex((prev) => (prev + 1) % bannerSlides.length);
    }, 3500);

    return () => window.clearInterval(timer);
  }, [bannerSlides.length]);

  useEffect(() => {
    if (bannerSlides.length === 0) {
      setBannerIndex(0);
      return;
    }

    if (bannerIndex >= bannerSlides.length) {
      setBannerIndex(0);
    }
  }, [bannerIndex, bannerSlides.length]);

  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const target = produtosInicioRef.current;
      if (target) setShowStickyCats(window.scrollY >= target.offsetTop - 120);

      // Scroll spy: the active tab is the last section whose top has passed under the sticky bar.
      if (categoriasVisiveis.length === 0) return;
      const noFim = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4;
      let atual = categoriasVisiveis[0].id;
      if (noFim) {
        atual = categoriasVisiveis[categoriasVisiveis.length - 1].id;
      } else {
        for (const c of categoriasVisiveis) {
          const el = sectionRefs.current[c.id];
          if (el && el.getBoundingClientRect().top <= 140) atual = c.id;
        }
      }
      setActiveCat(atual);
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [categoriasVisiveis]);

  // Keep the active tab visible in the horizontally scrolling bar.
  useEffect(() => {
    const nav = catNavRef.current;
    const tab = catTabRefs.current[activeCat];
    if (!nav || !tab) return;
    const navRect = nav.getBoundingClientRect();
    const tabRect = tab.getBoundingClientRect();
    const left = nav.scrollLeft + (tabRect.left - navRect.left) - nav.clientWidth / 2 + tabRect.width / 2;
    nav.scrollTo({ left, behavior: "smooth" });
  }, [activeCat]);

  const resetCheckoutAfterSuccess = (pedidoId: string) => {
    if (visitaOwnerId) registrarEtapaCardapio(visitaOwnerId, ETAPA_VISITA.pedido);
    if (tipoEntrega === "delivery") {
      writeCheckoutProfileCache(normalizePhone(tel), {
        nome: nome.trim(),
        endereco: endereco.trim(),
        numero: numero.trim(),
        complemento: complemento.trim(),
        bairroId,
      });
    }

    setSucessoTipoEntrega(tipoEntrega);
    setSucessoTempoRetirada(tempoEstimadoRetirada);
    setSucessoPedidoId(pedidoId);
    setSucessoNumero(pedidoId.slice(0, 8).toUpperCase());
    setCart([]);
    setCheckoutOpen(false);
    setPixDialogOpen(false);
    setPixData(null);
    setPixStatus("pending");
    setNome("");
    setTel("");
    setEndereco("");
    setNumero("");
    setComplemento("");
    setBairroId("");
    setForma("pix");
    setTroco("");
    setTipoEntrega("delivery");
    setSelectedRewardId(null);
    setFidelidadeBusca(null);
    setTelefoneBuscado("");
    setCupomAplicado(null);
    setCupomCodigo("");
    setCodigoCampanha(null);
  };

  const verificarPagamentoPix = async () => {
    if (!pixData) return;

    if (pixData.expiraEm && new Date(pixData.expiraEm).getTime() < Date.now()) {
      setPixStatus("expired");
      return;
    }

    try {
      const result = await consultarStatusPagamentoPix(pixData.pagamentoId);
      if (result.status === "approved" && result.pedido_id) {
        setPixStatus("approved");
        resetCheckoutAfterSuccess(result.pedido_id);
        return;
      }
      if (result.status === "rejected" || result.status === "cancelled" || result.status === "expired") {
        setPixStatus(result.status);
      }
    } catch {
      // Erros transitorios de polling nao devem interromper a espera do pagamento.
    }
  };

  useEffect(() => {
    if (!pixDialogOpen || !pixData || pixStatus !== "pending") return;

    void verificarPagamentoPix();
    const interval = window.setInterval(() => void verificarPagamentoPix(), 3000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pixDialogOpen, pixData?.pagamentoId, pixStatus]);

  const fazerPedido = async () => {
    const parsed = checkoutSchema.safeParse({
      nome,
      telefone: tel,
      endereco,
      numero,
      complemento,
      bairro_id: bairroId,
      forma,
      troco,
    });
    if (!parsed.success) return toast.error(parsed.error.errors[0].message);
    if (!cart.length) return toast.error("Carrinho vazio");

    if (cupomAplicado && temPromocaoNoCarrinho) {
      return toast.error("Não é possível usar cupom com produtos em promoção");
    }

    if (tipoEntrega === "retirada" && cfg?.retirada_ativa === false) {
      return toast.error("A retirada no balcão está desativada no momento");
    }

    if (!nome.trim()) return toast.error("Informe seu nome");
    if (normalizePhone(tel).length < 10) return toast.error("Informe um telefone válido");

    if (tipoEntrega === "delivery") {
      if (!endereco.trim() || endereco.trim().length < 3) return toast.error("Informe o endereço");
      if (!numero.trim()) return toast.error("Informe o número");
      if (!bairroId) return toast.error("Selecione o bairro");
    }

    if (selectedReward && !fidelidadeCliente) {
      return toast.error("Busque seu telefone para aplicar uma recompensa");
    }

    const bairro = tipoEntrega === "delivery"
      ? bairros.find((b) => b.id === bairroId)
      : null;
    if (tipoEntrega === "delivery" && !bairro) return toast.error("Selecione o bairro");

    const descontoFidelidade = rewardBenefit.desconto;
    const itemGratis = rewardBenefit.itemGratis;
    const descontoCupomAplicado = cupomAplicado?.valor_desconto_aplicado ?? 0;
    const descontoPromoAplicado = tipoEntrega === "delivery" ? (promocaoAplicada?.desconto ?? 0) : 0;
    const taxaEntregaFinal = calcularTaxaEntrega({
      tipoEntrega,
      taxaBairro: Number(bairro?.taxa || 0),
      subtotal,
      config: cfg,
      bairro: bairro ?? null,
      cupomZeraFrete: cupomAplicado?.taxa_entrega_zerada,
      promoZeraFrete: Boolean(promocaoAplicada?.freteGratis) && tipoEntrega === "delivery",
      promoDescontoFrete:
        tipoEntrega === "delivery" && promocaoAplicada && !promocaoAplicada.freteGratis
          ? promocaoAplicada.descontoFrete
          : 0,
      bloqueiaFreteGratis: carrinhoBloqueiaFreteGratis(cart, categorias),
    }).taxaEfetiva;
    const totalFinal = Math.max(
      subtotal + taxaEntregaFinal - descontoFidelidade - descontoCupomAplicado - descontoPromoAplicado,
      subtotal > 0 ? 0.01 : 0,
    );
    const trocoVal = forma === "dinheiro" && troco ? Number(troco.replace(",", ".")) : null;
    const ownerId = (cfg as Configuracao & { owner_id?: string | null }).owner_id;

    if (!ownerId) {
      return toast.error("Erro ao identificar a loja. Recarregue a página e tente novamente.");
    }

    const itensPayload = cart.map((item) => ({
      // Compatibilidade com versões antigas/novas da RPC
      produto_id: item.produto.id,
      produtoId: item.produto.id,
      quantidade: item.quantidade,
      preco_unitario: item.precoUnit,
      precoUnitario: item.precoUnit,
      observacao: encodeKdsItemObservation(item.produto.nome, item.observacao),
      adicionais: item.adicionais.map((adicional) => ({
        adicional_id: adicional.adicionalId,
        adicionalId: adicional.adicionalId,
        quantidade: adicional.quantidade,
        preco_unitario: adicional.precoUnitario,
        precoUnitario: adicional.precoUnitario,
      })),
    }));

    if (itemGratis) {
      itensPayload.push({
        produto_id: itemGratis.id,
        produtoId: itemGratis.id,
        quantidade: 1,
        preco_unitario: 0,
        precoUnitario: 0,
        observacao: encodeKdsItemObservation(
          itemGratis.nome,
          `Recompensa fidelidade: ${selectedReward?.nome || itemGratis.nome}`
        ),
        adicionais: [],
      });
    }

    if (tipoEntrega === "delivery" && promocaoAplicada?.itensBonus?.length) {
      for (const bonus of promocaoAplicada.itensBonus) {
        const produtoBonus = produtos.find((p) => p.id === bonus.produtoId);
        if (!produtoBonus) continue;
        itensPayload.push({
          produto_id: produtoBonus.id,
          produtoId: produtoBonus.id,
          quantidade: Math.max(1, bonus.quantidade),
          preco_unitario: 0,
          precoUnitario: 0,
          observacao: encodeKdsItemObservation(
            produtoBonus.nome,
            `Brinde promoção: ${promocaoAplicada.nome}`,
          ),
          adicionais: [],
        });
      }
    }

    const rpcArgs = {
      p_owner_id: ownerId,
      p_tipo_entrega: tipoEntrega,
      p_cliente_nome: nome.trim(),
      p_cliente_telefone: tel.trim(),
      p_endereco: tipoEntrega === "delivery" ? endereco : "Retirada no balcão",
      p_numero: tipoEntrega === "delivery" ? numero : null,
      p_complemento: tipoEntrega === "delivery" ? (complemento || null) : null,
      p_bairro: tipoEntrega === "delivery" ? (bairro?.nome || null) : null,
      p_taxa_entrega: taxaEntregaFinal,
      p_forma_pagamento: forma,
      p_troco_para: trocoVal,
      p_subtotal: subtotal,
      p_desconto: descontoFidelidade,
      p_total: totalFinal,
      p_cupom_id: cupomAplicado?.id ?? null,
      p_valor_desconto: descontoCupomAplicado,
      p_cliente_id: fidelidadeCliente?.id ?? null,
      p_selected_reward_id: selectedReward?.id ?? null,
      p_items: itensPayload,
      p_promocao_id: tipoEntrega === "delivery" ? (promocaoAplicada?.promocaoId ?? null) : null,
      p_valor_desconto_promocao: descontoPromoAplicado,
      p_pontos_extra_promocao: tipoEntrega === "delivery" ? (promocaoAplicada?.pontosExtra ?? 0) : 0,
      p_promocao_meta: promocaoAplicada?.meta ?? {},
      p_promo_zera_frete: Boolean(promocaoAplicada?.freteGratis) && tipoEntrega === "delivery",
    };

    setBusy(true);

    if (forma === "pix" && (cfg as Configuracao & { pix_online_ativo?: boolean })?.pix_online_ativo) {
      const pagamento = await criarPagamentoPix({
        owner_id: ownerId,
        valor: totalFinal,
        cliente_nome: nome.trim(),
        cliente_telefone: tel.trim(),
        order_payload: rpcArgs,
      });

      if (pagamento.error) {
        setBusy(false);
        return toast.error(pagamento.error);
      }

      if (!pagamento.fallback && pagamento.pagamento_id && pagamento.qr_code) {
        setBusy(false);
        setPixData({
          pagamentoId: pagamento.pagamento_id,
          qrCode: pagamento.qr_code,
          qrCodeBase64: pagamento.qr_code_base64 ?? null,
          expiraEm: pagamento.expira_em ?? null,
        });
        setPixStatus("pending");
        setCheckoutOpen(false);
        setPixDialogOpen(true);
        return;
      }
      // fallback: true (loja sem Pix online configurado) — segue o fluxo tradicional abaixo.
    }

    const { data: rpcResult, error: rpcError } = await (supabase as any).rpc("create_public_delivery_order", rpcArgs);

    if (rpcError || !rpcResult?.pedido_id) {
      setBusy(false);
      return toast.error(
        ehErroAssinatura(rpcError?.message) ? "Esta loja ainda não está recebendo pedidos online." : rpcError?.message || "Erro ao criar pedido",
      );
    }

    const pedidoId = String(rpcResult.pedido_id);

    if (rpcResult?.cliente_id && tipoEntrega === "delivery") {
      const { error: clienteUpdateError } = await (supabase as any)
        .from("clientes")
        .update({
          nome: nome.trim() || null,
          endereco: endereco.trim() || null,
          numero: numero.trim() || null,
          complemento: complemento.trim() || null,
          bairro: (bairros.find((b) => b.id === bairroId)?.nome || "").trim() || null,
        })
        .eq("id", String(rpcResult.cliente_id));

      if (clienteUpdateError) {
        // O backend da RPC ja persiste esses dados; isso eh apenas fallback.
        console.warn("Falha ao atualizar cache de dados do cliente no frontend:", clienteUpdateError.message);
      }
    }

    setBusy(false);

    // Dispara mensagem WhatsApp de confirmação (fire-and-forget)
    if (tel.trim()) {
      const descontoTotal = descontoFidelidade + descontoCupomAplicado + descontoPromoAplicado;
      sendWhatsapp(
        pedidoId,
        "confirmado",
        tel.trim(),
        buildWhatsappPedidoDados(cart, {
          nome,
          taxaEntrega: taxaEntregaFinal,
          desconto: descontoTotal,
          total: brl(totalFinal),
        })
      );
    }

    resetCheckoutAfterSuccess(pedidoId);
  };

  if (!cfg) return <div className="min-h-screen grid place-items-center">Carregando...</div>;

  if (situacaoLoja === "indisponivel") {
    return (
      <div className="min-h-screen grid place-items-center bg-[#f3f3f3] p-6 text-center text-zinc-900">
        <div>
          <h1 className="text-xl font-semibold">{cfg.nome_loja}</h1>
          <p className="mt-2 text-zinc-600">Este cardápio ainda não está disponível.</p>
        </div>
      </div>
    );
  }

  const aberta = cfg.ativo && isOpenNow(cfg);
  const horarioHoje = getTodaySchedule(cfg);
  const diaHojeNome = DIAS_SEMANA_LABEL[new Date().getDay()];
  const horarioHojeTexto = formatScheduleRange(horarioHoje, cfg);
  const avisoFechado = horarioHoje?.ativo
    ? `Estamos fechados agora. Horário de hoje (${diaHojeNome}): ${horarioHojeTexto}.`
    : `Hoje (${diaHojeNome}) não abrimos. Volte outro dia para pedir.`;
  const taxaMin = bairros.length ? Math.min(...bairros.map((b) => Number(b.taxa))) : 0;
  const taxaEntregaBanner = cfg?.frete_gratis_ativo
    ? "Grátis"
    : cfg?.frete_gratis_minimo && Number(cfg.frete_gratis_minimo) > 0
      ? `Grátis acima de ${brl(Number(cfg.frete_gratis_minimo))}`
      : bairros.length === 0
        ? null // neighborhoods still loading (or none set up): no "R$ 0,00" flash
      : bairros.some((b) => b.frete_gratis_ativo)
        ? `A partir de ${brl(taxaMin)} · frete grátis em bairros selecionados`
        : `A partir de ${brl(taxaMin)}`;
  const tempoEntregaBruto = (cfg.tempo_entrega_min || "40min - 1h20").trim();
  // Owners often type only "10-15": add the unit so it does not read as a bare range.
  const tempoEntregaTexto = /^\d+\s*(-|a|–)\s*\d+$/.test(tempoEntregaBruto) || /^\d+$/.test(tempoEntregaBruto)
    ? `${tempoEntregaBruto} min`
    : tempoEntregaBruto;

  return (
    <div className="min-h-screen pb-32 font-cardapio bg-[#f3f3f3] text-zinc-900" style={corStyle as React.CSSProperties}>
      {situacaoLoja === "previa" && (
        <div className="sticky top-0 z-50 bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">
          Prévia do seu cardápio. Seus clientes ainda não conseguem abrir nem pedir: assine o Easy Food Hub para ativar.
        </div>
      )}
      <style>{`
        .font-cardapio,
        .font-cardapio h1,
        .font-cardapio h2,
        .font-cardapio h3,
        .font-cardapio h4,
        .font-cardapio h5,
        .font-cardapio h6,
        .font-cardapio button,
        .font-cardapio input,
        .font-cardapio p,
        .font-cardapio span,
        .font-cardapio div {
          font-family: 'Inter', 'Segoe UI', system-ui, sans-serif !important;
          letter-spacing: 0 !important;
        }
        .brand-text { color: var(--brand); }
        .brand-bg { background: var(--brand); }
        .no-scrollbar::-webkit-scrollbar { display: none; }
        .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
        .paper-bg {
          background-image:
            radial-gradient(circle at 25% 20%, rgba(255,255,255,0.55), transparent 42%),
            radial-gradient(circle at 90% 10%, rgba(255,255,255,0.35), transparent 33%),
            radial-gradient(circle at 10% 90%, rgba(0,0,0,0.03), transparent 35%);
        }
        .loyalty-shimmer {
          background: linear-gradient(120deg, rgba(255,255,255,0.05) 10%, rgba(255,255,255,0.32) 35%, rgba(255,255,255,0.05) 60%);
          background-size: 200% 100%;
          animation: loyaltyShimmer 3.8s linear infinite;
        }
        @keyframes loyaltyShimmer {
          from { background-position: 200% 0; }
          to { background-position: -200% 0; }
        }
      `}</style>

      <header className="relative paper-bg">
        <div className="relative h-24 sm:h-30 md:h-36 overflow-hidden">
          {cfg.banner_url ? (
            <img src={cfg.banner_url} alt="Banner" className="w-full h-full object-cover object-center" />
          ) : (
            <div className="w-full h-full" style={{ background: `linear-gradient(125deg, ${cfg.cor_primaria}, #00000066)` }} />
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-black/20 to-black/70" />
        </div>

        <div className="max-w-4xl mx-auto px-3 pb-2 -mt-6 relative z-10">
          <div className="rounded-lg bg-transparent overflow-hidden">
            <div className="p-0 sm:p-0">
              <div className="rounded-lg border border-zinc-200/80 bg-white/92 backdrop-blur px-2.5 py-2 sm:px-3 sm:py-2.5">
              <div className="flex items-start gap-2 sm:gap-2.5">
                <div className="shrink-0">
                  {cfg.logo_url ? (
                    <img src={cfg.logo_url} alt={cfg.nome_loja} className="w-12 h-12 sm:w-14 sm:h-14 rounded-md object-cover ring-2" style={{ borderColor: cfg.cor_primaria }} />
                  ) : (
                    <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-md grid place-items-center text-white" style={{ background: cfg.cor_primaria }}>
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

                  <h1 className="text-[15px] sm:text-lg font-bold tracking-tight line-clamp-2">{cfg.nome_loja}</h1>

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
                  const alvo = produtosInicioRef.current;
                  if (alvo) window.scrollTo({ top: alvo.getBoundingClientRect().top + window.scrollY - 8, behavior: "smooth" });
                }}
              >
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <Input
                  type="search"
                  enterKeyHint="search"
                  value={busca}
                  onChange={(e) => setBusca(e.target.value)}
                  placeholder="Buscar lanche, bebida..."
                  aria-label="Buscar produtos"
                  className="pl-8 pr-8 h-9 rounded-md border-zinc-300 text-sm [&::-webkit-search-cancel-button]:hidden"
                />
                {buscaAtiva && (
                  <button
                    type="button"
                    onClick={() => setBusca("")}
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

        <div className="max-w-4xl mx-auto px-3 pb-2">
          <div className="rounded-lg p-0 bg-transparent border-0 shadow-none">
            <div className="mx-auto w-full max-w-[620px]">
              <div className="relative overflow-hidden rounded-[12px] bg-zinc-100" style={{ aspectRatio: "16 / 10.4" }}>
                {bannerSlides.length > 0 ? (
                  <>
                    {bannerSlides.map((slide, idx) => {
                      const clickable = slideIsClickable(slide);
                      return (
                        <button
                          key={`${slide.url}-${idx}`}
                          type="button"
                          disabled={!clickable}
                          aria-label={clickable ? `Adicionar promoção do banner ${idx + 1}` : `Banner ${idx + 1}`}
                          onClick={() => handleBannerClick(slide)}
                          className={cn(
                            "absolute inset-0 block h-full w-full p-0 border-0 bg-transparent transition-opacity duration-500",
                            idx === bannerIndex ? "opacity-100" : "opacity-0 pointer-events-none",
                            clickable ? "cursor-pointer" : "cursor-default",
                          )}
                        >
                          <img
                            src={slide.url}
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
                    style={{ background: `linear-gradient(135deg, ${cfg.cor_primaria}, #111827)` }}
                  >
                    <div>
                      <p className="text-sm uppercase tracking-[0.2em] opacity-80">Destaque da casa</p>
                      <p className="text-2xl sm:text-4xl font-black">{cfg.nome_loja}</p>
                    </div>
                  </div>
                )}
              </div>

              {bannerSlides.length > 1 && (
                <div className="mt-1.5 flex items-center justify-center gap-1">
                  {bannerSlides.map((_, idx) => (
                    <button
                      key={`dot-${idx}`}
                      type="button"
                      aria-label={`Ir para banner ${idx + 1}`}
                      onClick={() => setBannerIndex(idx)}
                      className={cn(
                        "h-1.5 rounded-full transition-all",
                        idx === bannerIndex ? "w-4 bg-zinc-500" : "w-1.5 bg-zinc-300 hover:bg-zinc-400"
                      )}
                    />
                  ))}
                </div>
              )}
            </div>

            <h2 className="text-[16px] sm:text-[17px] font-semibold mb-2 text-center tracking-tight">{usandoDestaquesDoDono ? "⭐ Destaques" : "Mais Pedidos"}</h2>
            <div className="mx-auto w-full max-w-[700px] flex gap-3 overflow-x-auto no-scrollbar pb-1">
              {maisPedidos.map((p, i) => (
                <article key={`top-${p.id}`} onClick={() => openAdd(p)} className="shrink-0 w-[132px] cursor-pointer">
                  <div className="relative h-[76px] rounded-md overflow-hidden bg-zinc-200 shadow-sm">
                    {p.imagem_url ? (
                      <img src={p.imagem_url} alt={p.nome} className="w-full h-full object-cover" loading="lazy" />
                    ) : (
                      <div className="w-full h-full grid place-items-center"><UtensilsCrossed className="w-7 h-7 opacity-35" /></div>
                    )}
                    {i === 0 && !usandoDestaquesDoDono && <span className="absolute top-1.5 left-1.5 bg-amber-100 text-amber-700 text-[10px] font-semibold px-1.5 py-0.5 rounded-full">🔥 O favorito!</span>}
                  </div>
                  <div className="pt-1 px-0.5">
                    <h3 className="font-semibold text-[12px] leading-4 line-clamp-2 min-h-[24px] uppercase tracking-tight text-zinc-800">{p.nome}</h3>
                    {p.promocao && p.preco_promocional != null ? (
                      <div className="mt-0.5 flex items-baseline gap-1.5">
                        <span className="text-[11px] line-through text-zinc-400">{brl(Number(p.preco))}</span>
                        <span className="text-[17px] font-semibold">{brl(precoEfetivo(p))}</span>
                      </div>
                    ) : (
                      <p className="text-[17px] font-semibold mt-0.5">{brl(precoEfetivo(p))}</p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      </header>

      {!aberta && (
        <div className="max-w-4xl mx-auto px-3 mt-2">
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-red-700">
            {horarioHoje?.ativo
              ? `Estamos fechados no momento. Hoje (${diaHojeNome}) abrimos em ${horarioHojeTexto}.`
              : `Hoje (${diaHojeNome}) não abrimos.`}
          </div>
        </div>
      )}

      {cfg.fidelidade_ativa && (
        <div className="max-w-4xl mx-auto px-3 mt-3">
          {/* A thin strip so the products start sooner; the full rules open in the rewards dialog. */}
          <button
            type="button"
            onClick={openFidelidadeDialog}
            className="relative w-full overflow-hidden rounded-2xl border px-3 py-2.5 text-left text-white shadow-sm"
            style={{
              borderColor: withAlpha(fidelidadeCor, 0.55),
              backgroundImage: `linear-gradient(120deg, ${withAlpha(fidelidadeCor, 0.96)}, ${withAlpha(fidelidadeCor, 0.78)})`,
            }}
          >
            <div className="pointer-events-none absolute inset-0 opacity-20 loyalty-shimmer" />
            <div className="relative flex items-center gap-3">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/20">
                <Trophy className="h-4 w-4" />
              </div>
              <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug line-clamp-2">
                {cfg.fidelidade_texto || "A cada 10 pedidos, ganhe uma recompensa!"}
              </p>
              <span
                className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-white px-2.5 py-1 text-[12px] font-semibold"
                style={{ color: withAlpha(fidelidadeCor, 0.95) }}
              >
                Ver
                <ChevronRight className="h-3.5 w-3.5" />
              </span>
            </div>
          </button>
        </div>
      )}

      <nav
        className={cn(
          "fixed top-0 left-0 right-0 z-40 border-b border-zinc-200 bg-white shadow-sm transition-all duration-300",
          showStickyCats ? "opacity-100 translate-y-0" : "opacity-0 -translate-y-2 pointer-events-none"
        )}
      >
        <div ref={catNavRef} className="max-w-4xl mx-auto px-3 overflow-x-auto no-scrollbar">
          <div className="flex items-center min-w-max">
            {categoriasVisiveis.map((c) => {
              const active = activeCat === c.id;
              return (
                  <button
                  key={c.id}
                  ref={(el) => (catTabRefs.current[c.id] = el)}
                  onClick={() => scrollToCat(c.id)}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "px-3 py-2.5 text-[13px] sm:text-sm font-medium whitespace-nowrap border-b-2 transition-colors",
                    active
                      ? "text-zinc-900 font-semibold"
                      : "text-zinc-500 border-transparent hover:text-zinc-700"
                  )}
                  style={active ? { borderColor: cfg.cor_primaria } : undefined}
                >
                  {c.nome}
                </button>
              );
            })}
          </div>
        </div>
      </nav>

      <main ref={produtosInicioRef} className="max-w-4xl mx-auto px-3 py-5 space-y-6">

        <div className="flex items-center justify-between">
          <h2 className="text-lg sm:text-xl font-semibold">Cardápio</h2>
          <div className="text-xs sm:text-sm text-zinc-600 flex items-center gap-1">
            <Target className="w-4 h-4" /> {produtosFiltrados.length} produtos
          </div>
        </div>

        {promocoes.length > 0 && busca.trim() === "" && (
          <section>
            <h3 className="text-lg font-bold mb-3 flex items-center gap-1.5"><Flame className="w-4 h-4 text-orange-500" /> Promoções</h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {promocoes.slice(0, 6).map((p) => (
                <article key={`promo-${p.id}`} onClick={() => openAdd(p)} className="rounded-2xl border bg-white p-3 cursor-pointer hover:shadow-md transition">
                  <div className="flex gap-3">
                    <div className="w-16 h-16 rounded-xl overflow-hidden bg-zinc-100 shrink-0">
                      {p.imagem_url ? (
                        <img src={p.imagem_url} alt={p.nome} className="w-full h-full object-cover" loading="lazy" />
                      ) : (
                        <div className="w-full h-full grid place-items-center"><UtensilsCrossed className="w-5 h-5 opacity-35" /></div>
                      )}
                    </div>
                    <div className="min-w-0 flex-1">
                      <h4 className="font-bold text-sm line-clamp-1">{p.nome}</h4>
                      {p.descricao && <p className="text-xs text-zinc-500 line-clamp-2 mt-0.5">{p.descricao}</p>}
                      <div className="flex items-end gap-2 mt-1">
                        <span className="text-xs line-through text-zinc-400">{brl(Number(p.preco))}</span>
                        <span className="font-semibold brand-text">{brl(precoEfetivo(p))}</span>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}

        {buscaAtiva && categoriasVisiveis.length === 0 && (
          <div className="rounded-xl bg-white p-5 text-center text-sm text-zinc-500">
            <p>Nenhum produto encontrado para "{busca.trim()}".</p>
            <button type="button" onClick={() => setBusca("")} className="mt-2 font-semibold brand-text">
              Limpar busca
            </button>
          </div>
        )}

        {categoriasVisiveis.map((c) => {
          const itens = produtosFiltrados.filter((p) => p.categoria_id === c.id);
          return (
            <section key={c.id} ref={(el) => (sectionRefs.current[c.id] = el)} className="scroll-mt-24">
              <h3 className="text-[20px] sm:text-[22px] font-semibold mb-2.5 text-center text-zinc-700 uppercase">
                {(c.emoji || c.icone) && <span className="mr-1">{c.emoji || c.icone}</span>}
                {c.nome}
              </h3>

                <div className="bg-[#f7f7f7]">
                  {itens.map((p) => {
                    const isPromo = p.promocao && p.preco_promocional != null;
                    const isTop = topSellers.has(p.id);
                    return (
                      <article
                        key={p.id}
                        onClick={() => openAdd(p)}
                        className="px-3 sm:px-3.5 py-3 sm:py-3.5 cursor-pointer hover:bg-zinc-50/70"
                      >
                        <div className="grid grid-cols-[1fr_76px] sm:grid-cols-[1fr_88px] gap-2.5 sm:gap-3 items-start">
                          <div className="min-w-0">
                            <div className="flex items-center flex-wrap gap-2">
                              <h4 className="font-semibold text-[14px] sm:text-[15px] leading-tight line-clamp-1 uppercase text-zinc-700">{p.nome}</h4>
                              {isTop && <Badge className="bg-amber-100 text-amber-700 rounded-full text-xs">Mais pedido</Badge>}
                            </div>
                            <p className="text-[11px] sm:text-[12px] text-zinc-500 mt-1 line-clamp-2">{p.descricao || "Sem descrição"}</p>
                            {/* "Serve 1 pessoa" is the column default, so it says nothing; show only real portion info. */}
                            {p.serve_texto?.trim() && semAcento(p.serve_texto.trim()) !== "serve 1 pessoa" && (
                              <div className="mt-1 inline-flex rounded-full bg-zinc-200/80 text-zinc-600 px-2 py-0.5 text-[9px] font-medium">{p.serve_texto}</div>
                            )}
                            <div className="mt-2.5 flex items-end gap-1.5 text-zinc-600">
                              {isPromo && <span className="text-xs line-through text-zinc-400 mb-0.5">{brl(Number(p.preco))}</span>}
                              <span className="font-semibold text-[18px] leading-none text-zinc-700">{brl(precoEfetivo(p))}</span>
                            </div>
                          </div>

                          <div className="relative justify-self-end mt-1">
                            <div className="w-[76px] h-[76px] sm:w-[88px] sm:h-[88px] rounded-lg overflow-hidden bg-zinc-100">
                              {p.imagem_url ? (
                                <img src={p.imagem_url} alt={p.nome} className="w-full h-full object-cover" loading="lazy" />
                              ) : (
                                <div className="w-full h-full grid place-items-center"><UtensilsCrossed className="w-7 h-7 opacity-35" /></div>
                              )}
                            </div>
                            {aberta && (
                              <button
                                type="button"
                                aria-label={`Adicionar ${p.nome}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openAdd(p);
                                }}
                                className="absolute -bottom-2 -right-2 grid h-8 w-8 place-items-center rounded-full text-white shadow-md ring-2 ring-white transition active:scale-95"
                                style={{ background: cfg.cor_primaria }}
                              >
                                <Plus className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
            </section>
          );
        })}
      </main>

      {cart.length > 0 && aberta && (
        <button
          onClick={() => setCheckoutOpen(true)}
          className="fixed bottom-4 left-4 right-4 max-w-3xl mx-auto rounded-2xl shadow-2xl text-white p-4 flex items-center justify-between font-semibold z-40 hover:scale-[1.01] transition"
          style={{ background: cfg.cor_primaria }}
        >
          <span className="flex items-center gap-2">
            <span className="bg-white/20 rounded-full w-8 h-8 grid place-items-center text-sm">{totalItens}</span>
            <ShoppingBag className="w-5 h-5" /> Ver carrinho
          </span>
          <span className="text-lg font-bold">{brl(subtotal)}</span>
        </button>
      )}

      <ProdutoCascadeDialog
        open={!!adicionando}
        produto={adicionando}
        onClose={() => setAdicionando(null)}
        onConfirm={(item) => setCart((prev) => [...prev, item])}
        priceResolver={precoEfetivo}
        color={cfg.cor_primaria}
        fallbackAllGroups={isHamburger(adicionando)}
        stepped
        fechadoMsg={aberta ? undefined : avisoFechado}
      />

      <Sheet open={checkoutOpen} onOpenChange={setCheckoutOpen}>
        {/* The default corner X sat under the sticky header; the header's back button replaces it. */}
        <SheetContent side="right" className="w-full sm:max-w-md overflow-y-auto p-0 [&>button.absolute]:hidden">
          <SheetHeader className="sticky top-0 z-10 space-y-0">
            <div className="px-3 pt-4 pb-3 border-b bg-white flex items-center gap-2 text-left">
              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="h-10 w-10 shrink-0 grid place-items-center rounded-full hover:bg-zinc-100"
                aria-label="Voltar ao cardápio"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <SheetTitle className="text-2xl font-bold leading-tight">Seu pedido</SheetTitle>
                <p className="text-xs text-zinc-500 mt-0.5">{totalItens} item(ns) no carrinho</p>
              </div>
            </div>
          </SheetHeader>

          <div className="px-5 py-4 space-y-3">
            {cart.map((i, idx) => (
              <div key={idx} className="flex gap-3 p-3 rounded-xl border bg-white shadow-sm">
                <div className="w-14 h-14 rounded-lg bg-muted overflow-hidden shrink-0">
                  {i.produto.imagem_url ? (
                    <img src={i.produto.imagem_url} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full grid place-items-center"><UtensilsCrossed className="w-6 h-6 opacity-30" /></div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex justify-between gap-2">
                    <div className="font-semibold text-sm truncate">{i.produto.nome}</div>
                    <button onClick={() => removeItem(idx)} className="text-muted-foreground hover:text-destructive">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  {i.adicionais.length > 0 && (
                    <div className="mt-1 space-y-0.5">
                      {i.adicionais.map((adicional) => (
                        <p key={`${i.id}-${adicional.adicionalId}`} className="text-[11px] text-muted-foreground truncate">
                          + {adicional.grupoNome}: {adicional.adicionalNome} x{adicional.quantidade}
                        </p>
                      ))}
                    </div>
                  )}
                  {i.observacao && <p className="text-xs text-muted-foreground mt-0.5 truncate">↳ {i.observacao}</p>}
                  <div className="flex items-center justify-between mt-1">
                    <div className="flex items-center gap-1">
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateQty(idx, -1)}><Minus className="w-3 h-3" /></Button>
                      <span className="w-6 text-center text-sm font-semibold">{i.quantidade}</span>
                      <Button size="icon" variant="outline" className="h-7 w-7" onClick={() => updateQty(idx, 1)}><Plus className="w-3 h-3" /></Button>
                    </div>
                    <span className="font-bold text-sm">{brl(i.precoUnit * i.quantidade)}</span>
                  </div>
                </div>
              </div>
            ))}

            <button
              type="button"
              onClick={() => setCheckoutOpen(false)}
              className="w-full flex items-center justify-center gap-2 rounded-xl border border-dashed py-3 text-sm font-semibold"
              style={{ color: cfg.cor_primaria, borderColor: cfg.cor_primaria }}
            >
              <Plus className="w-4 h-4" />
              Adicionar mais itens
            </button>
          </div>

          <div className="px-5 space-y-3 mt-2">
            {renderFidelidadeBox(true)}

            <h3 className="text-lg font-bold mt-6">Como você quer receber?</h3>
            <div className={cn("grid gap-2", retiradaAtiva ? "grid-cols-2" : "grid-cols-1")}>
              <button
                type="button"
                onClick={() => setTipoEntrega("delivery")}
                className={cn(
                  "rounded-2xl border p-4 text-left transition-all",
                  tipoEntrega === "delivery"
                    ? "border-emerald-500 bg-emerald-50 shadow-sm"
                    : "border-zinc-200 bg-white hover:border-zinc-300"
                )}
              >
                <div className="flex items-center gap-2 text-base font-semibold">
                  <Bike className="h-5 w-5" /> Delivery
                </div>
                <p className="mt-1 text-xs text-zinc-600">Receba no endereço informado</p>
              </button>

              {retiradaAtiva && (
                <button
                  type="button"
                  onClick={() => setTipoEntrega("retirada")}
                  className={cn(
                    "rounded-2xl border p-4 text-left transition-all",
                    tipoEntrega === "retirada"
                      ? "border-blue-500 bg-blue-50 shadow-sm"
                      : "border-zinc-200 bg-white hover:border-zinc-300"
                  )}
                >
                  <div className="flex items-center gap-2 text-base font-semibold">
                    <Store className="h-5 w-5" /> Retirada no balcão
                  </div>
                  {cfg?.endereco_estabelecimento ? (
                    <p className="mt-1 text-xs text-zinc-600">{cfg.endereco_estabelecimento}</p>
                  ) : (
                    <p className="mt-1 text-xs text-zinc-400 italic">Endereço não configurado</p>
                  )}
                </button>
              )}
            </div>

            <h3 className="text-lg font-bold mt-4">Dados do cliente</h3>
            <div className="space-y-2"><Label>Telefone *</Label><Input value={tel} onChange={(e) => setTel(e.target.value)} maxLength={20} placeholder="(11) 99999-9999" /></div>
            <div className="space-y-2"><Label>Nome completo *</Label><Input value={nome} onChange={(e) => setNome(e.target.value)} maxLength={100} /></div>

            {tipoEntrega === "delivery" ? (
              <>
                <div className="space-y-2"><Label>Endereço *</Label><Input value={endereco} onChange={(e) => setEndereco(e.target.value)} maxLength={200} placeholder="Rua / Avenida" /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2"><Label>Número *</Label><Input value={numero} onChange={(e) => setNumero(e.target.value)} maxLength={20} /></div>
                  <div className="space-y-2"><Label>Complemento</Label><Input value={complemento} onChange={(e) => setComplemento(e.target.value)} maxLength={80} /></div>
                </div>
                <div className="space-y-2">
                  <Label>Bairro *</Label>
                  {/* modal={false}: evita conflito de pointer-events do Select dentro do Sheet (tela branca em alguns aparelhos). */}
                  <Select
                    value={bairroId || undefined}
                    onValueChange={setBairroId}
                    modal={false}
                  >
                    <SelectTrigger><SelectValue placeholder="Selecione o bairro" /></SelectTrigger>
                    <SelectContent>
                      {bairros.filter((b) => !!b.id).map((b) => {
                        const freteBairro = freteGratisBairroResumo(b);
                        const taxaLabel = b.frete_gratis_ativo
                          ? "Frete grátis"
                          : freteBairro
                            ? `${brl(Number(b.taxa))} · ${freteBairro}`
                            : brl(Number(b.taxa));
                        return (
                          <SelectItem key={b.id} value={b.id}>
                            {b.nome} - {taxaLabel}
                          </SelectItem>
                        );
                      })}
                    </SelectContent>
                  </Select>
                </div>
              </>
            ) : (
              <div className="rounded-xl border border-blue-200 bg-blue-50 p-3 text-sm text-blue-900">
                Seu pedido ficara pronto em aproximadamente {tempoEstimadoRetirada} minutos. Retire no balcao!
              </div>
            )}
          </div>

          <div className="px-5 space-y-3 mt-6">
            <h3 className="text-lg font-bold">Pagamento</h3>
            <RadioGroup value={forma} onValueChange={(v) => setForma(v as Forma)}>
              <div className="flex items-center gap-2 border rounded-md p-2 md:p-3"><RadioGroupItem id="pix" value="pix" /><Label htmlFor="pix" className="flex-1 cursor-pointer text-sm md:text-base">PIX</Label></div>
              <div className="flex items-center gap-2 border rounded-md p-2 md:p-3"><RadioGroupItem id="dinheiro" value="dinheiro" /><Label htmlFor="dinheiro" className="flex-1 cursor-pointer text-sm md:text-base">Dinheiro</Label></div>
              <div className="flex items-center gap-1.5 border rounded-md p-2 md:p-3"><RadioGroupItem id="cartao" value="cartao" /><Label htmlFor="cartao" className="flex-1 cursor-pointer flex items-center gap-1 md:gap-2"><CreditCard className="w-4 h-4" /><span className="text-sm md:text-base">Cartão na entrega</span></Label></div>
            </RadioGroup>
            {forma === "dinheiro" && (
              <div className="space-y-2">
                <Label>Troco para quanto?</Label>
                <Input type="number" min={0} step="1" value={troco} onChange={(e) => setTroco(e.target.value)} placeholder="Ex: 100" />
              </div>
            )}
          </div>

          <div className="border-t mt-6 pt-3 px-5 pb-6 space-y-2">
            <div className="text-xs md:text-sm space-y-0.5 md:space-y-1">
              <div className="flex justify-between"><span>Subtotal</span><span>{brl(subtotal)}</span></div>
              {rewardBenefit.itemGratis && (
                <div className="flex justify-between" style={{ color: withAlpha(fidelidadeCor, 0.95) }}><span>Item grátis</span><span>{rewardBenefit.itemGratis.nome}</span></div>
              )}
              {rewardBenefit.desconto > 0 && (
                <div className="flex justify-between" style={{ color: withAlpha(fidelidadeCor, 0.95) }}><span>Desconto fidelidade</span><span>-{brl(rewardBenefit.desconto)}</span></div>
              )}
              <div className="space-y-2 rounded-xl border bg-zinc-50 p-3">
                {temPromocaoNoCarrinho ? (
                  <p className="text-xs text-zinc-500">
                    Cupons não podem ser usados com produtos em promoção.
                  </p>
                ) : !cupomAplicado && !codigoCampanha ? (
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                    <div className="space-y-1">
                      <Label className="text-[11px] uppercase tracking-[0.18em] text-zinc-500">Tem um cupom?</Label>
                      <Input
                        value={cupomCodigo}
                        onChange={(event) => setCupomCodigo(event.target.value.toUpperCase())}
                        placeholder="BURGER10"
                        className="uppercase"
                      />
                    </div>
                    <Button type="button" variant="outline" onClick={() => void applyCoupon()} disabled={cupomBusy}>
                      {cupomBusy ? "Aplicando..." : "Aplicar"}
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge className="border-emerald-500/25 bg-emerald-500/15 text-emerald-700">
                      {cupomAplicado
                        ? `Cupom aplicado ✅ ${cupomAplicado.codigo}`
                        : `Promoção ✅ ${promocaoAplicada?.nome || codigoCampanha}`}
                    </Badge>
                    <Button type="button" variant="outline" size="sm" onClick={removeCoupon}>
                      Remover
                    </Button>
                  </div>
                )}
              </div>
              {tipoEntrega === "delivery" && promocaoAplicada && !codigoCampanha && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 space-y-1">
                  <div className="flex justify-between gap-2 font-semibold">
                    <span className="inline-flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5" />
                      Promoção aplicada
                    </span>
                    <span>{promocaoAplicada.nome}</span>
                  </div>
                  {promocaoAplicada.desconto > 0 && (
                    <div className="flex justify-between text-xs">
                      <span>Desconto</span>
                      <span>-{brl(promocaoAplicada.desconto)}</span>
                    </div>
                  )}
                  {(promocaoAplicada.freteGratis || promocaoAplicada.descontoFrete > 0) && (
                    <div className="flex justify-between text-xs">
                      <span>Frete</span>
                      <span>{promocaoAplicada.freteGratis ? "Grátis" : `−${brl(promocaoAplicada.descontoFrete)}`}</span>
                    </div>
                  )}
                  {promocaoAplicada.pontosExtra > 0 && (
                    <div className="flex justify-between text-xs">
                      <span>Pontos extras</span>
                      <span>+{promocaoAplicada.pontosExtra}</span>
                    </div>
                  )}
                  {promocaoAplicada.itensBonus.length > 0 && (
                    <p className="text-xs">
                      Brinde(s): {promocaoAplicada.itensBonus.map((b) => {
                        const p = produtos.find((x) => x.id === b.produtoId);
                        return `${b.quantidade}x ${p?.nome || "item"}`;
                      }).join(", ")}
                    </p>
                  )}
                  {promocaoAplicada.economiaTotal > 0 && (
                    <p className="text-xs font-medium">Você economiza {brl(promocaoAplicada.economiaTotal)}</p>
                  )}
                </div>
              )}
              {cupomAplicado?.tipo === "percentual" && (
                <div className="flex justify-between" style={{ color: withAlpha(fidelidadeCor, 0.95) }}>
                  <span>Desconto ({Number(cupomAplicado.valor || 0).toFixed(0)}%)</span>
                  <span>-{brl(descontoCupom)}</span>
                </div>
              )}
              {cupomAplicado?.tipo === "fixo" && (
                <div className="flex justify-between" style={{ color: withAlpha(fidelidadeCor, 0.95) }}>
                  <span>Desconto</span>
                  <span>-{brl(descontoCupom)}</span>
                </div>
              )}
              {descontoPromocao > 0 && (
                <div className="flex justify-between text-emerald-700">
                  <span>Promoção ({promocaoAplicada?.nome})</span>
                  <span>-{brl(descontoPromocao)}</span>
                </div>
              )}
              {promocaoAplicada && promocaoAplicada.pontosExtra > 0 && descontoPromocao <= 0 && !promocaoAplicada.freteGratis && (
                <div className="flex justify-between text-emerald-700">
                  <span>Promoção ({promocaoAplicada.nome})</span>
                  <span>+{promocaoAplicada.pontosExtra} pts</span>
                </div>
              )}
              {cupomAplicado?.tipo === "frete_gratis" && (
                <div className="flex justify-between" style={{ color: withAlpha(fidelidadeCor, 0.95) }}>
                  <span>{tipoEntrega === "delivery" ? "Frete" : "Cupom"}</span>
                  <span>{tipoEntrega === "delivery" ? "Grátis 🎉" : "Aplicado"}</span>
                </div>
              )}
              {tipoEntrega === "delivery" && bloqueiaFreteGratis && categoriasSemFrete.length > 0 && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1.5">
                  Frete grátis automático não vale para: {categoriasSemFrete.join(", ")}
                </p>
              )}
              {tipoEntrega === "delivery" && freteGratisTexto && !taxaCalculada.freteGratis && freteGratisFalta != null && (
                <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-md px-2 py-1.5">
                  Faltam {brl(freteGratisFalta)} para frete grátis
                </p>
              )}
              {cupomAplicado?.tipo !== "frete_gratis" && tipoEntrega === "delivery" && (
                <div className={`flex justify-between ${taxaCalculada.freteGratis ? "text-emerald-700" : ""}`}>
                  <span>Taxa de entrega</span>
                  <span>{taxaCalculada.freteGratis ? "Grátis 🎉" : brl(taxaEfetiva)}</span>
                </div>
              )}
              {cupomAplicado?.tipo === "frete_gratis" && tipoEntrega === "retirada" && (
                <div className="flex justify-between"><span>Taxa</span><span>{brl(0)}</span></div>
              )}
              <div className="flex justify-between text-base md:text-lg font-extrabold"><span>Total</span><span className="brand-text">{brl(total)}</span></div>
            </div>

            <Button className="w-full text-white hover:opacity-90 font-bold" size="lg" disabled={busy} onClick={fazerPedido}>
              {busy
                ? "Enviando..."
                : forma === "pix" && (cfg as Configuracao & { pix_online_ativo?: boolean })?.pix_online_ativo
                  ? "Gerar Pix para pagar"
                  : "Finalizar pedido"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={fidelidadeDialogOpen} onOpenChange={setFidelidadeDialogOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] overflow-y-auto p-0">
          <div className="p-4 sm:p-5">
            {renderFidelidadeBox()}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={pixDialogOpen}
        onOpenChange={(o) => {
          if (!o) {
            setPixDialogOpen(false);
            setPixData(null);
            setPixStatus("pending");
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <div className="text-center space-y-4 py-2">
            <QrCode className="w-10 h-10 mx-auto" style={{ color: cfg.cor_primaria }} />
            <h2 className="text-xl font-bold">Pague com Pix para confirmar</h2>

            {pixStatus === "pending" && pixData && (
              <>
                {pixData.qrCodeBase64 && (
                  <img
                    src={`data:image/png;base64,${pixData.qrCodeBase64}`}
                    alt="QR Code Pix"
                    className="w-48 h-48 mx-auto rounded-lg border"
                  />
                )}
                <div className="space-y-2 text-left">
                  <Label className="text-xs">Pix copia e cola</Label>
                  <div className="flex gap-2">
                    <Input readOnly value={pixData.qrCode} className="text-xs" />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(pixData.qrCode);
                          toast.success("Código Pix copiado");
                        } catch {
                          toast.error("Não foi possível copiar. Selecione o código manualmente.");
                        }
                      }}
                    >
                      <Copy className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="w-4 h-4 animate-spin" /> Aguardando confirmação do pagamento...
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="w-full"
                  disabled={pixChecking}
                  onClick={() => {
                    setPixChecking(true);
                    void verificarPagamentoPix().finally(() => setPixChecking(false));
                  }}
                >
                  {pixChecking ? "Verificando..." : "Já paguei, verificar agora"}
                </Button>
              </>
            )}

            {(pixStatus === "rejected" || pixStatus === "cancelled") && (
              <>
                <p className="text-sm text-destructive">
                  Pagamento não aprovado. Tente novamente ou escolha outra forma de pagamento.
                </p>
                <Button
                  className="w-full text-white"
                  style={{ background: cfg.cor_primaria }}
                  onClick={() => {
                    setPixDialogOpen(false);
                    setPixData(null);
                    setPixStatus("pending");
                    setCheckoutOpen(true);
                  }}
                >
                  Voltar ao checkout
                </Button>
              </>
            )}

            {pixStatus === "expired" && (
              <>
                <p className="text-sm text-muted-foreground">
                  O tempo para pagamento expirou. Gere um novo Pix para continuar.
                </p>
                <Button
                  className="w-full text-white"
                  style={{ background: cfg.cor_primaria }}
                  onClick={() => {
                    setPixDialogOpen(false);
                    setPixData(null);
                    setPixStatus("pending");
                    setCheckoutOpen(true);
                  }}
                >
                  Tentar novamente
                </Button>
              </>
            )}

            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={() => {
                setPixDialogOpen(false);
                setPixData(null);
                setPixStatus("pending");
              }}
            >
              Cancelar
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sucessoNumero} onOpenChange={(o) => !o && setSucessoNumero(null)}>
        <DialogContent>
          <div className="text-center py-4 space-y-3">
            <CheckCircle2 className="w-16 h-16 mx-auto text-emerald-500" />
            <h2 className="text-3xl font-bold">Pedido recebido! 🎉</h2>
            {sucessoTipoEntrega === "retirada" ? (
              <p className="text-muted-foreground">Retire no balcao em ~{sucessoTempoRetirada} minutos.</p>
            ) : (
              <p className="text-muted-foreground">Em breve entraremos em contato.</p>
            )}
            <div className="text-xs text-muted-foreground">Número do pedido</div>
            <div className="text-2xl font-bold tracking-wider">#{sucessoNumero}</div>
            {sucessoPedidoId && (
              <Button asChild className="w-full text-white" style={{ background: cfg.cor_primaria }}>
                <a href={`/pedido/${sucessoPedidoId}`}>Acompanhar pedido</a>
              </Button>
            )}
            <Button
              onClick={() => setSucessoNumero(null)}
              variant={sucessoPedidoId ? "outline" : "default"}
              className={sucessoPedidoId ? "w-full" : "w-full text-white"}
              style={sucessoPedidoId ? undefined : { background: cfg.cor_primaria }}
            >
              Fechar
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
