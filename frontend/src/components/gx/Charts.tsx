import { useLayoutEffect, useRef, useState } from "react";
import { arsK } from "./format";

/** Ancho real del contenedor: el gráfico se dibuja a escala 1:1 y las letras no se achican en pantallas angostas. */
function useAncho(inicial = 640) {
  const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(inicial);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(240, Math.round(el.getBoundingClientRect().width))));
    ro.observe(el); setW(Math.max(240, Math.round(el.getBoundingClientRect().width)));
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export interface Seg { name: string; v: number; color: string }
export interface Barra { label: string; segs: Seg[]; negativo?: boolean }

const eje = (n: number) => (n >= 1e6 ? `${(n / 1e6).toLocaleString("es-AR", { maximumFractionDigits: 1 })} M` : n >= 1e3 ? `${Math.round(n / 1e3)} K` : String(Math.round(n)));
const nice = (max: number) => { if (max <= 0) return 1; const p = Math.pow(10, Math.floor(Math.log10(max))); const n = max / p; return ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((x) => n <= x + 1e-9) ?? 10) * p; };

/** Columnas apiladas por mes (SVG, sin dependencias). Los segmentos se apilan de abajo hacia arriba. */
export function StackedBars({ data, height = 220 }: { data: Barra[]; height?: number }) {
  const [ref, W] = useAncho();
  if (!data.length) return null;
  const padL = 44, padB = 22, padT = 8, H = height;
  const total = (b: Barra) => b.segs.reduce((s, x) => s + Math.max(0, x.v), 0);
  const top = nice(Math.max(...data.map(total)));
  const iw = W - padL - 6, ih = H - padB - padT;
  const bw = iw / data.length; const w = Math.min(34, bw * 0.66);
  const y = (v: number) => padT + ih - (v / top) * ih;
  const names = [...new Map(data.flatMap((b) => b.segs).map((s) => [s.name, s.color])).entries()];
  return (
    <div ref={ref}>
      <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" style={{ display: "block", maxWidth: "100%" }}>
        {[0, 0.5, 1].map((t) => (
          <g key={t}>
            <line x1={padL} x2={W - 6} y1={y(top * t)} y2={y(top * t)} stroke="var(--g-line)" strokeWidth="1" />
            <text x={padL - 6} y={y(top * t) + 3} textAnchor="end" fontSize="11" fill="var(--g-mute)">{eje(top * t)}</text>
          </g>))}
        {data.map((b, i) => {
          const x = padL + i * bw + (bw - w) / 2; let acc = 0;
          return (
            <g key={i}>
              {b.segs.map((s) => { const v = Math.max(0, s.v); const y0 = y(acc + v); const h = y(acc) - y0; acc += v;
                return h > 0.3 ? <rect key={s.name} x={x} y={y0} width={w} height={h} fill={s.color} rx={s === b.segs[b.segs.length - 1] ? 3 : 0}><title>{`${b.label} · ${s.name}: ${arsK(s.v)}`}</title></rect> : null; })}
              <text x={x + w / 2} y={H - 6} textAnchor="middle" fontSize="10" fill={b.negativo ? "var(--g-rose)" : "var(--g-mute)"}>{b.label}</text>
              {b.negativo && <circle cx={x + w / 2} cy={padT + 4} r="3.5" fill="var(--g-rose)"><title>{`${b.label}: no alcanza`}</title></circle>}
            </g>);
        })}
      </svg>
      <div className="gx-row" style={{ gap: 12, flexWrap: "wrap", fontSize: 12, marginTop: 4 }}>
        {names.map(([n, c]) => <span key={n} className="gx-mute"><span className="gx-dotkey" style={{ background: c }} /> {n}</span>)}
      </div>
    </div>
  );
}

/** Evolución de un saldo con línea de objetivo punteada y marca de llegada. */
export function AreaSaldo({ valores, labels, objetivo, color = "var(--g-teal-2)", llegada, fmt, height = 110 }:
  { valores: number[]; labels: string[]; objetivo?: number; color?: string; llegada?: number | null; fmt: (n: number) => string; height?: number }) {
  const [ref, W] = useAncho();
  if (!valores.length) return null;
  const H = height, padL = 6, padR = 6, padT = 14, padB = 18;
  const max = Math.max(1, objetivo ?? 0, ...valores) * 1.05;
  const xs = (i: number) => padL + (valores.length === 1 ? 0 : (i / (valores.length - 1)) * (W - padL - padR));
  const ys = (v: number) => padT + (H - padT - padB) - (Math.max(0, v) / max) * (H - padT - padB);
  const pts = valores.map((v, i) => `${xs(i)},${ys(v)}`).join(" ");
  const area = `${xs(0)},${ys(0)} ${pts} ${xs(valores.length - 1)},${ys(0)}`;
  const ll = llegada !== null && llegada !== undefined && llegada >= 0 ? llegada : null;
  return (
    <div ref={ref}><svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} role="img" style={{ display: "block", maxWidth: "100%" }}>
      <polygon points={area} fill={color} opacity="0.18" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
      {objetivo ? <g><line x1={padL} x2={W - padR} y1={ys(objetivo)} y2={ys(objetivo)} stroke="var(--g-mute)" strokeDasharray="4 4" strokeWidth="1" />
        <text x={W - padR} y={ys(objetivo) - 4} textAnchor="end" fontSize="10" fill="var(--g-mute)">objetivo {fmt(objetivo)}</text></g> : null}
      {valores.map((v, i) => <circle key={i} cx={xs(i)} cy={ys(v)} r={i === ll ? 5 : 2} fill={i === ll ? "var(--g-green)" : color}><title>{`${labels[i]}: ${fmt(v)}`}</title></circle>)}
      <text x={padL} y={H - 4} fontSize="10" fill="var(--g-mute)">{labels[0]}</text>
      <text x={W - padR} y={H - 4} textAnchor="end" fontSize="10" fill="var(--g-mute)">{labels[labels.length - 1]}</text>
      {ll !== null && <text x={Math.min(W - 60, Math.max(60, xs(ll)))} y={padT - 3} textAnchor="middle" fontSize="10" fontWeight="600" fill="var(--g-green)">llega {labels[ll]}</text>}
    </svg></div>
  );
}

/** Dona con total al centro. Los segmentos con v<=0 se ignoran. */
export function Donut({ segs, size = 168, grosor = 20, children }: { segs: Seg[]; size?: number; grosor?: number; children?: React.ReactNode }) {
  const vivos = segs.filter((s) => s.v > 0); const total = vivos.reduce((t, s) => t + s.v, 0) || 1;
  const r = (size - grosor) / 2, c = 2 * Math.PI * r; let acc = 0;
  return (
    <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
      <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} role="img" style={{ transform: "rotate(-90deg)" }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--g-line)" strokeWidth={grosor} />
        {vivos.map((s) => { const len = (s.v / total) * c; const el = (
          <circle key={s.name} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={s.color} strokeWidth={grosor} strokeDasharray={`${Math.max(0, len - 1.5)} ${c}`} strokeDashoffset={-acc}>
            <title>{`${s.name}: ${arsK(s.v)} (${Math.round((s.v / total) * 100)}%)`}</title></circle>); acc += len; return el; })}
      </svg>
      <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: grosor }}>{children}</div>
    </div>
  );
}
