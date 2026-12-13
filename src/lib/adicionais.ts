import { supabase } from "@/integrations/supabase/client";
import type { Adicional, GrupoAdicional, Produto } from "@/types/db";

export interface GrupoComAdicionais extends GrupoAdicional {
  adicionais: Adicional[];
}

interface LoadGruposProdutoOptions {
  fallbackAllAvailable?: boolean;
}

// ---- Whole-store add-ons, loaded once and kept in memory ----
// Opening a product used to wait for four chained queries. One query brings every group of the
// store with its options and linked products, so any product can be resolved from memory.

type GrupoDaLoja = GrupoComAdicionais & {
  produto_grupos_adicionais: { produto_id: string; ordem: number }[];
};

const gruposPorLoja = new Map<string, GrupoDaLoja[]>();
const buscasEmAndamento = new Map<string, Promise<GrupoDaLoja[]>>();

/** Fetches the store's add-ons and refreshes the in-memory copy. Simultaneous calls share one request. */
function buscarGruposDaLoja(ownerId: string): Promise<GrupoDaLoja[]> {
  const emAndamento = buscasEmAndamento.get(ownerId);
  if (emAndamento) return emAndamento;

  const busca = (async () => {
    const { data, error } = await supabase
      .from("grupos_adicionais")
      .select("*, adicionais(*), produto_grupos_adicionais(produto_id, ordem)")
      .eq("owner_id", ownerId)
      .eq("disponivel", true)
      // Ties are broken by name, as in the add-ons admin screen.
      .order("ordem")
      .order("nome")
      .order("ordem", { referencedTable: "adicionais" })
      .order("nome", { referencedTable: "adicionais" });
    if (error) throw error;
    const grupos = (data || []) as unknown as GrupoDaLoja[];
    gruposPorLoja.set(ownerId, grupos);
    return grupos;
  })().finally(() => buscasEmAndamento.delete(ownerId));

  buscasEmAndamento.set(ownerId, busca);
  return busca;
}

function gruposDoProduto(gruposDaLoja: GrupoDaLoja[], produtoId: string, fallbackAll: boolean): GrupoComAdicionais[] {
  return gruposDaLoja
    .flatMap(({ produto_grupos_adicionais: vinculos, ...grupo }) => {
      const vinculo = vinculos.find((v) => v.produto_id === produtoId);
      if (!vinculo && !fallbackAll) return [];
      // In fallback-all mode (hamburger flow), respect the group's own order.
      return [{ ...grupo, ordem: fallbackAll ? grupo.ordem : (vinculo?.ordem ?? grupo.ordem) }];
    })
    .sort((a, b) => a.ordem - b.ordem);
}

/** Warms the cache in the background, so the first product opens without waiting. */
export function precarregarAdicionais(ownerId: string) {
  buscarGruposDaLoja(ownerId).catch(() => {
    // Not fatal: opening a product fetches again.
  });
}

/** Add-on groups already in memory for this product, or null when the store was not loaded yet. */
export function gruposProdutoEmCache(produto: Produto, options: LoadGruposProdutoOptions = {}): GrupoComAdicionais[] | null {
  const gruposDaLoja = produto.owner_id ? gruposPorLoja.get(produto.owner_id) : undefined;
  return gruposDaLoja ? gruposDoProduto(gruposDaLoja, produto.id, !!options.fallbackAllAvailable) : null;
}

/** Current add-on groups of a product, always read from the database. */
export async function buscarGruposProduto(produto: Produto, options: LoadGruposProdutoOptions = {}): Promise<GrupoComAdicionais[]> {
  if (!produto.owner_id) return loadGruposProduto(produto.id, options);
  return gruposDoProduto(await buscarGruposDaLoja(produto.owner_id), produto.id, !!options.fallbackAllAvailable);
}

/** Per-product loader, only for products without an owner_id. */
async function loadGruposProduto(
  produtoId: string,
  options: LoadGruposProdutoOptions = {}
): Promise<GrupoComAdicionais[]> {
  const { data: vinculos, error: vinculosError } = await supabase
    .from("produto_grupos_adicionais")
    .select("grupo_id, ordem")
    .eq("produto_id", produtoId)
    .order("ordem", { ascending: true });

  if (vinculosError) throw vinculosError;

  const fallbackAll = !!options.fallbackAllAvailable;

  if (!vinculos?.length && !fallbackAll) return [];

  const { data: produtoRow } = await supabase
    .from("produtos")
    .select("id, owner_id")
    .eq("id", produtoId)
    .maybeSingle();

  let gruposDisponiveisQuery = supabase
    .from("grupos_adicionais")
    .select("id")
    .eq("disponivel", true)
    .order("ordem", { ascending: true });

  if (produtoRow?.owner_id) {
    gruposDisponiveisQuery = gruposDisponiveisQuery.eq("owner_id", produtoRow.owner_id);
  }

  const { data: gruposDisponiveis, error: gruposDisponiveisError } = await gruposDisponiveisQuery;

  if (gruposDisponiveisError) throw gruposDisponiveisError;

  const linkedIds = (vinculos || []).map((v) => v.grupo_id);
  const availableIds = (gruposDisponiveis || []).map((g) => g.id);

  // When fallback is active (hamburger flow), include linked groups plus any new available group.
  const grupoIds = fallbackAll
    ? Array.from(new Set([...linkedIds, ...availableIds]))
    : linkedIds;

  if (!grupoIds.length) return [];

  const [{ data: grupos, error: gruposError }, { data: adicionais, error: adicionaisError }] = await Promise.all([
    supabase
      .from("grupos_adicionais")
      .select("*")
      .in("id", grupoIds)
      .eq("disponivel", true)
      .order("ordem", { ascending: true }),
    supabase
      .from("adicionais")
      .select("*")
      .in("grupo_id", grupoIds)
      .order("ordem", { ascending: true }),
  ]);

  if (gruposError) throw gruposError;
  if (adicionaisError) throw adicionaisError;

  const ordemMap = new Map((vinculos || []).map((v) => [v.grupo_id, v.ordem]));
  const porGrupo = new Map<string, Adicional[]>();

  (adicionais || []).forEach((a) => {
    const list = porGrupo.get(a.grupo_id) || [];
    list.push(a as Adicional);
    porGrupo.set(a.grupo_id, list);
  });

  return (grupos || [])
    .map((g) => ({
      ...(g as GrupoAdicional),
      // In fallback-all mode (hamburger flow), respect the group's own order.
      ordem: fallbackAll ? (g as GrupoAdicional).ordem : (ordemMap.get(g.id) ?? (g as GrupoAdicional).ordem),
      adicionais: porGrupo.get(g.id) || [],
    }))
    .sort((a, b) => a.ordem - b.ordem);
}
