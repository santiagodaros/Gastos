import { useState } from "react";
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
type Item = { id: GxView; label: string; d: string };

const MAIN: Item[] = [
  { id: "hoy", label: "Hoy", d: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { id: "movs", label: "Movimientos", d: "M4 6h16M4 12h16M4 18h10" },
  { id: "plan", label: "Plan", d: "M4 19V9m6 10V5m6 14v-7m4 7H2" },
  { id: "ahorro", label: "Ahorro", d: "M12 3v18M7 8c0-2 2-3 5-3s5 1 5 3-2 3-5 3-5 1-5 3 2 3 5 3 5-1 5-3" },
];
const MORE: Item[] = [
  { id: "cierre", label: "Cierre del mes", d: "M9 11l3 3L22 4M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" },
  { id: "subs", label: "Suscripciones USD", d: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" },
  { id: "gastos", label: "Gastos mensuales", d: "M12 1v22M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" },
  { id: "fijos", label: "Gastos fijos", d: "M3 11l9-8 9 8M5 10v10h14V10" },
  { id: "cuotas", label: "Cuotas", d: "M2 6h20v12H2zM2 10h20" },
  { id: "sueldos", label: "Sueldos", d: "M3 17l6-6 4 4 8-8M15 7h6v6" },
  { id: "historial", label: "Historial", d: "M3 12h4l3-8 4 16 3-8h4" },
  { id: "documentos", label: "Documentos", d: "M14 3H6v18h12V7zM14 3v4h4M9 13h6M9 17h6" },
  { id: "configuracion", label: "Configuración", d: "M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" },
];
const MORE_IDS = new Set<GxView>(MORE.map((m) => m.id));

interface Props { renderLegacy: (view: ViewId) => React.ReactNode }

const Icon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);

function Inner({ renderLegacy }: Props) {
  const [view, setView] = useState<GxView>("hoy");
  const [mobileMore, setMobileMore] = useState(false); // en celular, «Más» abre la lista
  const [sheet, setSheet] = useState(false);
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

  const backChip = <button className="gx-chip gx-only-mob" onClick={() => setMobileMore(true)} style={{ marginBottom: 10 }}>‹ Más</button>;
  let body: React.ReactNode;
  if (mobileMore) body = (
    <>
      <div className="gx-top"><h1>Más</h1></div>
      <div className="gx-card">
        {MORE.map((l) => <button key={l.id} className="gx-more-item" onClick={() => pick(l.id)}><span className="gx-mi"><Icon d={l.d} /></span><span className="gx-grow">{l.label}</span><span className="gx-mute">›</span></button>)}
      </div>
      <div className="gx-card">
        <div className="gx-lbl" style={{ marginTop: 0 }}>Tema</div>
        <ThemeSwitch mode={mode} onChange={setMode} />
        <button className="gx-more-item" onClick={signOut} style={{ marginTop: 10 }}><span className="gx-mi"><Icon d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></span><span className="gx-grow">Cerrar sesión</span></button>
      </div>
    </>);
  else if (view === "hoy") body = <Hoy gx={gx} onVerMovs={() => pick("movs")} />;
  else if (view === "movs") body = <Movimientos gx={gx} />;
  else if (view === "plan") body = <Plan />;
  else if (view === "cierre") body = <>{backChip}<Cierre gx={gx} /></>;
  else if (view === "subs") body = <>{backChip}<Suscripciones /></>;
  else if (view === "ahorro") body = <Ahorro renderMetas={() => renderLegacy("metas")} />;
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
          {MAIN.map((t) => (
            <button key={t.id} className={`gx-tab ${activo(t.id) ? "on" : ""}`} onClick={() => pick(t.id)}><Icon d={t.d} />{t.label}</button>))}
          <div className="gx-navlbl gx-only-desk">Gestión</div>
          {MORE.map((t) => (
            <button key={t.id} className={`gx-tab gx-only-desk ${activo(t.id) ? "on" : ""}`} onClick={() => pick(t.id)}><Icon d={t.d} />{t.label}</button>))}
          <button className={`gx-tab gx-only-mob ${mobileMore || (MORE_IDS.has(view) && !mobileMore) ? "on" : ""}`} onClick={() => setMobileMore(true)}><Icon d="M5 12h.01M12 12h.01M19 12h.01" />Más</button>
          <div className="gx-navfoot gx-only-desk">
            <ThemeSwitch mode={mode} onChange={setMode} />
            <button className="gx-tab" onClick={signOut}><Icon d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />Cerrar sesión</button>
          </div>
        </nav>
        {sheet && <QuickSheet gx={gx} onClose={() => setSheet(false)} onSaved={() => { setSheet(false); gx.reload(); }} />}
      </div>
    </NavContext.Provider>
  );
}

export default function GxShell(props: Props) {
  return <PeriodProvider><Inner {...props} /></PeriodProvider>;
}
