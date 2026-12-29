// Pure helpers for the public menu page (src/pages/CardapioPublico.tsx): colors, text matching,
// kitchen notes and the two browser caches (checkout profile and cart).
import type { CartItem } from "@/components/cardapio/cartTypes";

export const DIAS_SEMANA_LABEL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

// ---- Colors ----

export const normalizeHexColor = (value?: string | null) => {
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

export const withAlpha = (hex: string, alpha: number) => {
  const rgb = hexToRgb(hex);
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${alpha})`;
};

// ---- Text ----

/** Lowercase without accents, so "agua" finds "Água". */
export const semAcento = (value: string) =>
  value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

export const normalizeBairroName = (value?: string | null) =>
  (value || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

/** Tags an order item note with the product name so the kitchen screen can group it. */
export const encodeKdsItemObservation = (produtoNome: string, observacao?: string | null) => {
  const safeName = produtoNome.replace(/\]/g, "").trim();
  const safeObs = (observacao || "").trim();
  const marker = `[item:${safeName}]`;
  return safeObs ? `${marker} ${safeObs}` : marker;
};

// ---- Checkout profile cache (name/address remembered per phone) ----

const CHECKOUT_PROFILE_CACHE_KEY = "burgerhub:checkout-profile:v1";

export type CachedCheckoutProfile = {
  nome?: string;
  endereco?: string;
  numero?: string;
  complemento?: string;
  bairroId?: string;
  updatedAt: number;
};

export const readCheckoutProfileCache = (): Record<string, CachedCheckoutProfile> => {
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

export const writeCheckoutProfileCache = (phone: string, data: Omit<CachedCheckoutProfile, "updatedAt">) => {
  if (!phone) return;
  const current = readCheckoutProfileCache();
  current[phone] = { ...data, updatedAt: Date.now() };
  try {
    localStorage.setItem(CHECKOUT_PROFILE_CACHE_KEY, JSON.stringify(current));
  } catch {
    // Ignore storage limits/private mode
  }
};

// ---- Cart cache ----
// Cart kept in the browser so a reload or a trip to WhatsApp does not empty it.
// Only ids and choices are stored; prices are re-read from the current menu on restore.

const CART_CACHE_PREFIX = "burgerhub:cart:v1:";
const CART_CACHE_MAX_AGE_MS = 12 * 60 * 60 * 1000;

export type CachedCartItem = {
  produtoId: string;
  quantidade: number;
  observacao: string;
  adicionais: CartItem["adicionais"];
};

export const readCartCache = (storeKey: string): CachedCartItem[] => {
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

export const writeCartCache = (storeKey: string, cart: CartItem[]) => {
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

/** Products in the order of `ids`; ids without a matching product (deleted or hidden) are skipped. */
export function produtosNaOrdem<T extends { id: string }>(produtos: T[], ids: string[] | null | undefined): T[] {
  const porId = new Map(produtos.map((p) => [p.id, p]));
  return (ids ?? []).map((id) => porId.get(id)).filter((p): p is T => !!p);
}
