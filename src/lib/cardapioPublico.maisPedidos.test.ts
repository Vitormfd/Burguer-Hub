import { describe, expect, it } from "vitest";
import { produtosNaOrdem } from "./cardapioPublico";

const produtos = [{ id: "a" }, { id: "b" }, { id: "c" }];

describe("produtosNaOrdem", () => {
  it("segue a ordem escolhida pelo dono", () => {
    expect(produtosNaOrdem(produtos, ["c", "a"])).toEqual([{ id: "c" }, { id: "a" }]);
  });
  it("ignora produtos que não existem mais ou estão ocultos", () => {
    expect(produtosNaOrdem(produtos, ["x", "b"])).toEqual([{ id: "b" }]);
  });
  it("fica vazia sem escolhas ou antes de o campo existir", () => {
    expect(produtosNaOrdem(produtos, [])).toEqual([]);
    expect(produtosNaOrdem(produtos, undefined)).toEqual([]);
  });
});
