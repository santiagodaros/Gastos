import { useEffect, useRef, useState } from "react";

/** Anima una cifra de su valor anterior al nuevo. Con «reducir movimiento» activado, salta directo al valor. */
export function useCountUp(valor: number, ms = 600): number {
  const [v, setV] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || prev.current === valor) { setV(valor); prev.current = valor; return; }
    const desde = prev.current; const t0 = performance.now(); let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / ms); const e = 1 - Math.pow(1 - k, 3);
      setV(desde + (valor - desde) * e);
      if (k < 1) raf = requestAnimationFrame(tick); else prev.current = valor;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [valor, ms]);
  return v;
}
