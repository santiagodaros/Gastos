import { useState } from "react";
import { NavContext } from "../../lib/nav";
import { PeriodProvider, usePeriod } from "../../lib/period";
import { useAuth } from "../../lib/auth";
import { useTheme } from "../../lib/theme";
import NotificationBell from "../NotificationBell";
import type { ViewId } from "../Sidebar";
import Hoy from "../../views/Hoy/Hoy";
import Movimientos from "../../views/Movimientos/Movimientos";
import QuickSheet from "./QuickSheet";
import { useGx } from "./useGx";
import "../../styles/gx.css";

type Tab = "hoy" | "movs" | "plan" | "ahorro" | "mas";
const TABS: { id: Tab; label: string; d: string }[] = [
  { id: "hoy", label: "Hoy", d: "M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
  { id: "movs", label: "Movimientos", d: "M4 6h16M4 12h16M4 18h10" },
  { id: "plan", label: "Plan", d: "M4 19V9m6 10V5m6 14v-7m4 7H2" },
  { id: "ahorro", label: "Ahorro", d: "M12 3v18M7 8c0-2 2-3 5-3s5 1 5 3-2 3-5 3-5 1-5 3 2 3 5 3 5-1 5-3" },
  { id: "mas", label: "Más", d: "M5 12h.01M12 12h.01M19 12h.01" },
];

const LEGACY: { id: ViewId; label: string; icon: string }[] = [
  { id: "dashboard", label: "Dashboard", icon: "⬡" }, { id: "gastos", label: "Gastos mensuales", icon: "↕" },
  { id: "fijos", label: "Gastos fijos", icon: "◈" }, { id: "cuotas", label: "Cuotas", icon: "⊞" },
  { id: "sueldos", label: "Sueldos", icon: "◎" }, { id: "metas", label: "Metas de ahorro", icon: "◇" },
  { id: "historial", label: "Historial", icon: "◱" }, { id: "documentos", label: "Documentos", icon: "▤" },
  { id: "configuracion", label: "Configuración", icon: "⚙" },
];

interface Props { renderLegacy: (view: ViewId) => React.ReactNode }

function Inner({ renderLegacy }: Props) {
  const [tab, setTab] = useState<Tab>("hoy");
  const [legacy, setLegacy] = useState<ViewId | null>(null);
  const [sheet, setSheet] = useState(false);
  const { anio, mes } = usePeriod();
  const gx = useGx(anio, mes);
  const { signOut } = useAuth();
  const { theme, toggleTheme } = useTheme();

  // Las vistas viejas navegan con useNav(): las mando a su pantalla heredada.
  const go = (v: ViewId) => {
    if (v === "metas") { setLegacy(null); setTab("ahorro"); }
    else if (v === "gastos") { setLegacy(null); setTab("movs"); }
    else if (v === "dashboard") { setLegacy(null); setTab("hoy"); }
    else { setLegacy(v); setTab("mas"); }
  };
  const pick = (t: Tab) => { setLegacy(null); setTab(t); };

  let body: React.ReactNode;
  if (tab === "mas" && legacy) body = (
    <>
      <button className="gx-chip" onClick={() => setLegacy(null)} style={{ marginBottom: 10 }}>‹ Más</button>
      <div className="gx-legacy">{renderLegacy(legacy)}</div>
    </>);
  else if (tab === "mas") body = (
    <>
      <div className="gx-top"><h1>Más</h1><NotificationBell onChanged={gx.reload} /></div>
      <div className="gx-card">
        {LEGACY.map((l) => <button key={l.id} className="gx-more-item" onClick={() => setLegacy(l.id)}><span>{l.icon}</span><span className="gx-grow">{l.label}</span><span className="gx-mute">›</span></button>)}
      </div>
      <div className="gx-card">
        <button className="gx-more-item" onClick={toggleTheme}><span>◐</span><span className="gx-grow">Tema: {theme === "dark" ? "oscuro" : "claro"} (vistas heredadas)</span></button>
        <button className="gx-more-item" onClick={signOut}><span>⎋</span><span className="gx-grow">Cerrar sesión</span></button>
      </div>
    </>);
  else if (tab === "hoy") body = <Hoy gx={gx} onVerMovs={() => pick("movs")} />;
  else if (tab === "movs") body = <Movimientos gx={gx} />;
  else if (tab === "plan") body = <div className="gx-legacy">{renderLegacy("historial")}</div>;
  else body = <div className="gx-legacy">{renderLegacy("metas")}</div>;

  return (
    <NavContext.Provider value={go}>
      <div className="gx">
        <div className="gx-wrap">{body}</div>
        {!(tab === "mas" && legacy) && <button className="gx-fab" aria-label="Cargar gasto" onClick={() => setSheet(true)}>+</button>}
        <nav className="gx-tabs">
          {TABS.map((t) => (
            <button key={t.id} className={`gx-tab ${tab === t.id ? "on" : ""}`} onClick={() => pick(t.id)}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={t.d} /></svg>{t.label}
            </button>))}
        </nav>
        {sheet && <QuickSheet gx={gx} onClose={() => setSheet(false)} onSaved={() => { setSheet(false); gx.reload(); }} />}
      </div>
    </NavContext.Provider>
  );
}

export default function GxShell(props: Props) {
  return <PeriodProvider><Inner {...props} /></PeriodProvider>;
}
