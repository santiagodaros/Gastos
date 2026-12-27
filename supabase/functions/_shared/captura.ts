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


// ── Números dictados («cuatro mil café», «tres mil quinientos», «dos lucas») → dígitos ──
const UNI: Record<string, number> = { cero: 0, un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15, dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veintiun: 21, veintiuno: 21, veintidos: 22, veintitres: 23, veinticuatro: 24, veinticinco: 25, veintiseis: 26, veintisiete: 27, veintiocho: 28, veintinueve: 29 };
const DEC: Record<string, number> = { treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 };
const CEN: Record<string, number> = { cien: 100, ciento: 100, doscientos: 200, trescientos: 300, cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700, ochocientos: 800, novecientos: 900 };
const esNum = (n: string) => n in UNI || n in DEC || n in CEN || n === "mil" || n === "millon" || n === "millones" || n === "luca" || n === "lucas";

export function numerosEnPalabras(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const n = norm(words[i]);
    // «4 mil», «3 lucas», «1,5 millones»: dígito + multiplicador
    const mult = norm(words[i + 1] ?? "");
    if (isNumericTok(words[i]) && (mult === "mil" || mult === "luca" || mult === "lucas" || mult === "millon" || mult === "millones")) {
      out.push(String(parseMonto(words[i])! * (mult.startsWith("mill") ? 1e6 : 1000))); i++; continue;
    }
    if (!esNum(n)) { out.push(words[i]); continue; }
    // corrida de palabras-número
    let j = i, total = 0, cur = 0, magnitud = false; let ant = "";
    while (j < words.length) {
      const w = norm(words[j]);
      if (w === "y" && ant in DEC && esNum(norm(words[j + 1] ?? "")) && norm(words[j + 1]) in UNI) { j++; continue; }
      if (!esNum(w)) break;
      if (w in UNI) cur += UNI[w];
      else if (w in DEC) cur += DEC[w];
      else if (w in CEN) cur += CEN[w];
      else if (w === "mil") { total += (cur || 1) * 1000; cur = 0; magnitud = true; }
      else if (w === "millon" || w === "millones") { total += (cur || 1) * 1e6; cur = 0; magnitud = true; }
      else { total += (cur || 1) * 1000; cur = 0; magnitud = true; } // luca(s)
      ant = w; j++;
    }
    const valor = total + cur;
    const antesDeCuotas = /^cuotas?$/.test(norm(words[j] ?? ""));
    if (magnitud || valor >= 10 || antesDeCuotas) out.push(String(valor)); else out.push(...words.slice(i, j));
    i = j - 1;
  }
  return out;
}
const isNumericTok = (t: string) => parseMonto(t) !== null;

export interface GastoParseado {
  monto: number; detalle: string; categoria: string; moneda: "ARS" | "USD"; cuotas: number;
  fecha?: string; tarjeta?: Tarjeta; medioTxt?: string;
}

export async function parseGastoTexto(ops: Ops, tokens: string[]): Promise<{ ok: true; gasto: GastoParseado } | { ok: false; error: string }> {
  const ts = await ops.tarjetas();
  let words = numerosEnPalabras([...tokens]);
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
