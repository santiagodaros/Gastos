import { Sun, Moon, Monitor, type LucideIcon } from "lucide-react";
import type { ThemeMode } from "../../lib/theme";

const OPTS: { id: ThemeMode; label: string; Ico: LucideIcon }[] = [
  { id: "light", label: "Claro", Ico: Sun },
  { id: "dark", label: "Oscuro", Ico: Moon },
  { id: "system", label: "Sistema", Ico: Monitor },
];

export default function ThemeSwitch({ mode, onChange }: { mode: ThemeMode; onChange: (m: ThemeMode) => void }) {
  return (
    <div className="gx-theme" role="group" aria-label="Tema">
      {OPTS.map((o) => (
        <button key={o.id} className={mode === o.id ? "on" : ""} onClick={() => onChange(o.id)} title={o.label} aria-label={o.label} aria-pressed={mode === o.id}>
          <o.Ico size={18} strokeWidth={1.75} />
          <span>{o.label}</span>
        </button>))}
    </div>
  );
}
