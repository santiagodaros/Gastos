import { useEffect, useState } from "react";
import { House, Receipt, ChartNoAxesCombined, PiggyBank, ClipboardCheck, Globe, Wallet, CalendarClock, CreditCard, Banknote, History, FileText, Settings, Ellipsis, LogOut, ChevronRight, type LucideIcon } from "lucide-react";
import { NavContext } from "../../lib/nav";
import { PeriodProvider, usePeriod } from "../../lib/period";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import type { ViewId } from "../Sidebar";
import Hoy from "../../views/Hoy/Hoy";
import Movimientos from "../../views/Movimientos/Movimientos";
import Plan from "../../views/Plan/Plan";
import Ahorro from "../../views/Ahorro/Ahorro";
import Cierre from "../../views/Cierre/Cierre";
import Suscripciones from "../../views/Suscripciones/Suscripciones";
import QuickSheet from "./QuickSheet";
import ThemeSwitch from "./ThemeSwitch";
import { useGx } from "./useGx";
import "../../styles/gx.css";

type GxView = "hoy" | "movs" | "plan" | "ahorro" | "cierre" | "subs" | Exclude<ViewId, "dashboard" | "metas">;
type Sub = { id: string; label: string };
type Item = { id: GxView; label: string; Ico: LucideIcon; subs?: Sub[] };

export type PlanSub = "proy" | "sim";
export type AhorroSub = "metas" | "reservas";

const HOY_SUBS: Sub[] = [
  { id: "hoy-resumen", label: "Resumen" },
  { id: "hoy-cobro", label: "Cuando cobres" },
  { id: "hoy-sobres", label: "Sobres" },
  { id: "hoy-tarjetas", label: "Tarjetas" },
  { id: "hoy-movs", label: "Últimos movimientos" },
];
const MAIN: Item[] = [
  { id: "hoy", label: "Hoy", Ico: House, subs: HOY_SUBS },
  { id: "movs", label: "Movimientos", Ico: Receipt },
  { id: "plan", label: "Plan", Ico: ChartNoAxesCombined, subs: [{ id: "proy", label: "Proyección" }, { id: "sim", label: "¿Puedo comprar?" }] },
  { id: "ahorro", label: "Ahorro", Ico: PiggyBank, subs: [{ id: "metas", label: "Metas" }, { id: "reservas", label: "Reservas (FCI)" }] },
];
const MORE: Item[] = [
  { id: "cierre", label: "Cierre del mes", Ico: ClipboardCheck },
  { id: "subs", label: "Suscripciones USD", Ico: Globe },
  { id: "gastos", label: "Gastos mensuales", Ico: Wallet },
  { id: "fijos", label: "Gastos fijos", Ico: CalendarClock },
  { id: "cuotas", label: "Cuotas", Ico: CreditCard },
  { id: "sueldos", label: "Sueldos", Ico: Banknote },
  { id: "historial", label: "Historial", Ico: History },
  { id: "documentos", label: "Documentos", Ico: FileText },
  { id: "configuracion", label: "Configuración", Ico: Settings },
];
const MORE_IDS = new Set<GxView>(MORE.map((m) => m.id));

interface Props { renderLegacy: (view: ViewId) => React.ReactNode }

function Inner({ renderLegacy }: Props) {
  const [view, setView] = useState<GxView>("hoy");
  const [mobileMore, setMobileMore] = useState(false); // en celular, «Más» abre la lista
  const [sheet, setSheet] = useState(false);
  const [planSub, setPlanSub] = useState<PlanSub>("proy");
  const [ahorroSub, setAhorroSub] = useState<AhorroSub>("metas");
  const [hoyAct, setHoyAct] = useState("hoy-resumen");
  const [hoyIds, setHoyIds] = useState<string[]>([]);
  const { anio, mes } = usePeriod();
  const gx = useGx(anio, mes);
  const { signOut } = useAuth();
  const { mode, setMode } = useTheme();

  // Las vistas viejas navegan con useNav(): se traducen a las pantallas actuales.
  const go = (v: ViewId) => {
    setMobileMore(false);
    setView(v === "metas" ? "ahorro" : v === "dashboard" ? "hoy" : v);
  };
  const pick = (v: GxView) => { setMobileMore(false); setView(v); };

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

  const subActiva = (id: GxView, sid: string) =>
    id === "hoy" ? hoyAct === sid : id === "plan" ? planSub === sid : ahorroSub === sid;
  const goSub = (id: GxView, sid: string) => {
    if (id === "hoy") { setHoyAct(sid); document.getElementById(sid)?.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (view !== id) pick(id);
    if (id === "plan") setPlanSub(sid as PlanSub); else setAhorroSub(sid as AhorroSub);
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
  else if (view === "hoy") body = <Hoy gx={gx} onVerMovs={() => pick("movs")} />;
  else if (view === "movs") body = <Movimientos gx={gx} />;
  else if (view === "plan") body = <Plan sub={planSub} onSub={setPlanSub} />;
  else if (view === "cierre") body = <>{backChip}<Cierre gx={gx} /></>;
  else if (view === "subs") body = <>{backChip}<Suscripciones /></>;
  else if (view === "ahorro") body = <Ahorro sub={ahorroSub} onSub={setAhorroSub} renderMetas={() => renderLegacy("metas")} />;
  else body = (
    <>
      <button className="gx-chip gx-only-mob" onClick={() => setMobileMore(true)} style={{ marginBottom: 10 }}>‹ Más</button>
      <div className="gx-legacy">{renderLegacy(view as ViewId)}</div>
    </>);

  const activo = (id: GxView) => !mobileMore && view === id;

  return (
    <NavContext.Provider value={go}>
      <div className="gx">
        <div className="gx-wrap">{body}</div>
        {!MORE_IDS.has(view) && !mobileMore && view !== "ahorro" && <button className="gx-fab" aria-label="Cargar gasto" onClick={() => setSheet(true)}>+</button>}
        <nav className="gx-tabs" aria-label="Navegación">
          <div className="gx-brand gx-only-desk">Gastos</div>
          {MAIN.map((t) => <NavItem key={t.id} t={t} on={activo(t.id)} onClick={() => pick(t.id)} subs={t.id === "hoy" ? t.subs!.filter((x) => hoyIds.includes(x.id)) : t.subs} subOn={(sid) => subActiva(t.id, sid)} onSub={(sid) => goSub(t.id, sid)} />)}
          <div className="gx-navlbl gx-only-desk">Gestión</div>
          {MORE.map((t) => <NavItem key={t.id} t={t} on={activo(t.id)} onClick={() => pick(t.id)} desk />)}
          <button className={`gx-tab gx-only-mob ${mobileMore || MORE_IDS.has(view) ? "on" : ""}`} onClick={() => setMobileMore(true)}><Ellipsis size={22} strokeWidth={1.75} /><span>Más</span></button>
          <div className="gx-navfoot gx-only-desk">
            <ThemeSwitch mode={mode} onChange={setMode} />
            <button className="gx-tab gx-tab--quiet" onClick={signOut}><LogOut size={18} strokeWidth={1.75} /><span>Cerrar sesión</span></button>
          </div>
        </nav>
        {sheet && <QuickSheet gx={gx} onClose={() => setSheet(false)} onSaved={() => { setSheet(false); gx.reload(); }} />}
      </div>
    </NavContext.Provider>
  );
}

function NavItem({ t, on, onClick, subs, subOn, onSub, desk }: { t: Item; on: boolean; onClick: () => void; subs?: Sub[]; subOn?: (id: string) => boolean; onSub?: (id: string) => void; desk?: boolean }) {
  const open = on && !!subs?.length;
  return (
    <div className={`gx-node ${on ? "on" : ""} ${desk ? "gx-only-desk" : ""}`}>
      <button className={`gx-tab ${on ? "on" : ""}`} onClick={onClick} aria-current={on ? "page" : undefined}>
        <t.Ico size={22} strokeWidth={1.75} /><span>{t.label}</span>
      </button>
      {open && (
        <ul className="gx-rail gx-only-desk">
          {subs!.map((x) => (
            <li key={x.id}><button className={subOn?.(x.id) ? "on" : ""} onClick={() => onSub?.(x.id)}>{x.label}</button></li>))}
        </ul>)}
    </div>
  );
}

export default function GxShell(props: Props) {
  return <PeriodProvider><Inner {...props} /></PeriodProvider>;
}
