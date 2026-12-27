// Interpreta una carga en texto libre: "nafta 8000", "heladera 600000 visa 6c", "café 3500 ayer", "apple 20 usd".
// Lo usan el bot de Telegram y el endpoint `captura` (Siri / Atajos / Tasker).
import { hoyAR, isoYMD, matchCategoria, matchTarjeta, norm, parseMonto, type Ops, type Tarjeta } from "./core.ts";

export const MONEDA_TOKENS = new Set(["usd", "u$s", "u$d", "us$", "dolar", "dolares"]);
export const isNumeric = (t: string) => parseMonto(t) !== null;

function fechaDe(words: string[]): { fecha?: string; words: string[] } {
  const h = hoyAR();
  const rest: string[] = []; let fecha: string | undefined;
  for (const w of words) {
    const n = norm(w);
    if (n === "ayer" || n === "anteayer") {
      const d = new Date(Date.UTC(h.y, h.m - 1, h.d - (n === "ayer" ? 1 : 2)));
      fecha = isoYMD({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() });
    } else if (n === "hoy") fecha = isoYMD(h);
    else rest.push(w);
  }
  return { fecha, words: rest };
}

export interface GastoParseado {
  monto: number; detalle: string; categoria: string; moneda: "ARS" | "USD"; cuotas: number;
  fecha?: string; tarjeta?: Tarjeta; medioTxt?: string;
}

export async function parseGastoTexto(ops: Ops, tokens: string[]): Promise<{ ok: true; gasto: GastoParseado } | { ok: false; error: string }> {
  const ts = await ops.tarjetas();
  let words = [...tokens];
  let moneda: "ARS" | "USD" = "ARS";
  words = words.filter((w) => { if (MONEDA_TOKENS.has(norm(w))) { moneda = "USD"; return false; } return true; });
  const f = fechaDe(words); words = f.words;
  // cuotas: "6c", "6x", "x6", "en 6 cuotas", "6 cuotas"
  let cuotas = 1;
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const n = norm(words[i]);
    const m = n.match(/^(\d{1,2})(c|x|cuotas?)$/) ?? n.match(/^[cx](\d{1,2})$/);
    if (m) { cuotas = parseInt(m[1]); continue; }
    if (/^\d{1,2}$/.test(n) && /^cuotas?$/.test(norm(words[i + 1] ?? ""))) { cuotas = parseInt(n); i++; continue; }
    if (n === "en" && /^cuotas?$/.test(norm(words[i + 2] ?? "")) && /^\d{1,2}$/.test(norm(words[i + 1] ?? ""))) { cuotas = parseInt(words[i + 1]); i += 2; continue; }
    out.push(words[i]);
  }
  words = out;
  // tarjeta: "con visa", "visa", "efectivo"
  let tarjeta: Tarjeta | undefined; let medioTxt: string | undefined;
  const sin: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const n = norm(words[i]);
    if (n === "efectivo" || n === "debito") { medioTxt = n; continue; }
    if (n === "con" && words[i + 1]) { const t = matchTarjeta(words[i + 1], ts); if (t) { tarjeta = t; i++; continue; } }
    const t = n.length >= 3 ? ts.find((x) => norm(x.nombre) === n || norm(x.nombre).split(/\s+/).includes(n)) : undefined;
    if (t && !tarjeta) { tarjeta = t; continue; }
    sin.push(words[i]);
  }
  words = sin;
  let monto: number | null = null;
  const rest: string[] = [];
  for (const t of words) { if (monto === null && isNumeric(t)) monto = parseMonto(t); else rest.push(t); }
  if (monto === null || monto <= 0) return { ok: false, error: "No encontré el monto" };
  const cats = await ops.categorias();
  const { categoria, usedIndex } = matchCategoria(rest, cats);
  const detalle = rest.filter((_, i) => i !== usedIndex).join(" ").trim();
  return { ok: true, gasto: { monto, detalle, categoria, moneda, cuotas, fecha: f.fecha, tarjeta, medioTxt } };
}
