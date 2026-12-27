// Widget de Gastos para Scriptable (iPhone). Funciona en pantalla de inicio (chico/mediano) y de bloqueo.
// 1) Instalá «Scriptable» (gratis), creá un script nuevo y pegá esto.
// 2) Corré el script UNA vez desde la app: te pide la URL y el token y los guarda en el llavero del iPhone.
// 3) Agregá un widget de Scriptable a la pantalla y elegí este script.
const KEY_URL = "gastos_url", KEY_TOKEN = "gastos_token";
async function pedir(titulo, msg, clave) {
  const a = new Alert(); a.title = titulo; a.message = msg; a.addTextField(""); a.addAction("Guardar");
  await a.present(); Keychain.set(clave, a.textFieldValue(0).trim());
}
if (config.runsInApp && (!Keychain.contains(KEY_URL) || !Keychain.contains(KEY_TOKEN))) {
  await pedir("URL", "https://<tu-proyecto>.supabase.co/functions/v1/captura", KEY_URL);
  await pedir("Token", "El CAPTURA_TOKEN", KEY_TOKEN);
}
let d = null, error = null;
try {
  const req = new Request(`${Keychain.get(KEY_URL)}?q=widget`);
  req.headers = { Authorization: `Bearer ${Keychain.get(KEY_TOKEN)}` };
  d = await req.loadJSON();
  if (d.error) throw new Error(d.error);
} catch (e) { error = String(e.message || e); }

const VERDE = new Color("#0f766e"), ROJO = new Color("#e11d48"), AMBAR = new Color("#d97706"), TINTA = new Color("#1c2b2a");
const col = (est) => (est === "rojo" ? ROJO : est === "amarillo" ? AMBAR : VERDE);
const w = new ListWidget();
w.backgroundColor = new Color("#f6f3ee");
w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

if (error || !d) {
  w.addText("Gastos: sin datos").font = Font.semiboldSystemFont(13);
  w.addText(error || "").font = Font.systemFont(10);
} else if (config.widgetFamily && config.widgetFamily.startsWith("accessory")) {
  // pantalla de bloqueo
  if (config.widgetFamily === "accessoryInline") {
    w.addText(`Te queda ${d.te_queda_txt}`);
  } else {
    const t = w.addText("Te queda"); t.font = Font.systemFont(11);
    const n = w.addText(d.te_queda_txt); n.font = Font.boldSystemFont(18);
    if (d.sobre_critico && d.sobre_critico.estado !== "verde") { const s = w.addText(`${d.sobre_critico.sobre} ${d.sobre_critico.pct}%`); s.font = Font.systemFont(10); }
  }
} else {
  const t = w.addText(`TE QUEDA · ${d.mes.toUpperCase()}`); t.font = Font.semiboldSystemFont(10); t.textColor = new Color("#5d6b69");
  const n = w.addText(d.te_queda_txt); n.font = Font.boldSystemFont(config.widgetFamily === "small" ? 24 : 30); n.textColor = d.te_queda < 0 ? ROJO : TINTA; n.minimumScaleFactor = 0.6;
  w.addSpacer(6);
  const lista = d.sobres.slice().sort((a, b) => b.pct - a.pct).slice(0, config.widgetFamily === "small" ? 2 : 3);
  for (const s of lista) {
    const fila = w.addStack(); fila.centerAlignContent();
    const nom = fila.addText(s.sobre); nom.font = Font.systemFont(11); nom.textColor = TINTA; nom.lineLimit = 1;
    fila.addSpacer();
    const p = fila.addText(`${s.pct}%`); p.font = Font.semiboldSystemFont(11); p.textColor = col(s.estado);
  }
  if (d.proximo_pago && config.widgetFamily !== "small") {
    w.addSpacer(4);
    const pp = w.addText(`Próximo: ${d.proximo_pago.titulo.replace("Vence resumen ", "")} · ${d.proximo_pago.fecha.slice(8)}/${d.proximo_pago.fecha.slice(5, 7)}`);
    pp.font = Font.systemFont(10); pp.textColor = new Color("#5d6b69"); pp.lineLimit = 1;
  }
}
w.url = "https://<tu-app>.vercel.app/?accion=gasto"; // tocar el widget abre la carga rápida
if (config.runsInWidget) Script.setWidget(w); else await w.presentMedium();
Script.complete();
