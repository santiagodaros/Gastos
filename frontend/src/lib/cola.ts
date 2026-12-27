import { cuotasApi, gastosApi, type CuotaCreate, type GastoMensualCreate } from "../api_client";

/** Cola de cargas hechas sin conexión: se guardan en el teléfono y se suben solas cuando vuelve la red. */
const KEY = "gx-cola-v1";
export type Pendiente =
  | { id: string; tipo: "gasto"; body: GastoMensualCreate; ts: number }
  | { id: string; tipo: "cuota"; body: CuotaCreate; ts: number };

function leer(): Pendiente[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "[]") as Pendiente[]; } catch { return []; }
}
function guardar(l: Pendiente[]) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch { /* sin storage */ } }

export const pendientes = () => leer().length;
export function encolar(p: Omit<Pendiente, "id" | "ts">): number {
  const l = leer(); l.push({ ...p, id: Math.random().toString(36).slice(2), ts: Date.now() } as Pendiente); guardar(l); return l.length;
}
/** ¿El error es de red (no de datos)? Solo esos se encolan. */
export function esErrorDeRed(e: unknown): boolean {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return true;
  const m = e instanceof Error ? e.message : String(e);
  return e instanceof TypeError || /failed to fetch|network|load failed|fetch/i.test(m);
}
/** Sube lo pendiente. Devuelve cuántas se subieron y cuántas quedan. */
export async function vaciar(): Promise<{ subidas: number; quedan: number }> {
  const l = leer(); const quedan: Pendiente[] = []; let subidas = 0;
  for (const p of l) {
    try {
      if (p.tipo === "gasto") await gastosApi.create(p.body); else await cuotasApi.create(p.body);
      subidas++;
    } catch (e) { if (esErrorDeRed(e)) quedan.push(p); /* error de datos: se descarta para no trabar la cola */ }
  }
  guardar(quedan); actualizarBadge(quedan.length);
  return { subidas, quedan: quedan.length };
}
/** Número en el ícono de la app instalada (donde el sistema lo permite). */
export function actualizarBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try { if (n > 0) nav.setAppBadge?.(n); else nav.clearAppBadge?.(); } catch { /* no soportado */ }
}
