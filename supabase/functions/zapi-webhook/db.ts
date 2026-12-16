import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import type {
  CartItemWa,
  Etapa,
  GrupoAdicionalWa,
  LojaConfig,
  SessionDados,
  WhatsappSession,
} from "./format.ts";
import { botTextoKey, normalizeBrazilMobile, normalizePhone } from "./format.ts";

export function createServiceClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) throw new Error("Configuração interna ausente");
  return createClient(url, key, { auth: { persistSession: false } });
}

const LOJA_CONFIG_COLUMNS =
  "id, owner_id, nome_loja, referencia, site_url, ativo, zapi_instance_id, zapi_token, zapi_client_token, " +
  "zapi_ativo, whatsapp_provider, evolution_instance, whatsapp_pedido_ativo, whatsapp_msg_boas_vindas, whatsapp_msg_loja_fechada, tempo_entrega_min, " +
  "retirada_ativa, hora_abertura, hora_fechamento, horario_funcionamento, endereco_estabelecimento, " +
  "frete_gratis_ativo, frete_gratis_minimo";

export async function findLojaByInstance(
  supabase: SupabaseClient,
  instanceId: string,
): Promise<LojaConfig | null> {
  const normalizedId = instanceId.trim();

  const { data, error } = await supabase
    .from("configuracoes")
    .select(LOJA_CONFIG_COLUMNS)
    .ilike("zapi_instance_id", normalizedId)
    .eq("whatsapp_provider", "zapi")
    .eq("whatsapp_pedido_ativo", true)
    .not("zapi_token", "is", null)
    .not("zapi_client_token", "is", null)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("findLojaByInstance DB error:", error.message);
    return null;
  }

  if (!data) {
    const { data: anyCfg } = await supabase
      .from("configuracoes")
      .select("zapi_instance_id, whatsapp_pedido_ativo, zapi_ativo")
      .ilike("zapi_instance_id", normalizedId)
      .limit(1)
      .maybeSingle();

    if (anyCfg) {
      console.warn("Loja encontrada mas bot inativo ou credenciais ausentes:", {
        instanceId: normalizedId,
        whatsapp_pedido_ativo: anyCfg.whatsapp_pedido_ativo,
        zapi_ativo: anyCfg.zapi_ativo,
      });
    } else {
      console.warn("Nenhuma configuracao para instanceId:", normalizedId);
    }
  }

  return data as LojaConfig | null;
}

export async function findLojaByEvolutionInstance(
  supabase: SupabaseClient,
  instance: string,
): Promise<LojaConfig | null> {
  const { data, error } = await supabase
    .from("configuracoes")
    .select(LOJA_CONFIG_COLUMNS)
    .eq("evolution_instance", instance.trim())
    .eq("whatsapp_provider", "evolution")
    .eq("whatsapp_pedido_ativo", true)
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error("findLojaByEvolutionInstance DB error:", error.message);
    return null;
  }
  if (!data) console.warn("Loja Evolution nao encontrada ou bot inativo:", instance);
  return data as LojaConfig | null;
}

export async function getSession(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
): Promise<WhatsappSession | null> {
  const phone = normalizePhone(telefone);
  const { data } = await supabase
    .from("whatsapp_pedido_sessions")
    .select("*")
    .eq("owner_id", ownerId)
    .eq("telefone", phone)
    .maybeSingle();

  if (!data) return null;

  const session = data as WhatsappSession;
  const stored = session.dados as SessionDados;
  const age = Date.now() - new Date(session.atualizado_em).getTime();
  if (age > 45 * 60 * 1000) {
    // Pedido parado expira, mas lembra quando a boas-vindas foi enviada.
    session.etapa = "inicio";
    session.dados = {
      carrinho: [],
      sender_name: stored?.sender_name,
      boas_vindas_em: stored?.boas_vindas_em,
    };
    return session;
  }

  session.dados = {
    ...stored,
    carrinho: stored?.carrinho || [],
  };
  return session;
}

export async function upsertSession(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
  etapa: Etapa,
  dados: SessionDados,
  messageId?: string,
): Promise<void> {
  const phone = normalizePhone(telefone);
  await supabase.from("whatsapp_pedido_sessions").upsert(
    {
      owner_id: ownerId,
      telefone: phone,
      etapa,
      dados,
      ultimo_message_id: messageId ?? null,
      atualizado_em: new Date().toISOString(),
    },
    { onConflict: "owner_id,telefone" },
  );
}

/**
 * A loja já falou com esse cliente no período? (confirmação/status de pedido ou marketing
 * enviados pelo sistema). Nesse caso a mensagem dele é resposta, não primeiro contato.
 */
export async function lojaFalouComCliente(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
  periodoMs: number,
): Promise<boolean> {
  const phone = normalizeBrazilMobile(telefone)?.formatted ?? telefone.replace(/\D/g, "");
  const desde = new Date(Date.now() - periodoMs).toISOString();
  const recentes = (tabela: string) =>
    supabase
      .from(tabela)
      .select("id")
      .eq("owner_id", ownerId)
      .eq("telefone", phone)
      .eq("status", "enviado")
      .gte("enviado_em", desde)
      .limit(1);

  const [logs, marketing] = await Promise.all([recentes("whatsapp_logs"), recentes("marketing_envios")]);
  return !!(logs.data?.length || marketing.data?.length);
}

/** A mensagem que saiu do WhatsApp da loja é uma notificação automática (status/marketing)? */
async function ehMensagemAutomatica(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
  chave: string,
): Promise<boolean> {
  if (!chave) return false;
  const phone = normalizeBrazilMobile(telefone)?.formatted ?? telefone.replace(/\D/g, "");
  const desde = new Date(Date.now() - 3 * 60 * 1000).toISOString();
  const recentes = (tabela: string, coluna: string) =>
    supabase
      .from(tabela)
      .select(coluna)
      .eq("owner_id", ownerId)
      .eq("telefone", phone)
      .gte("enviado_em", desde)
      .limit(10);

  const [logs, marketing] = await Promise.all([
    recentes("whatsapp_logs", "mensagem_enviada"),
    recentes("marketing_envios", "mensagem"),
  ]);
  const textos = [
    ...((logs.data ?? []) as unknown as { mensagem_enviada: string }[]).map((l) => l.mensagem_enviada),
    ...((marketing.data ?? []) as unknown as { mensagem: string }[]).map((m) => m.mensagem),
  ];
  return textos.some((t) => botTextoKey(t || "") === chave);
}

/**
 * Uma mensagem saiu do WhatsApp da loja. Se não foi o robô nem uma notificação automática,
 * foi o dono digitando: ele assumiu a conversa, então o robô sai do pedido em andamento e
 * fica em silêncio (sem boas-vindas na próxima resposta do cliente).
 */
export async function registrarMensagemDaLoja(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
  texto: string,
): Promise<"robo" | "automatica" | "dono"> {
  const phone = normalizePhone(telefone);
  const chave = botTextoKey(texto);
  const lerSessao = () =>
    supabase
      .from("whatsapp_pedido_sessions")
      .select("id, etapa, dados")
      .eq("owner_id", ownerId)
      .eq("telefone", phone)
      .maybeSingle();

  const { data: antes } = await lerSessao();
  if (chave && (antes?.dados as SessionDados | undefined)?.bot_textos?.includes(chave)) return "robo";

  // O log da notificação é gravado logo depois do envio; espera um instante antes de consultar.
  await new Promise((r) => setTimeout(r, 1500));
  const automatica = await ehMensagemAutomatica(supabase, ownerId, telefone, chave);

  const { data } = await lerSessao();
  const dados = (data?.dados ?? { carrinho: [] }) as SessionDados;
  if (chave && dados.bot_textos?.includes(chave)) return "robo";

  const agora = new Date().toISOString();
  const ultima = dados.boas_vindas_em ? Date.parse(dados.boas_vindas_em) : 0;
  const marcadoHaPouco = Date.now() - ultima < 60 * 60 * 1000;

  if (!data) {
    await supabase.from("whatsapp_pedido_sessions").insert({
      owner_id: ownerId,
      telefone: phone,
      etapa: "inicio",
      dados: { carrinho: [], boas_vindas_em: agora },
    });
    return automatica ? "automatica" : "dono";
  }

  if (automatica) {
    // Só lembra que a loja falou com o cliente; não mexe no pedido em andamento.
    if (!marcadoHaPouco) {
      await supabase
        .from("whatsapp_pedido_sessions")
        .update({ dados: { ...dados, boas_vindas_em: agora } })
        .eq("id", data.id);
    }
    return "automatica";
  }

  const emAtendimentoLivre = data.etapa === "inicio" && !dados.bot_ativo && !dados.carrinho?.length;
  if (!emAtendimentoLivre || !marcadoHaPouco) {
    await supabase
      .from("whatsapp_pedido_sessions")
      .update({
        etapa: "inicio",
        dados: {
          carrinho: [],
          sender_name: dados.sender_name,
          boas_vindas_em: agora,
          bot_textos: dados.bot_textos,
        },
        atualizado_em: agora,
      })
      .eq("id", data.id);
  }
  return "dono";
}

/**
 * Grava a sessão só se ninguém a alterou desde a leitura. Evita respostas repetidas quando
 * o cliente manda várias mensagens seguidas e elas são processadas ao mesmo tempo.
 */
export async function atualizarSessaoSeInalterada(
  supabase: SupabaseClient,
  session: WhatsappSession,
  etapa: Etapa,
  dados: SessionDados,
  messageId?: string,
): Promise<boolean> {
  const { data } = await supabase
    .from("whatsapp_pedido_sessions")
    .update({
      etapa,
      dados,
      ultimo_message_id: messageId ?? null,
      atualizado_em: new Date().toISOString(),
    })
    .eq("id", session.id)
    .eq("atualizado_em", session.atualizado_em)
    .select("id");
  return (data?.length ?? 0) > 0;
}

/** Cliente pediu atendente: cria (ou renova) o aviso pendente que aparece no painel. */
export async function registrarPedidoAtendente(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
  clienteNome?: string,
): Promise<void> {
  const phone = normalizePhone(telefone);
  const { data: pendente } = await supabase
    .from("atendimento_solicitacoes")
    .select("id")
    .eq("owner_id", ownerId)
    .eq("telefone", phone)
    .eq("status", "pendente")
    .maybeSingle();

  const { error } = pendente
    ? await supabase
      .from("atendimento_solicitacoes")
      .update({ criado_em: new Date().toISOString(), cliente_nome: clienteNome ?? null })
      .eq("id", pendente.id)
    : await supabase
      .from("atendimento_solicitacoes")
      .insert({ owner_id: ownerId, telefone: phone, cliente_nome: clienteNome ?? null });

  if (error) console.error("registrarPedidoAtendente:", error.message);
}

export async function deleteSession(
  supabase: SupabaseClient,
  ownerId: string,
  telefone: string,
): Promise<void> {
  const phone = normalizePhone(telefone);
  await supabase
    .from("whatsapp_pedido_sessions")
    .delete()
    .eq("owner_id", ownerId)
    .eq("telefone", phone);
}

export async function loadCategorias(
  supabase: SupabaseClient,
  ownerId: string,
) {
  const { data } = await supabase
    .from("categorias")
    .select("id, nome, emoji, ordem")
    .eq("owner_id", ownerId)
    .eq("ativo", true)
    .order("ordem", { ascending: true });
  return data || [];
}

export async function loadProdutos(
  supabase: SupabaseClient,
  ownerId: string,
  categoriaId: string,
) {
  const { data } = await supabase
    .from("produtos")
    .select("id, nome, descricao, preco, preco_promocional, promocao, categoria_id, ordem")
    .eq("owner_id", ownerId)
    .eq("categoria_id", categoriaId)
    .eq("disponivel", true)
    .eq("somente_local", false)
    .order("ordem", { ascending: true });
  return data || [];
}

export async function carrinhoBloqueiaFreteGratis(
  supabase: SupabaseClient,
  ownerId: string,
  produtoIds: string[],
): Promise<boolean> {
  if (!produtoIds.length) return false;

  const { data, error } = await supabase
    .from("produtos")
    .select("id, categorias!inner(exclui_frete_gratis)")
    .eq("owner_id", ownerId)
    .in("id", produtoIds)
    .eq("categorias.exclui_frete_gratis", true)
    .limit(1);

  if (error) {
    console.error("carrinhoBloqueiaFreteGratis:", error.message);
    return false;
  }

  return (data || []).length > 0;
}

export async function loadBairros(
  supabase: SupabaseClient,
  ownerId: string,
) {
  const { data } = await supabase
    .from("bairros_taxas")
    .select("id, nome, taxa, frete_gratis_ativo, frete_gratis_minimo")
    .eq("owner_id", ownerId)
    .eq("ativo", true)
    .order("nome", { ascending: true });
  return data || [];
}

export async function loadClienteByPhone(
  supabase: SupabaseClient,
  telefone: string,
  ownerId: string,
) {
  const phone = normalizePhone(telefone);
  const { data } = await supabase
    .from("clientes")
    .select("id, nome, endereco, numero, complemento, bairro")
    .eq("owner_id", ownerId)
    .eq("telefone", phone)
    .maybeSingle();
  return data;
}

export function produtoPreco(p: {
  preco: number;
  promocao?: boolean;
  preco_promocional?: number | null;
}): number {
  if (p.promocao && p.preco_promocional != null && p.preco_promocional > 0) {
    return Number(p.preco_promocional);
  }
  return Number(p.preco);
}

export function isHamburger(
  categoriaNome: string,
  produtoNome: string,
): boolean {
  const cat = categoriaNome.toLowerCase();
  const prod = produtoNome.toLowerCase();
  return (
    cat.includes("hamburg") ||
    cat.includes("burger") ||
    cat.includes("lanche") ||
    prod.includes("hamburg") ||
    prod.includes("burger")
  );
}

export async function loadGruposProduto(
  supabase: SupabaseClient,
  produtoId: string,
  fallbackAll: boolean,
): Promise<GrupoAdicionalWa[]> {
  const { data: vinculos } = await supabase
    .from("produto_grupos_adicionais")
    .select("grupo_id, ordem")
    .eq("produto_id", produtoId)
    .order("ordem", { ascending: true });

  const linkedIds = (vinculos || []).map((v) => v.grupo_id);

  let grupoIds = linkedIds;
  if (fallbackAll || !linkedIds.length) {
    const { data: todos } = await supabase
      .from("grupos_adicionais")
      .select("id")
      .eq("disponivel", true)
      .order("ordem", { ascending: true });
    const availableIds = (todos || []).map((g) => g.id);
    grupoIds = fallbackAll
      ? Array.from(new Set([...linkedIds, ...availableIds]))
      : linkedIds;
  }

  if (!grupoIds.length) return [];

  const [{ data: grupos }, { data: adicionais }] = await Promise.all([
    supabase
      .from("grupos_adicionais")
      .select("id, nome, obrigatorio, min_escolhas, max_escolhas, ordem")
      .in("id", grupoIds)
      .eq("disponivel", true)
      .order("ordem", { ascending: true }),
    supabase
      .from("adicionais")
      .select("id, grupo_id, nome, preco, disponivel, ordem")
      .in("grupo_id", grupoIds)
      .eq("disponivel", true)
      .order("ordem", { ascending: true }),
  ]);

  const porGrupo = new Map<string, GrupoAdicionalWa["adicionais"]>();
  for (const a of adicionais || []) {
    const list = porGrupo.get(a.grupo_id) || [];
    list.push({
      id: a.id,
      nome: a.nome,
      preco: Number(a.preco),
      disponivel: a.disponivel,
    });
    porGrupo.set(a.grupo_id, list);
  }

  return (grupos || [])
    .map((g) => ({
      id: g.id,
      nome: g.nome,
      obrigatorio: g.obrigatorio,
      min_escolhas: g.min_escolhas,
      max_escolhas: g.max_escolhas,
      adicionais: porGrupo.get(g.id) || [],
    }))
    .filter((g) => g.adicionais.length > 0);
}

export async function createWhatsappOrder(
  supabase: SupabaseClient,
  ownerId: string,
  params: {
    tipo_entrega: string;
    cliente_nome: string;
    cliente_telefone: string;
    endereco: string;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    taxa_entrega: number;
    forma_pagamento: string;
    troco_para: number | null;
    subtotal: number;
    total: number;
    items: CartItemWa[];
  },
): Promise<{ pedido_id: string; cliente_id?: string }> {
  const itemsPayload = params.items.map((item) => ({
    produto_id: item.produto_id,
    quantidade: item.quantidade,
    preco_unitario: item.preco_unitario,
    observacao: item.observacao || null,
    adicionais: item.adicionais.map((a) => ({
      adicional_id: a.adicional_id,
      quantidade: a.quantidade,
      preco_unitario: a.preco_unitario,
    })),
  }));

  const { data, error } = await supabase.rpc("create_whatsapp_delivery_order", {
    p_owner_id: ownerId,
    p_tipo_entrega: params.tipo_entrega,
    p_cliente_nome: params.cliente_nome,
    p_cliente_telefone: params.cliente_telefone,
    p_endereco: params.endereco,
    p_numero: params.numero,
    p_complemento: params.complemento,
    p_bairro: params.bairro,
    p_taxa_entrega: params.taxa_entrega,
    p_forma_pagamento: params.forma_pagamento,
    p_troco_para: params.troco_para,
    p_subtotal: params.subtotal,
    p_total: params.total,
    p_items: itemsPayload,
  });

  if (error) throw new Error(error.message);
  return data as { pedido_id: string; cliente_id?: string };
}

interface HorarioDia {
  dia: number;
  ativo: boolean;
  abertura: string;
  fechamento: string;
}

const BR_TZ = "America/Sao_Paulo";

const normalizeTimeHHMM = (value?: string | null): string => {
  if (!value) return "00:00";
  return String(value).slice(0, 5);
};

const toMinutes = (hhmm: string): number => {
  const [h, m] = normalizeTimeHHMM(hhmm).split(":").map(Number);
  return h * 60 + m;
};

/** Horário atual no fuso do Brasil (mesma base do cardápio público). */
const getBrazilNow = (date = new Date()): { dia: number; cur: number } => {
  const weekdayFmt = new Intl.DateTimeFormat("en-US", { timeZone: BR_TZ, weekday: "short" });
  const timeFmt = new Intl.DateTimeFormat("en-US", {
    timeZone: BR_TZ,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  const dayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6,
  };
  const weekday = weekdayFmt.format(date);
  const timeParts = timeFmt.formatToParts(date);
  const hour = Number(timeParts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(timeParts.find((p) => p.type === "minute")?.value ?? 0);
  return {
    dia: dayMap[weekday] ?? date.getDay(),
    cur: hour * 60 + minute,
  };
};

const getTodaySchedule = (cfg: LojaConfig): HorarioDia => {
  const fallbackAbertura = normalizeTimeHHMM(cfg.hora_abertura) || "18:00";
  const fallbackFechamento = normalizeTimeHHMM(cfg.hora_fechamento) || "23:00";
  const { dia } = getBrazilNow();
  const byDay = new Map<number, HorarioDia>();

  if (Array.isArray(cfg.horario_funcionamento)) {
    for (const raw of cfg.horario_funcionamento) {
      if (!raw || typeof raw !== "object") continue;
      const d = Number((raw as HorarioDia).dia);
      if (!Number.isInteger(d) || d < 0 || d > 6) continue;
      byDay.set(d, {
        dia: d,
        ativo: Boolean((raw as HorarioDia).ativo),
        abertura: normalizeTimeHHMM((raw as HorarioDia).abertura) || fallbackAbertura,
        fechamento: normalizeTimeHHMM((raw as HorarioDia).fechamento) || fallbackFechamento,
      });
    }
  }

  return byDay.get(dia) ?? {
    dia,
    ativo: true,
    abertura: fallbackAbertura,
    fechamento: fallbackFechamento,
  };
};

export function isLojaAberta(cfg: LojaConfig): boolean {
  if (cfg.ativo === false) return false;

  const today = getTodaySchedule(cfg);
  if (!today.ativo) return false;

  const { cur } = getBrazilNow();
  const ini = toMinutes(today.abertura);
  const fim = toMinutes(today.fechamento);
  return fim > ini ? cur >= ini && cur <= fim : cur >= ini || cur <= fim;
}
