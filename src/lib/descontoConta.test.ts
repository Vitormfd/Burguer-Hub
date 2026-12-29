import { describe, expect, it } from "vitest";
import { calcularDescontoConta, descontoDoPedido } from "./descontoConta";

describe("calcularDescontoConta", () => {
  it("sem desconto cobra o subtotal, sem sobra de ponto flutuante", () => {
    expect(calcularDescontoConta(0.1 + 0.2, "valor", "")).toEqual({ desconto: 0, percentual: null, total: 0.3, erro: null });
  });

  it("aplica porcentagem arredondando em centavos", () => {
    expect(calcularDescontoConta(99.9, "percentual", "10")).toEqual({ desconto: 9.99, percentual: 10, total: 89.91, erro: null });
    expect(calcularDescontoConta(33.33, "percentual", "12,5")).toMatchObject({ desconto: 4.17, total: 29.16 });
  });

  it("aplica valor fixo com vírgula, ponto ou milhar", () => {
    expect(calcularDescontoConta(50, "valor", "5,50")).toEqual({ desconto: 5.5, percentual: null, total: 44.5, erro: null });
    expect(calcularDescontoConta(50, "valor", "5.50").total).toBe(44.5);
    expect(calcularDescontoConta(2000, "valor", "1.250,90").total).toBe(749.1);
  });

  it("permite cortesia total", () => {
    expect(calcularDescontoConta(80, "percentual", "100")).toMatchObject({ desconto: 80, total: 0, erro: null });
    expect(calcularDescontoConta(80, "valor", "80")).toMatchObject({ total: 0, erro: null });
  });

  it("recusa valores inválidos sem aplicar nada", () => {
    for (const [tipo, texto] of [["percentual", "101"], ["valor", "80,01"], ["valor", "-5"], ["valor", "abc"]] as const) {
      const r = calcularDescontoConta(80, tipo, texto);
      expect(r.erro).toBeTruthy();
      expect(r).toMatchObject({ desconto: 0, total: 80 });
    }
  });
});

describe("descontoDoPedido", () => {
  it("divide o desconto da conta entre os pedidos", () => {
    const conta = { total: 90, desconto: 10 };
    expect(descontoDoPedido(100, conta)).toBe(10);
    expect(descontoDoPedido(60, conta)).toBe(6);
    expect(descontoDoPedido(40, conta)).toBe(4);
  });

  it("é zero sem conta ou sem desconto", () => {
    expect(descontoDoPedido(50, null)).toBe(0);
    expect(descontoDoPedido(50, { total: 50, desconto: 0 })).toBe(0);
  });
});
