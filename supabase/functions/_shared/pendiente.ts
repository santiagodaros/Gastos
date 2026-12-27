// Bandeja «por confirmar»: interpreta el texto de un SMS / mail / notificación de consumo y lo deja pendiente de tu OK.
import { fmtMonto, hoyAR, isoYMD, matchCategoria, norm, parseMonto, type Ops } from "./core.ts";

export interface Candidato { monto: number | null; moneda: "ARS" | "USD"; comercio: string | null; categoria: string | null; fecha: string | null; tarjeta_id: number | null }

/** ¿Parece el aviso de un consumo (y no una carga tipo «3500 café»)? */
export const pareceConsumo = (t: string) => /\b(compra|consumo|pagaste|pago|d[eé]bito|aprobad[ao]|autorizad[ao]|transacci[oó]n)\b/i.test(t) && /(\$|usd|us\$|u\$s|ars)\s*\d|\d\s*(pesos|ars|usd)/i.test(t);

export async function parseNotificacion(texto: string, ops: Ops): Promise<Candidato> {
  const t = texto.replace(/\s+/g, " ").trim();
  // Varios montos (precio, envío, total, saldo…): se prefiere el que sigue a «total / pagaste / monto…» y se ignoran saldos y límites.
  const reMonto = /(US\$|U\$S|USD|AR\$|ARS|\$)\s*(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/gi;
  const cands = [...t.matchAll(reMonto)].map((x) => ({ m: x, antes: t.slice(Math.max(0, (x.index ?? 0) - 16), x.index ?? 0) }));
  const buenos = cands.filter((c) => !/saldo|disponible|l[ií]mite|env[ií]o|cuota de|dto|descuento|ahorr/i.test(c.antes));
  const m = (buenos.find((c) => /total|pagaste|pag[oó]|monto|importe|compra|consumo|d[eé]bito|abonaste/i.test(c.antes)) ?? buenos[0] ?? cands[0])?.m
    ?? t.match(/()(\d{1,3}(?:[.,]\d{3})+(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)\s*(?:pesos|ars)/i);
  const monto = m ? parseMonto(m[2]) : null;
  const moneda: "ARS" | "USD" = m && /^(US\$|U\$S|USD)$/i.test(m[1]) ? "USD" : "ARS";

  // comercio: «comercio: X», «compra en X», o el primer «en X» que no sea «terminada en 1234»
  let comercio: string | null = null;
  const pats = [/comercio:?\s+([^.,;\n]{2,40}?)(?=\s+(?:por|con|el|de|tarjeta|terminad)|[.,;]|$)/i, /compra(?: aprobada| realizada)? en\s+([^.,;\n]{2,40}?)(?=\s+(?:por|con|el|de|tarjeta|terminad|\$|ARS|USD)|[.,;]|$)/i, /\ben\s+([A-Za-zÁÉÍÓÚÑáéíóúñ][^.,;\n]{1,38}?)(?=\s+(?:por|con|el|de|tarjeta|terminad|\$|ARS|USD)|[.,;]|$)/i];
  for (const p of pats) { const x = t.match(p); if (x && !/^(su|tu|la|cuenta|tarjeta)\b/i.test(x[1])) { comercio = x[1].trim(); break; } }

  const ts = await ops.tarjetas();
  const u4 = t.match(/(?:terminad[ao]|tarjeta|\*{2,}|x{2,})\s*(?:en|:)?\s*(\d{4})\b/i)?.[1];
  const tarjeta = (u4 ? ts.find((x: any) => x.ultimos_4 === u4) : undefined) ?? ts.find((x: any) => norm(t).includes(norm(x.nombre)));

  let fecha: string | null = null;
  const f = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (f) { const y = f[3] ? (f[3].length === 2 ? 2000 + +f[3] : +f[3]) : hoyAR().y; const mm = +f[2], dd = +f[1]; if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) fecha = isoYMD({ y, m: mm, d: dd }); }

  const cats = await ops.categorias();
  const categoria = comercio ? matchCategoria(comercio.split(/\s+/), cats).categoria : null;
  return { monto, moneda, comercio, categoria, fecha, tarjeta_id: tarjeta?.id ?? null };
}

export async function crearPendiente(db: any, userId: string, ops: Ops, texto: string, origen: string) {
  const c = await parseNotificacion(texto, ops);
  const { data, error } = await db.from("gastos_pendientes").insert({ user_id: userId, texto: texto.slice(0, 600), origen, ...c }).select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id as number, ...c };
}

/** Alta directa con datos ya leídos (p. ej. de una captura): resuelve categoría y tarjeta y deja el pendiente. */
export async function crearPendienteLeido(db: any, userId: string, ops: Ops, d: { texto: string; monto: number | null; moneda: "ARS" | "USD"; comercio: string | null; fecha: string | null; ultimos4?: string | null; tarjeta?: string | null }, origen: string) {
  const ts = await ops.tarjetas();
  const t = (d.ultimos4 ? ts.find((x: any) => x.ultimos_4 === d.ultimos4) : undefined) ?? (d.tarjeta ? ts.find((x: any) => norm(x.nombre).includes(norm(d.tarjeta!)) || norm(d.tarjeta!).includes(norm(x.nombre))) : undefined);
  const cats = await ops.categorias();
  const categoria = d.comercio ? matchCategoria(d.comercio.split(/\s+/), cats).categoria : null;
  const c = { monto: d.monto, moneda: d.moneda, comercio: d.comercio, categoria, fecha: d.fecha, tarjeta_id: t?.id ?? null };
  const { data, error } = await db.from("gastos_pendientes").insert({ user_id: userId, texto: d.texto.slice(0, 600), origen, ...c }).select("id").single();
  if (error) throw new Error(error.message);
  return { id: data.id as number, ...c };
}

export async function confirmarPendiente(db: any, userId: string, ops: Ops, id: number) {
  const { data: p } = await db.from("gastos_pendientes").select("*").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!p || p.estado !== "pendiente") throw new Error("ya estaba resuelto");
  if (!(p.monto > 0)) throw new Error("no pude leer el monto: confirmalo desde la app");
  const ts = await ops.tarjetas();
  const r = await ops.cargarGasto({ monto: Number(p.monto), detalle: p.comercio ?? undefined, categoria: p.categoria ?? undefined, moneda: p.moneda, tarjeta: ts.find((t: any) => t.id === p.tarjeta_id)?.nombre, fecha: p.fecha ?? undefined }, "Bandeja");
  await db.from("gastos_pendientes").update({ estado: "confirmado", gasto_id: r.id }).eq("id", id).eq("user_id", userId);
  return r;
}
export async function descartarPendiente(db: any, userId: string, id: number) {
  await db.from("gastos_pendientes").update({ estado: "descartado" }).eq("id", id).eq("user_id", userId);
}

/** Aviso por Telegram con botones Confirmar / Descartar. */
export async function avisarPendiente(botToken: string, chatId: string, id: number, c: Candidato) {
  if (!botToken || !chatId) return;
  const txt = `📥 <b>Por confirmar</b>\n${c.comercio ? c.comercio.replace(/[<&>]/g, "") : "Consumo"} · ${c.monto ? fmtMonto(c.monto, c.moneda) : "monto sin leer"}${c.categoria ? ` · ${c.categoria}` : ""}`;
  const kb = { inline_keyboard: [[{ text: "✅ Confirmar", callback_data: `p:ok:${id}` }, { text: "🗑️ Descartar", callback_data: `p:no:${id}` }]] };
  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: chatId, text: txt, parse_mode: "HTML", reply_markup: kb }) });
}
