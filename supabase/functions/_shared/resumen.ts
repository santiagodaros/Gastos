// Conciliación de resúmenes de tarjeta (PDF) para el bot: lee el PDF, lo cruza con lo cargado
// y arma el reporte. Misma lógica de lectura que la app (galiciaParser.ts).
import { getDocumentProxy } from "https://esm.sh/unpdf@0.12.1";
import { parseGaliciaStatement, type ParsedStatement, type StmtTx } from "./galiciaParser.ts";
import { cap, cicloDe, esCredito, fmtArs, fmtMonto, matchCategoria, matchTarjeta, nombreMes, parseYMD, sumarMes, type Mes, type Tarjeta } from "./core.ts";

/** Renglones del PDF, agrupando por posición vertical (igual que pdfText.ts en la app). */
export async function pdfLines(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocumentProxy(bytes);
  const lines: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const content = await (await pdf.getPage(p)).getTextContent();
    const rows = new Map<number, { x: number; s: string }[]>();
    for (const raw of content.items as { str: string; transform: number[] }[]) {
      if (!raw.str || !raw.str.trim()) continue;
      const y = Math.round(raw.transform[5]);
      if (!rows.has(y)) rows.set(y, []);
      rows.get(y)!.push({ x: raw.transform[4], s: raw.str });
    }
    for (const y of [...rows.keys()].sort((a, b) => b - a)) {
      const line = rows.get(y)!.sort((a, b) => a.x - b.x).map((r) => r.s).join(" ").replace(/\s+/g, " ").trim();
      if (line) lines.push(line);
    }
  }
  return lines;
}

export const leerResumen = async (bytes: Uint8Array): Promise<ParsedStatement | null> => {
  const parsed = parseGaliciaStatement(await pdfLines(bytes));
  return parsed.transacciones.length > 0 ? parsed : null;
};

export interface Pendiente { mes: number; anio: number; tarjeta_id: number | null; tarjetaNombre: string; filas: StmtTx[]; cuotas?: StmtTx[] }
export interface Reporte { texto: string; pendiente: Pendiente | null }

const dias = (a: string, b: string) => Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 86_400_000));
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const r2 = (n: number) => Math.round(n * 100) / 100;

// deno-lint-ignore no-explicit-any
export async function conciliarResumen(db: any, userId: string, tarjetas: Tarjeta[], parsed: ParsedStatement): Promise<Reporte> {
  const t = matchTarjeta(parsed.tarjeta ?? "", tarjetas);
  const hoy = new Date(Date.now() - 3 * 3600_000);
  const venc = parsed.vencimiento ? parseYMD(parsed.vencimiento) : null;
  const mes: Mes = venc ? cicloDe(venc) : sumarMes({ anio: hoy.getUTCFullYear(), mes: hoy.getUTCMonth() + 1 }, 1);
  const mesTxt = `${cap(nombreMes(mes.mes))} ${mes.anio}`;

  const { data: gs } = await db.from("gastos_mensuales").select("id, nombre, monto, moneda, fecha, tarjeta_id")
    .eq("user_id", userId).eq("mes", mes.mes).eq("anio", mes.anio);
  const gastos = ((gs ?? []) as { id: number; nombre: string; monto: number; moneda: string; fecha?: string; tarjeta_id: number | null }[])
    .filter((g) => !t || g.tarjeta_id === t.id || g.tarjeta_id === null);
  const { data: cs } = await db.from("cuotas").select("id, nombre, monto_cuota, moneda, cuota_actual, total_cuotas, mes_inicio, anio_inicio, tarjeta_id")
    .eq("user_id", userId).eq("activa", 1);
  const cuotasApp = ((cs ?? []) as { id: number; nombre: string; monto_cuota: number; moneda: string; cuota_actual: number; total_cuotas: number; mes_inicio: number; anio_inicio: number; tarjeta_id: number | null }[])
    .filter((c) => { const n = c.cuota_actual + (mes.anio - c.anio_inicio) * 12 + (mes.mes - c.mes_inicio); return n >= 1 && n <= c.total_cuotas && (!t || c.tarjeta_id === t.id); });

  const usadoG = new Set<number>(), usadaC = new Set<number>();
  const faltan: StmtTx[] = [], faltanCuotas: StmtTx[] = [];
  let okN = 0;
  for (const tx of parsed.transacciones) {
    if (tx.tipo === "cuota") {
      const c = cuotasApp.find((x) => !usadaC.has(x.id) && x.moneda === tx.moneda && Math.abs(x.monto_cuota - tx.monto) < 1);
      if (c) { usadaC.add(c.id); okN++; } else faltanCuotas.push(tx);
    } else {
      const cand = gastos.filter((g) => !usadoG.has(g.id) && g.moneda === tx.moneda && Math.abs(g.monto - tx.monto) < 0.5)
        .sort((a, b) => dias(a.fecha ?? tx.fecha, tx.fecha) - dias(b.fecha ?? tx.fecha, tx.fecha));
      if (cand.length) { usadoG.add(cand[0].id); okN++; } else faltan.push(tx);
    }
  }
  const cargos = r2(parsed.cargos.reduce((s, c) => s + c.monto, 0));
  const sum = (a: StmtTx[], m: string) => r2(a.filter((x) => x.moneda === m).reduce((s, x) => s + x.monto, 0));
  const leidoArs = sum(parsed.transacciones, "ARS"), leidoUsd = sum(parsed.transacciones, "USD");
  const imp = parsed.consumosImpresos;
  const lecturaOk = !imp || (Math.abs(leidoArs - imp.ars) < 1 && Math.abs(leidoUsd - imp.usd) < 0.05);

  const L: string[] = [];
  L.push(`🧾 <b>Resumen ${esc(parsed.tarjeta ?? "")}</b>${t ? ` → ${esc(t.nombre)}` : " (no encontré la tarjeta en la app)"}`);
  L.push(`📅 Vence ${parsed.vencimiento ? parsed.vencimiento.split("-").reverse().join("/") : "?"} · impacta en <b>${mesTxt}</b>`);
  L.push(lecturaOk
    ? `✅ Leído completo: ${fmtArs(leidoArs)}${leidoUsd ? ` + ${fmtMonto(leidoUsd, "USD")}` : ""} (igual al total impreso)`
    : `⚠️ No pude leer todo: leí ${fmtArs(leidoArs)} y el resumen imprime ${fmtArs(imp!.ars)}. Revisalo en la app.`);
  L.push(`\n✔️ <b>${okN}</b> de ${parsed.transacciones.length} movimientos ya están cargados.`);
  const fila = (x: StmtTx) => `• ${x.fecha.slice(8)}/${x.fecha.slice(5, 7)} ${esc(x.descripcion.slice(0, 28))} · ${fmtMonto(x.monto, x.moneda)}`;
  if (faltan.length) { L.push(`\n❗ <b>Faltan ${faltan.length} compras:</b>`); L.push(...faltan.slice(0, 15).map(fila)); if (faltan.length > 15) L.push(`… y ${faltan.length - 15} más`); }
  if (faltanCuotas.length) { L.push(`\n❗ <b>Cuotas del banco que no tenés cargadas (${faltanCuotas.length}):</b>`); L.push(...faltanCuotas.slice(0, 10).map((x) => `${fila(x)} (${x.cuota ?? ""})`)); L.push("Con el botón se cargan con su mes de inicio calculado (las ya pagadas no se tocan)."); }
  const sobran = gastos.filter((g) => !usadoG.has(g.id) && (!t || g.tarjeta_id === t.id));
  if (sobran.length) { L.push(`\n🔎 En la app y no en el resumen (${sobran.length}):`); L.push(...sobran.slice(0, 8).map((g) => `• ${esc(g.nombre)} · ${fmtMonto(g.monto, g.moneda)}`)); }
  if (cargos) L.push(`\n🧮 Impuestos y cargos del resumen: ${fmtArs(cargos)} (no están cargados; se pueden sumar como un gasto)`);
  if (parsed.percepcionUsd > 0) L.push(`\n💱 Percepción 30% por consumos en USD: ${fmtArs(parsed.percepcionUsd)}. No se paga si los dólares salen de dólares propios (no está en el total en pesos).`);
  if (!faltan.length && !faltanCuotas.length) L.push("\n🎉 No se te pasó nada.");

  const pend = faltan.length > 0 || faltanCuotas.length > 0 || cargos > 0;
  const filas = [...faltan, ...(cargos > 0 ? [{ fecha: parsed.cierre ?? parsed.vencimiento ?? "", descripcion: `Impuestos y cargos ${parsed.tarjeta ?? ""}`.trim(), monto: cargos, moneda: "ARS" as const, tipo: "compra" as const }] : [])];
  return { texto: L.join("\n"), pendiente: pend && t ? { mes: mes.mes, anio: mes.anio, tarjeta_id: t.id, tarjetaNombre: t.nombre, filas, cuotas: faltanCuotas } : null };
}

/** Inserta lo pendiente directo en el mes de impacto del resumen. */
// deno-lint-ignore no-explicit-any
export async function cargarPendiente(db: any, userId: string, cats: { nombre: string }[], tarjetas: Tarjeta[], p: Pendiente): Promise<number> {
  const t = tarjetas.find((x) => x.id === p.tarjeta_id);
  const rows = p.filas.map((f) => ({
    user_id: userId, mes: p.mes, anio: p.anio, nombre: cap(f.descripcion.toLowerCase()).slice(0, 80), monto: f.monto, moneda: f.moneda,
    categoria: matchCategoria(f.descripcion.split(/\s+/), cats).categoria, fecha: f.fecha || null, tarjeta_id: p.tarjeta_id,
    medio: t && esCredito(t) ? "credito" : "debito",
  }));
  if (rows.length) {
    const { error } = await db.from("gastos_mensuales").insert(rows);
    if (error) throw new Error(error.message);
  }
  // Cuotas: «NN/MM» del resumen = cuota NN del mes de impacto → arranca ahí con cuota_actual = NN.
  const cuotas = (p.cuotas ?? []).flatMap((c) => {
    const m = /^(\d{2})\/(\d{2})$/.exec(c.cuota ?? "");
    if (!m) return [];
    return [{
      user_id: userId, nombre: cap(c.descripcion.toLowerCase()).slice(0, 80), monto_cuota: c.monto, moneda: c.moneda,
      cuota_actual: parseInt(m[1]), total_cuotas: parseInt(m[2]), mes_inicio: p.mes, anio_inicio: p.anio, activa: 1,
      tarjeta_id: p.tarjeta_id, categoria: matchCategoria(c.descripcion.split(/\s+/), cats).categoria,
    }];
  });
  if (cuotas.length) {
    const { error } = await db.from("cuotas").insert(cuotas);
    if (error) throw new Error(error.message);
  }
  return rows.length + cuotas.length;
}
