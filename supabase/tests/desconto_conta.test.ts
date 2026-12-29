import { beforeAll, describe, expect, it } from "vitest";
import { type Banco, cadastrar, comoApi, criarBanco } from "./banco";

describe("desconto no fechamento da comanda", () => {
  let db: Banco;
  let owner: string;
  let contaId: string;
  let itemId: string;

  const conta = async () =>
    (await db.query<{ total: string; desconto: string }>("select total, desconto from public.contas where id = $1", [contaId])).rows[0];

  beforeAll(async () => {
    db = await criarBanco();
    owner = await cadastrar(db, "desconto@teste.local");
    const api = (sql: string, p: unknown[] = []) => comoApi<{ id: string }>(db, "authenticated", owner, sql, p);
    const [mesa] = await api("insert into public.mesas (numero) values (1) returning id");
    const [c] = await api("insert into public.contas (mesa_id) values ($1) returning id", [mesa.id]);
    contaId = c.id;
    const [pedido] = await api("insert into public.pedidos (tipo, conta_id) values ('mesa', $1) returning id", [contaId]);
    const [item] = await api(
      "insert into public.pedido_itens (pedido_id, quantidade, preco_unitario) values ($1, 2, 50) returning id", [pedido.id]);
    itemId = item.id;
  });

  it("conta aberta soma os itens, sem desconto", async () => {
    const c = await conta();
    expect([Number(c.total), Number(c.desconto)]).toEqual([100, 0]);
  });

  it("o dono fecha com desconto, e mudar item depois não apaga o desconto", async () => {
    await comoApi(db, "authenticated", owner,
      "update public.contas set status = 'fechada', fechada_em = now(), total = 90, desconto = 10, desconto_percentual = 10 where id = $1", [contaId]);
    await db.query("update public.pedido_itens set quantidade = 1 where id = $1", [itemId]);
    const c = await conta();
    expect([Number(c.total), Number(c.desconto)]).toEqual([40, 10]);
  });

  it("recusa desconto negativo ou acima de 100%", async () => {
    await expect(db.query("update public.contas set desconto = -1 where id = $1", [contaId])).rejects.toThrow(/contas_desconto_valido/);
    await expect(db.query("update public.contas set desconto_percentual = 101 where id = $1", [contaId])).rejects.toThrow(/contas_desconto_valido/);
  });
});
