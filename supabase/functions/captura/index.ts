// ============================================================
// Endpoint de captura rápida para Siri/Atajos (iPhone), Tasker/HTTP Shortcuts (Android) o cualquier botón.
//
//   POST /functions/v1/captura        {"texto":"3500 café"}  →  carga el gasto
//   GET  /functions/v1/captura?q=resumen|proximos|widget   →  «te queda», sobres y próximos pagos (widget = payload compacto)
//
// Seguridad: usa la service_role key, así que exige un token largo propio (CAPTURA_TOKEN, ≥24 caracteres):
//   · Authorization: Bearer <CAPTURA_TOKEN>   (recomendado)
//   · o el token en la URL: /functions/v1/captura/<CAPTURA_TOKEN>   (para apps que no pueden poner headers)
// Deploy:  supabase functions deploy captura --no-verify-jwt
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cap, fmtMonto, makeOps, mesActual, nombreMes } from "../_shared/core.ts";
import { parseGastoTexto } from "../_shared/captura.ts";
import { avisarPendiente, crearPendiente, pareceConsumo } from "../_shared/pendiente.ts";

const TOKEN = Deno.env.get("CAPTURA_TOKEN") ?? "";
const USER_ID = Deno.env.get("APP_USER_ID") ?? "";
const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const ops = makeOps(db, USER_ID);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8" } });
function igual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function autorizado(req: Request): boolean {
  if (TOKEN.length < 24) return false; // sin token fuerte configurado, nada pasa
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (bearer && igual(bearer, TOKEN)) return true;
  return new URL(req.url).pathname.split("/").filter(Boolean).some((p) => igual(decodeURIComponent(p), TOKEN));
}

Deno.serve(async (req) => {
  if (!autorizado(req)) return json({ error: "unauthorized" }, 401);
  const url = new URL(req.url);

  if (req.method === "GET") {
    const q = url.searchParams.get("q") ?? "resumen";
    if (q === "resumen") {
      const r = await ops.resumenMes(mesActual());
      const sobres = await ops.sobres(mesActual());
      const pasados = sobres.filter((s: any) => s.pct > 100);
      return json({
        mes: `${cap(nombreMes(r.mes.mes))} ${r.mes.anio}`, te_queda: Math.round(r.balance), te_queda_txt: fmtMonto(Math.round(r.balance), "ARS"),
        sobres_pasados: pasados.map((s: any) => ({ sobre: s.sobre, pct: s.pct })),
        mensaje: `Te quedan ${fmtMonto(Math.round(r.balance), "ARS")}.${pasados.length ? ` Sobres pasados: ${pasados.map((s: any) => s.sobre).join(", ")}.` : ""}`,
      });
    }
    if (q === "proximos") return json(await ops.proximosPagos(14));
    // Payload compacto para widgets (Scriptable en iPhone, KWGT en Android) y pantalla de bloqueo
    if (q === "widget") {
      const m = mesActual();
      const [r, sob, prox] = await Promise.all([ops.resumenMes(m), ops.sobres(m), ops.proximosPagos(14)]);
      const sig = prox.find((p: any) => p.estado === "pendiente" && p.tipo !== "cobro" && p.tipo !== "a_cobrar" && p.tipo !== "fin_prueba");
      const peor = [...sob].sort((a: any, b: any) => b.pct - a.pct)[0];
      return json({
        mes: cap(nombreMes(m.mes)), te_queda: Math.round(r.balance), te_queda_txt: fmtMonto(Math.round(r.balance), "ARS"),
        gastado: Math.round(r.total), ingresos: Math.round(r.ingresos),
        sobres: sob.map((s: any) => ({ sobre: s.sobre, pct: s.pct, queda: s.queda, estado: s.estado })),
        sobre_critico: peor ? { sobre: peor.sobre, pct: peor.pct, estado: peor.estado } : null,
        proximo_pago: sig ? { titulo: sig.titulo, fecha: sig.fecha, monto: Math.round(sig.monto), moneda: sig.moneda } : null,
        actualizado: new Date().toISOString(),
      });
    }
    return json({ error: "q desconocido (resumen | proximos | widget)" }, 400);
  }

  if (req.method !== "POST") return json({ error: "método no permitido" }, 405);
  let body: any;
  try { body = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  const texto = String(body?.texto ?? "").trim();
  if (!texto) return json({ error: "Falta «texto»" }, 400);

  // Aviso de consumo (SMS del banco, mail, notificación): va a la bandeja «por confirmar» en vez de cargarse directo.
  // Se activa con "pendiente": true, o solo si el texto parece el aviso de una compra.
  if (body?.pendiente === true || (body?.pendiente !== false && pareceConsumo(texto))) {
    try {
      const c = await crearPendiente(db, USER_ID, ops, texto, String(body?.origen ?? "atajo").slice(0, 20));
      await avisarPendiente(Deno.env.get("TELEGRAM_BOT_TOKEN") ?? "", Deno.env.get("TELEGRAM_ALLOWED_CHAT_ID") ?? "", c.id, c);
      return json({ ok: true, pendiente: true, id: c.id, mensaje: `Quedó por confirmar${c.monto ? `: ${fmtMonto(c.monto, c.moneda)}${c.comercio ? ` en ${c.comercio}` : ""}` : ""}. Confirmalo en la app o en Telegram.`, candidato: c });
    } catch (e) { return json({ ok: false, error: (e as Error).message }, 500); }
  }

  // varias cargas separadas por salto de línea o ";"
  const lineas = texto.split(/[\n;]+/).map((l) => l.trim()).filter(Boolean).slice(0, 10);
  const resultados: unknown[] = []; const frases: string[] = [];
  for (const linea of lineas) {
    const p = await parseGastoTexto(ops, linea.split(/\s+/));
    if (!p.ok) { resultados.push({ ok: false, texto: linea, error: p.error }); frases.push(`No entendí «${linea}»: ${p.error}.`); continue; }
    const g = p.gasto;
    try {
      const r = await ops.cargarGasto({ monto: g.monto, detalle: g.detalle || undefined, categoria: g.categoria, moneda: g.moneda, tarjeta: g.tarjeta?.nombre ?? g.medioTxt, cuotas: g.cuotas, fecha: g.fecha }, "Atajo");
      const mf = fmtMonto(g.monto, g.moneda);
      resultados.push({ ok: true, id: r.id, tipo: r.tipo, nombre: r.nombre, categoria: r.categoria, monto: g.monto, impacta_en: `${nombreMes(r.impacto.mes.mes)} ${r.impacto.mes.anio}` });
      frases.push(r.tipo === "cuotas" ? `Cargué ${g.cuotas} cuotas de ${fmtMonto(r.impacto.montoCuota, g.moneda)} de ${r.nombre}. Impacta en ${nombreMes(r.impacto.mes.mes)}.` : `Cargué ${mf} en ${r.categoria}. Impacta en ${nombreMes(r.impacto.mes.mes)}.`);
    } catch (e) { resultados.push({ ok: false, texto: linea, error: (e as Error).message }); frases.push(`No pude cargar «${linea}»: ${(e as Error).message}`); }
  }
  return json({ ok: resultados.every((r: any) => r.ok), mensaje: frases.join(" "), resultados });
});
