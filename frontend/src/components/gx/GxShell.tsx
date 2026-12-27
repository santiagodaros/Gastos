import { Fragment, Suspense, lazy, useEffect, useState } from "react";
import { House, Receipt, ChartNoAxesCombined, PiggyBank, ClipboardCheck, Upload, ShoppingBag, Globe, Wallet, CalendarClock, CreditCard, Banknote, History, FileText, Settings, Ellipsis, LogOut, ChevronRight, Plus, type LucideIcon } from "lucide-react";
import { pendientesApi, type PendienteGasto } from "../../api_client";
import { NavContext } from "../../lib/nav";
import { actualizarBadge, pendientes, vaciar } from "../../lib/cola";
import { useToast } from "../Toast";
import { PeriodProvider, usePeriod } from "../../lib/period";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import type { ViewId } from "../Sidebar";
import Hoy from "../../views/Hoy/Hoy";
import Movimientos from "../../views/Movimientos/Movimientos";
const Plan = lazy(() => import("../../views/Plan/Plan"));
const Ahorro = lazy(() => import("../../views/Ahorro/Ahorro"));
const Cierre = lazy(() => import("../../views/Cierre/Cierre"));
const Suscripciones = lazy(() => import("../../views/Suscripciones/Suscripciones"));
import QuickSheet from "./QuickSheet";
const PagoResumenSheet = lazy(() => import("./PagoResumenSheet"));
const IngresosExtraSheet = lazy(() => import("./IngresosExtraSheet"));
const ImportResumen = lazy(() => import("../ImportResumen"));
import ThemeSwitch from "./ThemeSwitch";
import { limpiarCacheGx, useGx } from "./useGx";
const Wishlist = lazy(() => import("../../views/Wishlist/Wishlist"));
const CargaMasiva = lazy(() => import("../../views/CargaMasiva/CargaMasiva"));
const Sobres = lazy(() => import("../../views/Sobres/Sobres"));
import "../../styles/gx.css";

type GxView = "hoy" | "movs" | "plan" | "ahorro" | "cierre" | "subs" | "sobres" | "carga" | "wishlist" | Exclude<ViewId, "dashboard" | "metas">;
type Sub = { id: string; label: string; view?: GxView; plan?: PlanSub; ahorro?: AhorroSub };
type Item = { id: GxView; label: string; Ico: LucideIcon };
type Section = { id: string; label: string; Ico: LucideIcon; views: GxView[]; subs: Sub[]; desk?: boolean };

export type PlanSub = "proy" | "metas" | "aportes" | "prevision" | "sim";
export type AhorroSub = "metas" | "reservas";

const HOY_SUBS: Sub[] = [
  { id: "hoy-resumen", label: "Resumen" },
  { id: "hoy-desglose", label: "Desglose" },
  { id: "hoy-cobro", label: "Cuando cobres" },
  { id: "hoy-sobres", label: "Sobres" },
  { id: "hoy-tarjetas", label: "Tarjetas" },
  { id: "hoy-movs", label: "Últimos movimientos" },
];
// Menú de escritorio: 5 secciones; todo lo demás cuelga como subsección del timeline.
const SECTIONS: Section[] = [
  { id: "hoy", label: "Hoy", Ico: House, views: ["hoy"], subs: HOY_SUBS },
  { id: "movs", label: "Movimientos", Ico: Receipt, views: ["movs", "gastos", "fijos", "cuotas", "historial"], subs: [
    { id: "movs", label: "Todos", view: "movs" }, { id: "gastos", label: "Gastos mensuales", view: "gastos" },
    { id: "fijos", label: "Gastos fijos", view: "fijos" }, { id: "cuotas", label: "Cuotas", view: "cuotas" },
    { id: "historial", label: "Historial", view: "historial" }] },
  { id: "plan", label: "Plan", Ico: ChartNoAxesCombined, views: ["plan", "cierre", "subs", "sueldos", "sobres", "wishlist"], subs: [
    { id: "proy", label: "Proyección", view: "plan", plan: "proy" }, { id: "metas", label: "Proyección metas", view: "plan", plan: "metas" }, { id: "aportes", label: "Aportes", view: "plan", plan: "aportes" }, { id: "prevision", label: "Calendario", view: "plan", plan: "prevision" }, { id: "sim", label: "¿Puedo comprar?", view: "plan", plan: "sim" },
    { id: "sobres", label: "Sobres", view: "sobres" }, { id: "wishlist", label: "Wishlist", view: "wishlist" }, { id: "cierre", label: "Cierre del mes", view: "cierre" }, { id: "subs", label: "Suscripciones USD", view: "subs" },
    { id: "sueldos", label: "Sueldos", view: "sueldos" }] },
  { id: "ahorro", label: "Ahorro", Ico: PiggyBank, views: ["ahorro"], subs: [
    { id: "metas", label: "Metas", view: "ahorro", ahorro: "metas" }, { id: "reservas", label: "Reservas (FCI)", view: "ahorro", ahorro: "reservas" }] },
  { id: "ajustes", label: "Ajustes", Ico: Settings, views: ["configuracion", "documentos"], desk: true, subs: [
    { id: "configuracion", label: "Configuración", view: "configuracion" }, { id: "documentos", label: "Documentos", view: "documentos" }, { id: "carga", label: "Carga masiva", view: "carga" }] },
];
const MORE: Item[] = [
  { id: "cierre", label: "Cierre del mes", Ico: ClipboardCheck },
  { id: "sobres", label: "Sobres", Ico: Wallet },
  { id: "wishlist", label: "Wishlist", Ico: ShoppingBag },
  { id: "carga", label: "Carga masiva", Ico: Upload },
  { id: "subs", label: "Suscripciones USD", Ico: Globe },
  { id: "gastos", label: "Gastos mensuales", Ico: Wallet },
  { id: "fijos", label: "Gastos fijos", Ico: CalendarClock },
  { id: "cuotas", label: "Cuotas", Ico: CreditCard },
  { id: "sueldos", label: "Sueldos", Ico: Banknote },
  { id: "historial", label: "Historial", Ico: History },
  { id: "documentos", label: "Documentos", Ico: FileText },
  { id: "configuracion", label: "Configuración", Ico: Settings },
];
const TITULOS: Record<string, string> = {
  gastos: "Gastos mensuales", fijos: "Gastos fijos", cuotas: "Cuotas", sueldos: "Sueldos", historial: "Historial",
  documentos: "Documentos", configuracion: "Configuración",
};
const MORE_IDS = new Set<GxView>(MORE.map((m) => m.id));

interface Props { renderLegacy: (view: ViewId) => React.ReactNode }

function Inner({ renderLegacy }: Props) {
  const [view, setView] = useState<GxView>("hoy");
  const [mobileMore, setMobileMore] = useState(false); // en celular, «Más» abre la lista
  const [sheet, setSheet] = useState(false);
  const [inicialSheet, setInicialSheet] = useState("");
  const [pendActual, setPendActual] = useState<PendienteGasto | null>(null);
  const [recargaPend, setRecargaPend] = useState(0);
  const [pend, setPend] = useState(pendientes());
  const toast = useToast();
  const [importando, setImportando] = useState(false);
  const [pagando, setPagando] = useState(false);
  const [extras, setExtras] = useState(false);
  const [planSub, setPlanSub] = useState<PlanSub>("proy");
  const [ahorroSub, setAhorroSub] = useState<AhorroSub>("metas");
  const [hoyAct, setHoyAct] = useState("hoy-resumen");
  const [hoyIds, setHoyIds] = useState<string[]>([]);
  const { anio, mes } = usePeriod();
  const gx = useGx(anio, mes);
  const { signOut: signOutAuth } = useAuth();
  const signOut = () => { limpiarCacheGx(); return signOutAuth(); };
  const { mode, setMode } = useTheme();

  // Las vistas viejas navegan con useNav(): se traducen a las pantallas actuales.
  const go = (v: ViewId) => {
    setMobileMore(false);
    setView(v === "metas" ? "ahorro" : v === "dashboard" ? "hoy" : v);
  };
  const pick = (v: GxView) => { setMobileMore(false); setView(v); };

  // Atajos del ícono y «Compartir hacia Gastos»: /?accion=gasto · /?accion=sobres · /?text=…
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const accion = q.get("accion");
    const compartido = [q.get("title"), q.get("text")].filter(Boolean).join(" ").replace(/https?:\/\/\S+/g, "").trim().slice(0, 90);
    if (accion === "gasto" || compartido) { setInicialSheet(compartido); setSheet(true); }
    if (accion === "sobres") setView("sobres");
    if (accion || q.has("title") || q.has("text") || q.has("url")) window.history.replaceState(null, "", window.location.pathname);
  }, []);

  // Cargas hechas sin conexión: se suben solas al volver la red o al abrir la app
  useEffect(() => {
    const subir = async () => {
      if (pendientes() === 0) { setPend(0); actualizarBadge(0); return; }
      const r = await vaciar(); setPend(r.quedan);
      if (r.subidas > 0) { toast.success(r.subidas === 1 ? "Se subió 1 carga que estaba pendiente" : `Se subieron ${r.subidas} cargas que estaban pendientes`); gx.reload(); }
    };
    const visible = () => { if (!document.hidden) subir(); };
    subir();
    window.addEventListener("online", subir); document.addEventListener("visibilitychange", visible);
    return () => { window.removeEventListener("online", subir); document.removeEventListener("visibilitychange", visible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hoy: el rail muestra solo los bloques que existen y marca el que está a la vista.
  useEffect(() => {
    if (view !== "hoy" || mobileMore) return;
    const els = HOY_SUBS.map((x) => document.getElementById(x.id)).filter(Boolean) as HTMLElement[];
    const ids = els.map((e) => e.id);
    setHoyIds((prev) => (prev.join() === ids.join() ? prev : ids));
    if (!els.length) return;
    const vis = new Map<string, number>();
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) vis.set(e.target.id, e.boundingClientRect.top); else vis.delete(e.target.id); });
      if (vis.size) setHoyAct([...vis.entries()].sort((a, b) => a[1] - b[1])[0][0]);
    }, { rootMargin: "-10% 0px -60% 0px" });
    els.forEach((e) => io.observe(e));
    return () => io.disconnect();
  }, [view, mobileMore, gx.loading]);

  const subActiva = (sec: Section, x: Sub) =>
    sec.id === "hoy" ? hoyAct === x.id
      : view === x.view && (!x.plan || planSub === x.plan) && (!x.ahorro || ahorroSub === x.ahorro);
  const goSub = (sec: Section, x: Sub) => {
    if (sec.id === "hoy") { setHoyAct(x.id); document.getElementById(x.id)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (x.plan) setPlanSub(x.plan);
    if (x.ahorro) setAhorroSub(x.ahorro);
    pick(x.view!);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const backChip = <button className="gx-chip gx-only-mob" onClick={() => setMobileMore(true)} style={{ marginBottom: 10 }}>‹ Más</button>;
  let body: React.ReactNode;
  if (mobileMore) body = (
    <>
      <div className="gx-top"><h1>Más</h1></div>
      <div className="gx-card">
        {MORE.map((l) => <button key={l.id} className="gx-more-item" onClick={() => pick(l.id)}><span className="gx-mi"><l.Ico size={20} strokeWidth={1.75} /></span><span className="gx-grow">{l.label}</span><ChevronRight size={16} className="gx-mute" /></button>)}
      </div>
      <div className="gx-card">
        <div className="gx-lbl" style={{ marginTop: 0 }}>Tema</div>
        <ThemeSwitch mode={mode} onChange={setMode} />
        <button className="gx-more-item" onClick={signOut} style={{ marginTop: 10 }}><span className="gx-mi"><LogOut size={20} strokeWidth={1.75} /></span><span className="gx-grow">Cerrar sesión</span></button>
      </div>
    </>);
  else if (view === "hoy") body = <Hoy recargaPend={recargaPend} onConfirmarPend={(p) => { setPendActual(p); setInicialSheet(`${p.monto == null ? "" : String(p.monto).replace(".", ",")}${p.moneda === "USD" ? " usd" : ""} ${p.comercio ?? ""}${p.tarjeta_id ? ` con ${gx.tarjetas.find((t) => t.id === p.tarjeta_id)?.nombre ?? ""}` : ""}`.trim()); setSheet(true); }} gx={gx} onVerMovs={() => pick("movs")} onImportar={() => setImportando(true)} onResumenPagado={() => setPagando(true)} onIngresosExtra={() => setExtras(true)} onSobres={() => pick("sobres")} />;
  else if (view === "movs") body = <Movimientos gx={gx} onImportar={() => setImportando(true)} onResumenPagado={() => setPagando(true)} />;
  else if (view === "plan") body = <Plan sub={planSub} onSub={setPlanSub} />;
  else if (view === "wishlist") body = <>{backChip}<Wishlist gx={gx} /></>;
  else if (view === "carga") body = <>{backChip}<CargaMasiva gx={gx} /></>;
  else if (view === "sobres") body = <>{backChip}<Sobres gx={gx} /></>;
  else if (view === "cierre") body = <>{backChip}<Cierre gx={gx} /></>;
  else if (view === "subs") body = <>{backChip}<Suscripciones /></>;
  else if (view === "ahorro") body = <Ahorro sub={ahorroSub} onSub={setAhorroSub} renderMetas={() => renderLegacy("metas")} />;
  else body = (
    <>
      <button className="gx-chip gx-only-mob" onClick={() => setMobileMore(true)} style={{ marginBottom: 10 }}>‹ Más</button>
      <div className="gx-top"><h1>{TITULOS[view as string] ?? ""}</h1></div>
      <div className="gx-legacy">{renderLegacy(view as ViewId)}</div>
    </>);


  return (
    <NavContext.Provider value={go}>
      <div className="gx">
        <div className="gx-wrap">{pend > 0 && <div className="gx-note amber">{pend} {pend === 1 ? "carga pendiente" : "cargas pendientes"} de subir: se envían solas cuando haya conexión.</div>}<Suspense fallback={<div className="gx-empty">Cargando…</div>}>{body}</Suspense></div>
        {!MORE_IDS.has(view) && !mobileMore && view !== "ahorro" && <button className="gx-fab" aria-label="Cargar gasto" onClick={() => setSheet(true)}>+</button>}
        <nav className="gx-tabs" aria-label="Navegación">
          <div className="gx-brand gx-only-desk">Gastos</div>
          {SECTIONS.map((sec, i) => {
            const on = !mobileMore && sec.views.includes(view);
            const subs = sec.id === "hoy" ? sec.subs.filter((x) => hoyIds.includes(x.id)) : sec.subs;
            return <Fragment key={sec.id}>{i === 2 && <button className="gx-add gx-only-mob" aria-label="Cargar gasto" onClick={() => setSheet(true)}><Plus strokeWidth={2.6} /></button>}<NavItem t={sec} on={on} desk={sec.desk} subs={subs} subOn={(x) => subActiva(sec, x)} onSub={(x) => goSub(sec, x)}
              onClick={() => (sec.id === "hoy" ? pick("hoy") : goSub(sec, sec.subs.find((x) => x.view === view) ?? sec.subs[0]))} /></Fragment>;
          })}
          <button className={`gx-tab gx-only-mob ${mobileMore || MORE_IDS.has(view) ? "on" : ""}`} onClick={() => setMobileMore(true)}><Ellipsis size={22} strokeWidth={1.75} /><span>Más</span></button>
          <div className="gx-navfoot gx-only-desk">
            <ThemeSwitch mode={mode} onChange={setMode} />
            <button className="gx-tab gx-tab--quiet" onClick={signOut}><LogOut size={18} strokeWidth={1.75} /><span>Cerrar sesión</span></button>
          </div>
        </nav>
        <Suspense fallback={null}>
        {pagando && <PagoResumenSheet anio={anio} mes={mes} tarjetas={gx.tarjetas} gastos={gx.gastos} onClose={() => setPagando(false)} onSaved={() => gx.reload()} />}
        {extras && <IngresosExtraSheet anio={anio} mes={mes} onClose={() => setExtras(false)} onSaved={() => gx.reload()} />}
        {importando && <ImportResumen anio={anio} mes={mes} onClose={() => setImportando(false)} onApplied={() => gx.reload()} />}
        {sheet && <QuickSheet gx={gx} inicial={inicialSheet} onClose={() => { setSheet(false); setInicialSheet(""); setPendActual(null); }} onSaved={() => { if (pendActual) pendientesApi.marcar(pendActual.id, "confirmado").finally(() => setRecargaPend((n) => n + 1)); setPendActual(null); setSheet(false); setInicialSheet(""); setPend(pendientes()); gx.reload(); }} />}
        </Suspense>
      </div>
    </NavContext.Provider>
  );
}

function NavItem({ t, on, onClick, subs, subOn, onSub, desk }: { t: { label: string; Ico: LucideIcon }; on: boolean; onClick: () => void; subs?: Sub[]; subOn?: (x: Sub) => boolean; onSub?: (x: Sub) => void; desk?: boolean }) {
  const open = on && !!subs?.length;
  return (
    <div className={`gx-node ${on ? "on" : ""} ${desk ? "gx-only-desk" : ""}`}>
      <button className={`gx-tab ${on ? "on" : ""}`} onClick={onClick} aria-current={on ? "page" : undefined}>
        <t.Ico size={22} strokeWidth={1.75} /><span>{t.label}</span>
      </button>
      {open && (
        <ul className="gx-rail gx-only-desk">
          {subs!.map((x) => (
            <li key={x.id}><button className={subOn?.(x) ? "on" : ""} onClick={() => onSub?.(x)}>{x.label}</button></li>))}
        </ul>)}
    </div>
  );
}

export default function GxShell(props: Props) {
  return <PeriodProvider><Inner {...props} /></PeriodProvider>;
}
