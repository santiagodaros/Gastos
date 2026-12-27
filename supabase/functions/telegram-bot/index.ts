// ============================================================
// Telegram Bot — carga rápida y consultas en lenguaje natural.
// Supabase Edge Function (Deno). Recibe el webhook de Telegram.
//
// · Comandos y cargas simples: se resuelven acá, sin costo ("nafta 8000").
// · Lenguaje natural ("compré una heladera de 600 lucas en 6 cuotas con la visa",
//   "¿cuánto llevo gastado en comida?"): si hay ANTHROPIC_API_KEY, Claude usa las
//   mismas herramientas que el MCP. Sin la key, el bot sigue andando con comandos.
//
// Seguridad: solo responde al ALLOWED_CHAT_ID (whitelist) — usa la service_role key.
// Deploy:  supabase functions deploy telegram-bot --no-verify-jwt
// ============================================================

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  cap, cicloDe, esCredito, explicarImpacto, fmtArs, fmtMonto, hoyAR, isoYMD, makeOps, matchCategoria, matchTarjeta, mesActual, nombreMes,
  norm, parseMonto, sumarMes, ultimoHabil, type Mes, type Tarjeta,
} from "../_shared/core.ts";
import { makeTools } from "../_shared/tools.ts";
import { confirmarPendiente, descartarPendiente } from "../_shared/pendiente.ts";
import { MONEDA_TOKENS, isNumeric, parseGastoTexto } from "../_shared/captura.ts";
import { cargarPendiente, conciliarResumen, leerResumen, type Pendiente } from "../_shared/resumen.ts";

const SUPABASE_URL      = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BOT_TOKEN         = Deno.env.get("TELEGRAM_BOT_TOKEN")!;
const ALLOWED_CHAT_ID   = Deno.env.get("TELEGRAM_ALLOWED_CHAT_ID") ?? "";
const APP_USER_ID       = Deno.env.get("APP_USER_ID")!;
const WEBHOOK_SECRET    = Deno.env.get("TELEGRAM_WEBHOOK_SECRET") ?? "";
const CRON_SECRET       = Deno.env.get("CRON_SECRET") ?? ""; // secreto propio del cron de alertas (no el del webhook de Telegram)
const ANTHROPIC_KEY     = Deno.env.get("ANTHROPIC_API_KEY") ?? "";
const LLM_MODEL         = Deno.env.get("BOT_LLM_MODEL") ?? "claude-haiku-5-5";

const db = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } });
const ops = makeOps(db, APP_USER_ID);

type Undo = { code: "g" | "c"; id: number };
type Result = { ok: boolean; text: string; short: string; undo?: Undo };

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const mesTxt = (m: Mes) => `${cap(nombreMes(m.mes))} ${m.anio}`;

// ── Telegram API ──────────────────────────────────────────────
async function tg(method: string, body: Record<string, unknown>) {
  return await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}
const sendMessage = (chatId: number | string, text: string, replyMarkup?: unknown) =>
  tg("sendMessage", { chat_id: chatId, text, parse_mode: "HTML", ...(replyMarkup ? { reply_markup: replyMarkup } : {}) });
const answerCallback = (id: string, text?: string) => tg("answerCallbackQuery", { callback_query_id: id, text });
const editMessageText = (chatId: number, messageId: number, text: string) =>
  tg("editMessageText", { chat_id: chatId, message_id: messageId, text, parse_mode: "HTML" });
const undoKb = (code: "g" | "c", id: number) => ({ inline_keyboard: [[{ text: "↩️ Deshacer", callback_data: `u:${code}:${id}` }]] });

const HELP = `<b>Bot de Gastos</b>

💬 <b>Hablame normal</b> (si está activado el modo inteligente):
<i>«compré una heladera de 600 lucas en 6 cuotas con la visa»</i>
<i>«¿cuánto llevo gastado en comida?»</i>
<i>«si compro hoy con la visa, ¿cuándo me impacta?»</i>

🧾 <b>Resumen de tarjeta</b>: mandame el PDF (sin epígrafe o con «resumen») y te digo qué falta cargar.

💸 <b>Gasto rápido</b>
<code>nafta 8000</code> · <code>12500 super compra del finde</code> · <code>apple 20 usd</code>
<code>heladera 600000 visa 6c</code>  (tarjeta + 6 cuotas)
<code>café 3500 ayer</code>
Una carga por línea para varias de una.

💰 <code>ingreso sueldo 500000</code>
🧾 <code>cuota heladera 15000 12</code> (cuotas ya en curso)
📎 Foto de un ticket sin texto: lo leo y lo cargo (con modo inteligente). Con monto en el epígrafe, lo uso tal cual.

📊 /mes · /hoy · /sobres · /cuotas · /proximos · /metas · /ultimo · /tarjetas · /ayuda

Cada carga te dice <b>en qué mes impacta</b> y trae ↩️ Deshacer.`;

// ── Carga determinística ("nafta 8000 visa 6c ayer"): ver _shared/captura.ts ──
async function cargarGasto(tokens: string[]): Promise<Result> {
  const p = await parseGastoTexto(ops, tokens);
  if (!p.ok) return { ok: false, text: "⚠️ No encontré el monto. Ej: <code>nafta 8000</code>", short: "sin monto" };
  const { monto, detalle, categoria, moneda, cuotas, fecha: fechaP, tarjeta, medioTxt } = p.gasto;
  const f = { fecha: fechaP };
  try {
    const r = await ops.cargarGasto({ monto, detalle: detalle || undefined, categoria, moneda, tarjeta: tarjeta?.nombre ?? medioTxt, cuotas, fecha: f.fecha }, "Telegram");
    const mf = fmtMonto(monto, moneda);
    const enCuotas = r.tipo === "cuotas";
    const head = enCuotas ? `✅ <b>${cuotas} cuotas</b> de ${fmtMonto(r.impacto.montoCuota, moneda)} · ${esc(r.nombre)} (${mf})` : `✅ <b>Gasto</b> ${mf} · ${esc(r.categoria)} · ${esc(r.nombre)}`;
    return {
      ok: true,
      text: `${head}\n📅 <b>Impacta en ${mesTxt(r.impacto.mes)}</b>${r.impacto.ultimaCuota ? ` (hasta ${mesTxt(r.impacto.ultimaCuota)})` : ""}\n<i>${esc(r.impacto.texto)}</i>`,
      short: `${r.nombre} · ${mf} → ${cap(nombreMes(r.impacto.mes.mes))}`,
      undo: { code: enCuotas ? "c" : "g", id: r.id },
    };
  } catch (e) { return { ok: false, text: `❌ ${esc((e as Error).message)}`, short: `error: ${detalle || categoria}` }; }
}

async function cargarIngreso(tokens: string[]): Promise<Result> {
  const mes = mesActual();
  let campo: "sueldo" | "otros" = "sueldo"; let monto: number | null = null;
  for (const t of tokens) {
    const tn = norm(t);
    if (tn === "sueldo") campo = "sueldo"; else if (tn === "otros" || tn === "otro") campo = "otros";
    else if (monto === null && isNumeric(t)) monto = parseMonto(t);
  }
  if (monto === null || monto < 0) return { ok: false, text: "⚠️ Ej: <code>ingreso sueldo 500000</code>", short: "sin monto" };
  try {
    await ops.cargarIngreso(campo, monto, mes, "Telegram");
    const mf = fmtArs(monto);
    return { ok: true, text: `✅ <b>Ingreso</b> (${campo}) ${mf} · para ${mesTxt(mes)}`, short: `Ingreso ${campo} ${mf}` };
  } catch (e) { return { ok: false, text: `❌ ${esc((e as Error).message)}`, short: "error ingreso" }; }
}

// "cuota heladera 15000 12" → cuotas ya en curso, desde el mes actual, sin tarjeta
async function cargarCuota(tokens: string[]): Promise<Result> {
  const mes = mesActual();
  let moneda: "ARS" | "USD" = "ARS";
  const words = tokens.filter((w) => { if (MONEDA_TOKENS.has(norm(w))) { moneda = "USD"; return false; } return true; });
  const nums = words.filter(isNumeric);
  if (nums.length < 2) return { ok: false, text: "⚠️ Ej: <code>cuota heladera 15000 12</code>", short: "cuota inválida" };
  const total = Math.round(parseMonto(nums[nums.length - 1])!);
  const monto = parseMonto(nums[nums.length - 2])!;
  let removed = 0;
  const nombre = words.filter((t) => {
    if (removed < 2 && (t === nums[nums.length - 1] || t === nums[nums.length - 2]) && isNumeric(t)) { removed++; return false; }
    return true;
  }).join(" ").trim();
  if (!nombre) return { ok: false, text: "⚠️ Falta el nombre. Ej: <code>cuota heladera 15000 12</code>", short: "sin nombre" };
  if (monto <= 0 || total <= 0) return { ok: false, text: "⚠️ Monto y total deben ser > 0.", short: "cuota inválida" };
  const { data, error } = await db.from("cuotas").insert({
    user_id: APP_USER_ID, nombre: cap(nombre), monto_cuota: monto, cuota_actual: 1, total_cuotas: total,
    mes_inicio: mes.mes, anio_inicio: mes.anio, activa: 1, moneda, categoria: "Sin categoría", tarjeta_id: null,
  }).select("id").single();
  if (error) return { ok: false, text: `❌ ${esc(error.message)}`, short: `error: ${nombre}` };
  const mf = fmtMonto(monto, moneda);
  await ops.notificar("Cuota por Telegram", `${nombre} · ${mf} × ${total}`, "cuotas", data.id);
  const fin = sumarMes(mes, total - 1);
  return {
    ok: true,
    text: `✅ <b>Cuota</b> ${esc(nombre)} · ${mf} × ${total}\n📅 <b>Impacta desde ${mesTxt(mes)}</b> hasta ${mesTxt(fin)}.`,
    short: `Cuota ${nombre} ${mf}×${total}`, undo: { code: "c", id: data.id },
  };
}

const responder = (chatId: number, r: Result) =>
  sendMessage(chatId, r.text, r.ok && r.undo ? undoKb(r.undo.code, r.undo.id) : undefined);

// ── Comprobantes (foto/PDF) ───────────────────────────────────
async function uploadComprobante(fileId: string, mime?: string): Promise<string | null> {
  const info = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/getFile?file_id=${fileId}`).then((r) => r.json());
  const filePath: string | undefined = info?.result?.file_path;
  if (!filePath) return null;
  const buf = await (await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${filePath}`)).arrayBuffer();
  const bytes = new Uint8Array(buf);
  const ext = (filePath.split(".").pop() || "jpg").toLowerCase();
  const path = `${APP_USER_ID}/${Date.now()}.${ext}`;
  const { error } = await db.storage.from("comprobantes").upload(path, bytes, { contentType: mime || (ext === "pdf" ? "application/pdf" : "image/jpeg"), upsert: false });
  return error ? null : path;
}

// ── Resumen de tarjeta (PDF): lo concilia contra lo cargado ───
async function descargarTelegram(fileId: string): Promise<Uint8Array | null> {
  const r = await (await tg("getFile", { file_id: fileId })).json();
  const path = r?.result?.file_path;
  if (!path) return null;
  const res = await fetch(`https://api.telegram.org/file/bot${BOT_TOKEN}/${path}`);
  return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
}

/** true si era un resumen y ya respondió; false → seguir como comprobante. */
async function handleResumen(msg: any, chatId: number): Promise<boolean> {
  const doc = msg.document;
  if (!doc || !(doc.mime_type === "application/pdf" || /\.pdf$/i.test(doc.file_name ?? ""))) return false;
  const cap0 = norm((msg.caption ?? "").trim());
  if (cap0 && !cap0.startsWith("resumen")) return false; // PDF con monto en el epígrafe = comprobante
  try {
    const bytes = await descargarTelegram(doc.file_id);
    const parsed = bytes ? await leerResumen(bytes) : null;
    if (!parsed) return false;
    const rep = await conciliarResumen(db, APP_USER_ID, await ops.tarjetas(), parsed);
    let kb: unknown;
    if (rep.pendiente) {
      const id = crypto.randomUUID();
      const { error } = await db.storage.from("comprobantes").upload(`resumen-pend/${id}.json`, new Blob([JSON.stringify(rep.pendiente)], { type: "application/json" }));
      if (!error) kb = { inline_keyboard: [[{ text: `➕ Cargar ${rep.pendiente.filas.length + (rep.pendiente.cuotas?.length ?? 0)} faltantes en ${rep.pendiente.tarjetaNombre}`, callback_data: `r:${id}` }]] };
    }
    await sendMessage(chatId, rep.texto, kb);
    return true;
  } catch (e) {
    console.error("resumen:", (e as Error).message);
    await sendMessage(chatId, `⚠️ No pude leer el resumen (${esc((e as Error).message)}). Usá «Conciliar resumen» en la app.`);
    return true;
  }
}


/** Foto de un ticket/comprobante sin epígrafe: Claude lee comercio, monto y fecha y se carga como gasto (con Deshacer). */
async function handleTicket(msg: any, chatId: number) {
  try {
    const fileId: string = msg.photo[msg.photo.length - 1].file_id;
    const bytes = await descargarTelegram(fileId);
    if (!bytes) throw new Error("no pude bajar la foto");
    let bin = ""; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const cats = (await ops.categorias()).map((c) => c.nombre);
    const hoy = isoYMD(hoyAR());
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: LLM_MODEL, max_tokens: 300, messages: [{ role: "user", content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: btoa(bin) } },
        { type: "text", text: `Es la foto de un ticket o comprobante de compra. Respondé SOLO un JSON: {"comercio":string,"monto":number,"moneda":"ARS"|"USD","fecha":"YYYY-MM-DD"|null,"categoria":string|null}. El monto es el TOTAL pagado (número, sin símbolos). categoria debe ser una de: ${cats.join(", ")} (o null). Hoy es ${hoy}. Si no es un ticket legible, respondé {"error":"motivo"}.` },
      ] }] }),
    });
    const data = await r.json();
    const txt: string = data?.content?.[0]?.text ?? "";
    const j = JSON.parse(txt.slice(txt.indexOf("{"), txt.lastIndexOf("}") + 1));
    if (j.error || !(j.monto > 0)) { await sendMessage(chatId, `🧾 No pude leer el total del ticket${j.error ? ` (${esc(String(j.error))})` : ""}. Reenvialo con el monto en el epígrafe, ej: <code>12500 super</code>`); return; }
    const categoria = cats.includes(j.categoria) ? j.categoria : matchCategoria([String(j.comercio ?? "")], await ops.categorias()).categoria;
    const comprobante = await uploadComprobante(fileId);
    const g = await ops.cargarGasto({ monto: Number(j.monto), detalle: String(j.comercio ?? "").slice(0, 60) || undefined, categoria, moneda: j.moneda === "USD" ? "USD" : "ARS", fecha: /^\d{4}-\d{2}-\d{2}$/.test(j.fecha ?? "") ? j.fecha : undefined }, "Telegram");
    if (comprobante) await db.from("gastos_mensuales").update({ comprobante_url: comprobante }).eq("id", g.id);
    await sendMessage(chatId, `🧾 <b>Leí el ticket</b>: ${esc(String(j.comercio ?? "—"))} · ${fmtMonto(Number(j.monto), j.moneda === "USD" ? "USD" : "ARS")} · ${esc(g.categoria)}\n📅 <b>Impacta en ${mesTxt(g.impacto.mes)}</b>${comprobante ? " · 📎 comprobante guardado" : ""}\n<i>Si algo no coincide, tocá Deshacer y cargalo a mano.</i>`, undoKb("g", g.id));
  } catch (e) { await sendMessage(chatId, `⚠️ No pude leer el ticket (${esc((e as Error).message)}). Reenvialo con el monto en el epígrafe.`); }
}

async function handleComprobante(msg: any, chatId: number) {
  if (await handleResumen(msg, chatId)) return;
  const caption = (msg.caption ?? "").trim();
  if (!caption && msg.photo && ANTHROPIC_KEY) { await handleTicket(msg, chatId); return; }
  if (!caption) { await sendMessage(chatId, "📎 Recibí el comprobante. Reenvialo con el monto en el epígrafe, ej: <code>50000 alquiler</code>"); return; }
  let tokens: string[] = caption.split(/\s+/);
  let medio: string | undefined;
  if (["transferencia", "transf"].includes(norm(tokens[0]))) { medio = "transferencia"; tokens = tokens.slice(1); }
  let monto: number | null = null; const rest: string[] = [];
  for (const t of tokens) { if (monto === null && isNumeric(t)) monto = parseMonto(t); else rest.push(t); }
  const moneda: "ARS" | "USD" = rest.some((w) => MONEDA_TOKENS.has(norm(w))) ? "USD" : "ARS";
  const words = rest.filter((w) => !MONEDA_TOKENS.has(norm(w)));
  if (monto === null || monto <= 0) { await sendMessage(chatId, "⚠️ No encontré el monto en el epígrafe. Ej: <code>50000 alquiler</code>"); return; }

  const cats = await ops.categorias();
  const { categoria, usedIndex } = matchCategoria(words, cats);
  const detalle = words.filter((_, i) => i !== usedIndex).join(" ").trim();
  const fileId: string | undefined = msg.photo?.[msg.photo.length - 1]?.file_id ?? msg.document?.file_id;
  const comprobante = fileId ? await uploadComprobante(fileId, msg.document?.mime_type) : null;
  try {
    const r = await ops.cargarGasto({ monto, detalle: detalle || undefined, categoria, moneda, medio }, "Telegram");
    if (comprobante) await db.from("gastos_mensuales").update({ comprobante_url: comprobante }).eq("id", r.id);
    await sendMessage(chatId,
      `✅ <b>${medio === "transferencia" ? "Transferencia" : "Gasto"}</b> ${fmtMonto(monto, moneda)} · ${esc(r.categoria)} · ${esc(r.nombre)}\n📅 <b>Impacta en ${mesTxt(r.impacto.mes)}</b>${comprobante ? " · 📎 comprobante guardado" : ""}`,
      undoKb("g", r.id));
  } catch (e) { await sendMessage(chatId, `❌ Error: ${esc((e as Error).message)}`); }
}

// ── Consultas ─────────────────────────────────────────────────
async function handleMes(chatId: number) {
  const mes = mesActual();
  const r = await ops.resumenMes(mes);
  let txt = `📊 <b>${mesTxt(mes)}</b> (mes de cobro)\n`;
  txt += `Ingresos cobrados: <b>${fmtArs(r.ingresos)}</b>${r.a_cobrar > 0 ? ` (+ ${fmtArs(r.a_cobrar)} a cobrar, no incluido)` : ""}\nGastos: <b>${fmtArs(r.total)}</b>\n`;
  txt += `  ·  fijos ${fmtArs(r.fijos)} · del mes ${fmtArs(r.mensuales)} · cuotas ${fmtArs(r.cuotas)}${r.resumenes > 0 ? ` · resúmenes pagados ${fmtArs(r.resumenes)}` : ""}\n`;
  if (r.ahorro) txt += `Ahorro en metas: <b>${fmtArs(r.ahorro)}</b>\n`;
  txt += `💰 Te ${r.balance >= 0 ? "queda" : "excediste en"}: <b>${fmtArs(Math.abs(r.balance))}</b>`;
  if (r.usd_propios > 0) txt += `\nPagado con dólares propios: US$ ${r.usd_propios.toFixed(2)} (no resta pesos)`;
  await sendMessage(chatId, txt);
}

async function handleHoy(chatId: number) {
  const { data } = await db.from("gastos_mensuales").select("nombre, monto, moneda").eq("user_id", APP_USER_ID).eq("fecha", isoYMD(hoyAR())).order("id");
  if (!data || data.length === 0) { await sendMessage(chatId, "🗓️ Hoy no cargaste nada."); return; }
  const totalArs = data.reduce((s: number, g: any) => s + (g.moneda === "USD" ? 0 : g.monto), 0);
  await sendMessage(chatId, `🗓️ <b>Hoy</b> (${data.length})\n${data.map((g: any) => `• ${esc(g.nombre)} · ${fmtMonto(g.monto, g.moneda)}`).join("\n")}\n\nTotal ARS: <b>${fmtArs(totalArs)}</b>`);
}

async function handleUltimo(chatId: number) {
  const { data } = await db.from("gastos_mensuales").select("id, nombre, monto, moneda, categoria, fecha, mes, anio")
    .eq("user_id", APP_USER_ID).order("id", { ascending: false }).limit(1).maybeSingle();
  if (!data) { await sendMessage(chatId, "No hay movimientos cargados."); return; }
  const [, m, d] = String(data.fecha ?? "").split("-");
  await sendMessage(chatId, `🕓 <b>Último</b>: ${esc(data.nombre)} · ${fmtMonto(data.monto, data.moneda)} · ${esc(data.categoria)}${d ? ` · ${d}/${m}` : ""} · impacta en ${mesTxt({ mes: data.mes, anio: data.anio })}`, undoKb("g", data.id));
}

async function handleCuotas(chatId: number) {
  const mes = mesActual();
  const cu = await ops.cuotasDelMes(mes);
  const ts = await ops.tarjetas();
  if (cu.length === 0) { await sendMessage(chatId, `🧾 No tenés cuotas en ${mesTxt(mes)} 🎉`); return; }
  const total = cu.reduce((s, c) => s + (c.moneda === "USD" ? 0 : c.monto_cuota), 0);
  const lineas = cu.map((c) => {
    const t = ts.find((x) => x.id === c.tarjeta_id);
    return `• ${esc(c.nombre)} · ${fmtMonto(c.monto_cuota, c.moneda)} · ${c.numero}/${c.total_cuotas}${t ? ` · 💳 ${esc(t.nombre)}` : ""}`;
  }).join("\n");
  await sendMessage(chatId, `🧾 <b>Cuotas de ${mesTxt(mes)}</b> (${cu.length})\n${lineas}\n\nTotal ARS: <b>${fmtArs(total)}</b>`);
}

async function handleSobres(chatId: number) {
  const ss = await ops.sobres(mesActual());
  if (!ss.length) { await sendMessage(chatId, "No tenés sobres configurados (Configuración → Sobres)."); return; }
  await sendMessage(chatId, `✉️ <b>Sobres de ${mesTxt(mesActual())}</b>\n` + ss.map((s: any) => {
    const p = s.pct;
    return `${p > 100 ? "🔴" : p >= 80 ? "🟡" : "🟢"} ${esc(s.sobre)}: ${fmtArs(s.gastado)} de ${fmtArs(s.presupuesto)} (${p}%) · ${s.queda >= 0 ? `queda ${fmtArs(s.queda)}` : `te pasaste ${fmtArs(-s.queda)}`}${s.ritmo === "adelantado" ? " · vas adelantado" : ""}${s.en_credito > 0 ? `\n   crédito ${fmtArs(s.en_credito)} (se paga con el resumen)` : ""}`;
  }).join("\n"));
}

async function handleProximos(chatId: number) {
  const ev = await ops.proximosPagos(30);
  if (!ev.length) { await sendMessage(chatId, "No hay vencimientos con fecha en los próximos 30 días. Poné el «día de cobro» en tus fijos y el cierre/vencimiento en las tarjetas."); return; }
  const ico: Record<string, string> = { fijo: "🧾", resumen: "💳", cobro: "💵", a_cobrar: "🤝", fin_prueba: "⚠️" };
  await sendMessage(chatId, "🗓️ <b>Próximos 30 días</b>\n" + ev.map((e) => {
    const [, m, d] = e.fecha.split("-");
    return `${ico[e.tipo] ?? "•"} ${Number(d)}/${Number(m)} · ${esc(e.titulo)} · <b>${fmtMonto(e.monto, e.moneda)}</b>${e.estado === "pagado" ? " ✅" : ""}`;
  }).join("\n"));
}

async function handleMetas(chatId: number) {
  const ms = await ops.metas();
  if (!ms.length) { await sendMessage(chatId, "No tenés metas cargadas."); return; }
  await sendMessage(chatId, "🎯 <b>Metas</b>\n" + ms.map((m: any) => `• ${esc(m.nombre)}: <b>${fmtMonto(m.acumulado, m.moneda)}</b>${m.objetivo > 0 ? ` de ${fmtMonto(m.objetivo, m.moneda)} (${Math.round((m.acumulado / m.objetivo) * 100)}%)` : ""}`).join("\n"));
}

async function handleTarjetas(chatId: number) {
  const ts = (await ops.tarjetas()).filter(esCredito);
  if (!ts.length) { await sendMessage(chatId, "No hay tarjetas de crédito cargadas."); return; }
  const h = hoyAR();
  await sendMessage(chatId, "💳 <b>Tarjetas</b>\n" + ts.map((t) => {
    if (!t.dia_cierre || !t.dia_vencimiento) return `• ${esc(t.nombre)}: sin cierre/vencimiento cargados`;
    const imp = explicarImpacto(h, t, 1, 0);
    return `• ${esc(t.nombre)}: cierra el ${imp.cierre!.d}/${imp.cierre!.m}, vence el ${imp.vencimiento!.d}/${imp.vencimiento!.m}. Si comprás hoy → impacta en <b>${mesTxt(imp.mes)}</b>`;
  }).join("\n"));
}

// ── Carga múltiple (una por línea) ────────────────────────────
async function handleMulti(lines: string[], chatId: number) {
  const out: string[] = [];
  for (const line of lines) {
    const toks = line.split(/\s+/); const f = norm(toks[0] ?? "");
    const r = f === "ingreso" || f === "ingresos" ? await cargarIngreso(toks.slice(1)) : f === "cuota" ? await cargarCuota(toks.slice(1)) : await cargarGasto(toks);
    out.push(`${r.ok ? "✅" : "⚠️"} ${esc(r.short)}`);
  }
  await sendMessage(chatId, `<b>Cargas (${lines.length})</b>\n${out.join("\n")}`);
}

// ── Lenguaje natural (opcional): Claude + las mismas herramientas del MCP ──
const SISTEMA = `Sos el asistente de gastos personales del usuario, en un chat de Telegram. Respondé en español rioplatense, corto y directo (máx. ~6 líneas), sin saludos de relleno. Podés usar <b></b> y <i></i> (HTML de Telegram); no uses markdown.
Reglas del dominio: el "mes" es el MES DE COBRO (del último día hábil del mes anterior al día previo al último hábil del actual; se nombra por el mes que financia el sueldo). Las compras de crédito impactan en el mes en que se paga el resumen (vencimiento) y las cuotas arrancan ahí, una por mes.
Cuando cargues un gasto, decí SIEMPRE en qué mes impacta (campo impacta_en/explicacion). "600 lucas" = 600000, "una luca" = 1000. Si falta un dato imprescindible (monto), preguntalo en vez de inventar. Si el mensaje no es sobre gastos, decí brevemente que solo ayudás con eso. Nunca inventes datos: consultá las herramientas.`;

async function handleNatural(text: string, chatId: number) {
  const tools = makeTools(ops, "Telegram");
  const undos: Undo[] = [];
  const messages: any[] = [{ role: "user", content: text }];
  for (let turn = 0; turn < 6; turn++) {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": ANTHROPIC_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: LLM_MODEL, max_tokens: 700, system: SISTEMA,
        tools: tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema })), messages,
      }),
    });
    if (!res.ok) { await sendMessage(chatId, `⚠️ No pude usar el modo inteligente (${res.status}). Probá con un comando: /ayuda`); return; }
    const data = await res.json();
    messages.push({ role: "assistant", content: data.content });
    const uses = (data.content ?? []).filter((b: any) => b.type === "tool_use");
    if (!uses.length || data.stop_reason !== "tool_use") {
      const out = (data.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("\n").trim() || "Listo.";
      const last = undos[undos.length - 1];
      await sendMessage(chatId, out, last ? undoKb(last.code, last.id) : undefined);
      return;
    }
    const results: any[] = [];
    for (const u of uses) {
      const t = tools.find((x) => x.name === u.name);
      try {
        const r: any = t ? await t.run(u.input ?? {}) : { error: "herramienta desconocida" };
        if (t?.name === "cargar_gasto" && r?.id) undos.push({ code: r.tipo === "cuotas" ? "c" : "g", id: r.id });
        if (t?.name === "deshacer") undos.length = 0;
        results.push({ type: "tool_result", tool_use_id: u.id, content: JSON.stringify(r) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: u.id, is_error: true, content: (e as Error).message });
      }
    }
    messages.push({ role: "user", content: results });
  }
  await sendMessage(chatId, "No llegué a resolverlo, probá con un comando: /ayuda");
}

// ¿Es una carga rápida clásica ("nafta 8000")? → no gasta LLM.
const pareceCargaSimple = (text: string) => {
  const toks = text.split(/\s+/);
  return toks.length <= 7 && !/[?¿]/.test(text) && toks.some(isNumeric) && !/\b(compr|gast|cuanto|cuándo|cuando|tengo|puedo|como|qué|que)\w*/i.test(norm(text));
};

// ── Alertas proactivas (cron diario) ─────────────────────────
async function yaAlertado(refTabla: string, refId: number): Promise<boolean> {
  const { data } = await db.from("notificaciones").select("id").eq("user_id", APP_USER_ID).eq("ref_tabla", refTabla).eq("ref_id", refId).maybeSingle();
  return !!data;
}
async function alertar(chatId: string, refTabla: string, refId: number, titulo: string, texto: string) {
  if (await yaAlertado(refTabla, refId)) return;
  await sendMessage(chatId, texto);
  await ops.notificar(titulo, texto.replace(/<[^>]+>/g, "").slice(0, 140), refTabla, refId);
}

/** 21:00 AR: qué cargaste hoy, lo que espera en «Por confirmar» y la pregunta «¿cargaste todo?». */
async function runRepaso() {
  if (!ALLOWED_CHAT_ID) return;
  const h = hoyAR();
  const { data } = await db.from("gastos_mensuales").select("nombre, monto, moneda, categoria").eq("user_id", APP_USER_ID).eq("fecha", isoYMD(h)).order("id");
  const { count: pend } = await db.from("gastos_pendientes").select("id", { count: "exact", head: true }).eq("user_id", APP_USER_ID).eq("estado", "pendiente");
  const rate = await ops.dolar();
  const total = (data ?? []).reduce((a: number, g: any) => a + (g.moneda === "USD" ? g.monto * rate : g.monto), 0);
  let t = `🌙 <b>Repaso del día</b>\n`;
  t += data?.length
    ? `Cargaste <b>${data.length}</b> ${data.length === 1 ? "movimiento" : "movimientos"} por <b>${fmtArs(total)}</b>:\n${data.slice(0, 6).map((g: any) => `• ${esc(g.nombre)} · ${fmtMonto(g.monto, g.moneda)}`).join("\n")}${data.length > 6 ? `\n… y ${data.length - 6} más` : ""}`
    : `Hoy no cargaste nada.`;
  if (pend) t += `\n\n📥 Tenés <b>${pend}</b> por confirmar en la app (Hoy → Por confirmar).`;
  t += `\n\n¿Te falta algo? Mandámelo así: <code>café 3500</code>`;
  const kb = { inline_keyboard: [[{ text: "✅ Está todo", callback_data: "d:ok" }, { text: "➕ Me falta cargar", callback_data: "d:mas" }]] };
  if (await yaAlertado("repaso_diario", h.y * 10000 + h.m * 100 + h.d)) return;
  await sendMessage(ALLOWED_CHAT_ID, t, kb);
  await ops.notificar("Repaso del día", t.replace(/<[^>]+>/g, "").slice(0, 140), "repaso_diario", h.y * 10000 + h.m * 100 + h.d);
}

async function runDailyChecks() {
  if (!ALLOWED_CHAT_ID) return;
  const chatId = ALLOWED_CHAT_ID;
  const h = hoyAR();
  const mes = mesActual();
  const mesId = mes.anio * 100 + mes.mes;

  // 1) Cobro mañana (último día hábil)
  const man = new Date(Date.UTC(h.y, h.m - 1, h.d + 1));
  const manana = { y: man.getUTCFullYear(), m: man.getUTCMonth() + 1, d: man.getUTCDate() };
  const cobro = ultimoHabil(manana.y, manana.m);
  if (cobro.d === manana.d && cobro.m === manana.m) {
    const sig = sumarMes(mes, 1);
    const p = await ops.resumenMes(sig);
    await alertar(chatId, "alerta_cobro", manana.y * 10000 + manana.m * 100 + manana.d, "Mañana cobrás",
      `💵 <b>Mañana cobrás</b> y arranca ${nombreMes(sig.mes)}.\nCuotas ${fmtArs(p.cuotas)} · fijos ${fmtArs(p.fijos)} ya comprometidos para ese mes. Repartí el sueldo en la app (Hoy → Cuando cobres).`);
  }

  // 2) Vencimiento de tarjeta en 3 días (o hoy)
  for (const t of (await ops.tarjetas()).filter(esCredito)) {
    if (!t.dia_vencimiento) continue;
    for (const dd of [3, 0]) {
      const f = new Date(Date.UTC(h.y, h.m - 1, h.d + dd));
      if (f.getUTCDate() !== t.dia_vencimiento) continue;
      const refId = t.id * 100000000 + f.getUTCFullYear() * 10000 + (f.getUTCMonth() + 1) * 100 + dd; // dedup por tarjeta+fecha+tipo
      await alertar(chatId, "alerta_vencimiento", refId, `Vence ${t.nombre}`,
        dd === 0 ? `💳 <b>Hoy vence ${esc(t.nombre)}</b>. Pagá el resumen.` : `💳 <b>${esc(t.nombre)} vence en 3 días</b> (${f.getUTCDate()}/${f.getUTCMonth() + 1}).`);
    }
  }

  // 3) Sobres: aviso al 80% y al 100%
  for (const s of await ops.sobres(mes)) {
    if (!s.presupuesto) continue;
    const p = (s.gastado / s.presupuesto) * 100;
    const lvl = p >= 100 ? 100 : p >= 80 ? 80 : 0;
    if (!lvl) continue;
    const h32 = [...norm(s.sobre)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100000, 7);
    await alertar(chatId, "alerta_sobre", mesId * 1000000 + h32 * 10 + (lvl === 100 ? 1 : 0), `Sobre ${s.sobre}`,
      lvl === 100 ? `🔴 <b>Sobre ${esc(s.sobre)} agotado</b>: ${fmtArs(s.gastado)} de ${fmtArs(s.presupuesto)}.` : `🟠 <b>Sobre ${esc(s.sobre)} al ${Math.round(p)}%</b>: te quedan ${fmtArs(s.queda)}.`);
  }

  // 4) Cierre del mes de cobro: resumen del que terminó (el día que cobrás arranca el siguiente)
  const hoyMes = mesActual();
  const ayer = new Date(Date.UTC(h.y, h.m - 1, h.d - 1));
  const mesAyer = cicloDe({ y: ayer.getUTCFullYear(), m: ayer.getUTCMonth() + 1, d: ayer.getUTCDate() });
  if (mesAyer.anio * 12 + mesAyer.mes < hoyMes.anio * 12 + hoyMes.mes) {
    const r = await ops.resumenMes(mesAyer);
    await alertar(chatId, "alerta_cierre", mesAyer.anio * 100 + mesAyer.mes, "Cerró el mes",
      `📅 <b>Cerró ${nombreMes(mesAyer.mes)} ${mesAyer.anio}</b>\nIngresos: <b>${fmtArs(r.ingresos)}</b>\nGastos: <b>${fmtArs(r.total)}</b> (fijos ${fmtArs(r.fijos)} · mensuales ${fmtArs(r.mensuales)} · cuotas ${fmtArs(r.cuotas)})\nTe quedó: <b>${fmtArs(r.balance)}</b>\nCerralo en la app: Plan → Cierre del mes.`);
  }

  // 5) Resumen semanal (domingos): lo gastado en la semana, en qué, sobres y próximos pagos
  if (new Date(Date.UTC(h.y, h.m - 1, h.d)).getUTCDay() === 0) {
    const desde = isoYMD((() => { const d = new Date(Date.UTC(h.y, h.m - 1, h.d - 6)); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; })());
    const { data: sem } = await db.from("gastos_mensuales").select("monto, moneda, categoria").eq("user_id", APP_USER_ID).gte("fecha", desde).lte("fecha", isoYMD(h));
    const rate = await ops.dolar();
    const porCat = new Map<string, number>();
    for (const g of sem ?? []) porCat.set(g.categoria, (porCat.get(g.categoria) ?? 0) + (g.moneda === "USD" ? g.monto * rate : g.monto));
    const total = [...porCat.values()].reduce((a, b) => a + b, 0);
    const top = [...porCat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
    const r = await ops.resumenMes(mes);
    const sob = (await ops.sobres(mes)).filter((x: any) => x.pct >= 80).sort((a: any, b: any) => b.pct - a.pct).slice(0, 3);
    const prox = (await ops.proximosPagos(7)).filter((x: any) => x.estado === "pendiente" && x.tipo !== "cobro" && x.tipo !== "a_cobrar").slice(0, 3);
    let t = `🗓️ <b>Tu semana</b>\nGastaste <b>${fmtArs(total)}</b> en ${sem?.length ?? 0} movimientos.`;
    if (top.length) t += `\n${top.map(([c, v]) => `• ${esc(c)} ${fmtArs(v)}`).join("\n")}`;
    t += `\n\n💰 Te ${r.balance >= 0 ? "queda" : "excediste en"} <b>${fmtArs(Math.abs(r.balance))}</b> en ${nombreMes(mes.mes)}.`;
    if (sob.length) t += `\n${sob.map((x: any) => `${x.estado === "rojo" ? "🔴" : "🟡"} ${esc(x.sobre)} ${x.pct}%`).join(" · ")}`;
    if (prox.length) t += `\n\n📌 Esta semana: ${prox.map((x: any) => `${esc(x.titulo)} (${x.fecha.slice(8)}/${x.fecha.slice(5, 7)})`).join(" · ")}`;
    await alertar(chatId, "resumen_semanal", h.y * 10000 + h.m * 100 + h.d, "Tu semana", t);
  }
}

// ── Entry point ───────────────────────────────────────────────
Deno.serve(async (req) => {
  const url = new URL(req.url);
  if (url.searchParams.get("task") === "cron" || url.searchParams.get("task") === "repaso") {
    const sec = url.searchParams.get("secret") ?? "";
    const okCron = (CRON_SECRET.length >= 16 && sec === CRON_SECRET) || (WEBHOOK_SECRET && sec === WEBHOOK_SECRET) || (!WEBHOOK_SECRET && !CRON_SECRET);
    if (!okCron) return new Response("forbidden", { status: 401 });
    try { if (url.searchParams.get("task") === "repaso") await runRepaso(); else await runDailyChecks(); } catch (e) { console.error("cron:", (e as Error).message); }
    return new Response("ok");
  }
  if (WEBHOOK_SECRET && req.headers.get("x-telegram-bot-api-secret-token") !== WEBHOOK_SECRET) return new Response("forbidden", { status: 401 });

  let update: any;
  try { update = await req.json(); } catch { return new Response("ok"); }

  if (update?.callback_query) {
    const cq = update.callback_query;
    if (ALLOWED_CHAT_ID && String(cq.from?.id) !== ALLOWED_CHAT_ID) { await answerCallback(cq.id, "🚫"); return new Response("ok"); }
    const [action, code, idStr] = String(cq.data ?? "").split(":");
    if (action === "u" && idStr) {
      try {
        await ops.borrar(code === "c" ? "cuotas" : "gasto", parseInt(idStr));
        await answerCallback(cq.id, "Deshecho ✓");
        if (cq.message?.chat?.id && cq.message?.message_id) await editMessageText(cq.message.chat.id, cq.message.message_id, "🗑️ <i>Deshecho y eliminado.</i>");
      } catch (e) { await answerCallback(cq.id, "Error: " + (e as Error).message); }
    } else if (action === "d") {
      const cid = cq.message?.chat?.id; const mid = cq.message?.message_id;
      if (code === "ok") { await answerCallback(cq.id, "Perfecto 👌"); if (cid && mid) await editMessageText(cid, mid, "🌙 <b>Repaso del día</b>\n✅ Todo cargado. ¡Buenas noches!"); }
      else { await answerCallback(cq.id); if (cid) await sendMessage(cid, "Dale, mandame lo que falta, uno por línea:\n<code>café 3500</code>\n<code>super 24500 visa</code>"); }
    } else if (action === "p" && idStr) {
      const pid = parseInt(idStr); const cid = cq.message?.chat?.id; const mid = cq.message?.message_id;
      try {
        if (code === "ok") {
          const g = await confirmarPendiente(db, APP_USER_ID, ops, pid);
          await answerCallback(cq.id, "Cargado ✓");
          if (cid && mid) await editMessageText(cid, mid, `✅ <b>Confirmado</b>: ${esc(g.nombre)} · ${esc(g.categoria)}\n📅 Impacta en ${mesTxt(g.impacto.mes)}`);
        } else { await descartarPendiente(db, APP_USER_ID, pid); await answerCallback(cq.id, "Descartado"); if (cid && mid) await editMessageText(cid, mid, "🗑️ <i>Descartado.</i>"); }
      } catch (e) { await answerCallback(cq.id, "Error: " + (e as Error).message); }
    } else if (action === "r" && code) {
      try {
        const path = `resumen-pend/${code}.json`;
        const { data: blob, error } = await db.storage.from("comprobantes").download(path);
        if (error || !blob) throw new Error("ya se cargó o venció");
        const n = await cargarPendiente(db, APP_USER_ID, await ops.categorias(), await ops.tarjetas(), JSON.parse(await blob.text()) as Pendiente);
        await db.storage.from("comprobantes").remove([path]);
        await answerCallback(cq.id, `Cargados ${n} ✓`);
        if (cq.message?.chat?.id && cq.message?.message_id) await editMessageText(cq.message.chat.id, cq.message.message_id, `✅ <b>${n} movimientos cargados</b> del resumen (compras, cuotas e impuestos). Revisalos en la app (Movimientos).`);
      } catch (e) { await answerCallback(cq.id, "Error: " + (e as Error).message); }
    } else await answerCallback(cq.id);
    return new Response("ok");
  }

  const msg = update?.message ?? update?.edited_message;
  const chatId: number | undefined = msg?.chat?.id;
  if (!chatId) return new Response("ok");

  const text: string = (msg?.text ?? "").trim();
  const first = text ? norm(text.split(/\s+/)[0]) : "";

  if (first === "/id") { await sendMessage(chatId, `Tu chat_id es: <code>${chatId}</code>`); return new Response("ok"); }
  if (first === "/start" || first === "/help" || first === "/ayuda") { await sendMessage(chatId, HELP); return new Response("ok"); }
  if (ALLOWED_CHAT_ID && String(chatId) !== ALLOWED_CHAT_ID) { await sendMessage(chatId, "🚫 Bot privado."); return new Response("ok"); }

  try {
    if (msg?.photo || msg?.document) await handleComprobante(msg, chatId);
    else if (!text) return new Response("ok");
    else if (first === "/mes") await handleMes(chatId);
    else if (first === "/hoy") await handleHoy(chatId);
    else if (first === "/cuotas") await handleCuotas(chatId);
    else if (first === "/ultimo") await handleUltimo(chatId);
    else if (first === "/sobres") await handleSobres(chatId);
    else if (first === "/tarjetas") await handleTarjetas(chatId);
    else if (first === "/proximos") await handleProximos(chatId);
    else if (first === "/metas") await handleMetas(chatId);
    else {
      const lines = text.split("\n").map((l: string) => l.trim()).filter(Boolean);
      if (lines.length > 1) await handleMulti(lines, chatId);
      else if (first === "ingreso" || first === "ingresos") await responder(chatId, await cargarIngreso(text.split(/\s+/).slice(1)));
      else if (first === "cuota") await responder(chatId, await cargarCuota(text.split(/\s+/).slice(1)));
      else if (ANTHROPIC_KEY && !pareceCargaSimple(text)) await handleNatural(text, chatId);
      else if (!ANTHROPIC_KEY && !text.split(/\s+/).some(isNumeric)) await sendMessage(chatId, "No te entendí. Sin el modo inteligente solo manejo comandos y cargas tipo <code>nafta 8000</code>. Mirá /ayuda.");
      else await responder(chatId, await cargarGasto(text.split(/\s+/)));
    }
  } catch (e) {
    await sendMessage(chatId, `❌ Error inesperado: ${esc((e as Error).message)}`);
  }
  return new Response("ok");
});
