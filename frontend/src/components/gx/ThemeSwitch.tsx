import type { ThemeMode } from "../../lib/theme";

const OPTS: { id: ThemeMode; label: string; d: string }[] = [
  { id: "light", label: "Claro", d: "M12 4V2m0 20v-2M4 12H2m20 0h-2M5.6 5.6 4.2 4.2m15.6 15.6-1.4-1.4M18.4 5.6l1.4-1.4M4.2 19.8l1.4-1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z" },
  { id: "dark", label: "Oscuro", d: "M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z" },
  { id: "system", label: "Sistema", d: "M3 5h18v11H3zM8 21h8M12 16v5" },
];

export default function ThemeSwitch({ mode, onChange }: { mode: ThemeMode; onChange: (m: ThemeMode) => void }) {
  return (
    <div className="gx-theme" role="group" aria-label="Tema">
      {OPTS.map((o) => (
        <button key={o.id} className={mode === o.id ? "on" : ""} onClick={() => onChange(o.id)} title={o.label} aria-label={o.label} aria-pressed={mode === o.id}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={o.d} /></svg>
          <span>{o.label}</span>
        </button>))}
    </div>
  );
}
