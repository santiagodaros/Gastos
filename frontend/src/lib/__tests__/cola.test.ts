import { beforeEach, describe, expect, it, vi } from "vitest";

// localStorage mínimo para el entorno de node
const mem = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
vi.stubGlobal("navigator", { onLine: true });
vi.mock("../../api_client", () => ({ gastosApi: { create: vi.fn() }, cuotasApi: { create: vi.fn() } }));

import { encolar, esErrorDeRed, pendientes, vaciar } from "../cola";
import { gastosApi } from "../../api_client";

const body = { mes: 12, anio: 2026, nombre: "x", monto: 1, categoria: "c", moneda: "ARS" } as never;

describe("cola sin conexión", () => {
  beforeEach(() => { mem.clear(); vi.clearAllMocks(); });
  it("encola y cuenta", () => { encolar({ tipo: "gasto", body }); encolar({ tipo: "gasto", body }); expect(pendientes()).toBe(2); });
  it("sube lo pendiente cuando hay red", async () => {
    (gastosApi.create as ReturnType<typeof vi.fn>).mockResolvedValue({});
    encolar({ tipo: "gasto", body });
    expect(await vaciar()).toEqual({ subidas: 1, quedan: 0 });
    expect(pendientes()).toBe(0);
  });
  it("si sigue sin red, lo deja en la cola", async () => {
    (gastosApi.create as ReturnType<typeof vi.fn>).mockRejectedValue(new TypeError("Failed to fetch"));
    encolar({ tipo: "gasto", body });
    expect(await vaciar()).toEqual({ subidas: 0, quedan: 1 });
  });
  it("un error de datos no traba la cola", async () => {
    (gastosApi.create as ReturnType<typeof vi.fn>).mockRejectedValue(new Error("violates check constraint"));
    encolar({ tipo: "gasto", body });
    expect((await vaciar()).quedan).toBe(0);
  });
  it("distingue error de red", () => { expect(esErrorDeRed(new TypeError("Failed to fetch"))).toBe(true); expect(esErrorDeRed(new Error("duplicate key"))).toBe(false); });
});
