import { useCallback, useEffect, useState } from "react";
import {
  resumenApi, gastosApi, sobresApi, tarjetasApi, cuotasApi, categoriasApi,
  type Resumen, type GastoMensual, type Sobre, type Tarjeta, type Cuota, type Categoria,
} from "../../api_client";

export interface GxData {
  resumen: Resumen | null; gastos: GastoMensual[]; sobres: Sobre[];
  tarjetas: Tarjeta[]; cuotas: Cuota[]; categorias: Categoria[];
  loading: boolean; error: string | null; reload: () => void;
}

const CACHE = "gx-cache-v1:";
type Datos = Omit<GxData, "reload" | "loading" | "error">;
const vacio = (): Datos => ({ resumen: null, gastos: [], sobres: [], tarjetas: [], cuotas: [], categorias: [] });
function leerCache(anio: number, mes: number): Datos | null {
  try { const t = localStorage.getItem(`${CACHE}${anio}-${mes}`); return t ? (JSON.parse(t) as Datos) : null; } catch { return null; }
}
/** Se llama al cerrar sesión: no deja datos financieros guardados en el dispositivo. */
export function limpiarCacheGx() {
  try { Object.keys(localStorage).filter((k) => k.startsWith(CACHE)).forEach((k) => localStorage.removeItem(k)); } catch { /* sin storage */ }
}

/** Carga todo lo que necesitan Hoy y Movimientos para un mes de cobro.
 *  Abre al instante con lo último que vio este dispositivo y se actualiza en cuanto llega la red (o queda con eso si no hay). */
export function useGx(anio: number, mes: number): GxData {
  const [d, setD] = useState<Datos>(() => leerCache(anio, mes) ?? vacio());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let off = false;
    setLoading(true);
    const cache = leerCache(anio, mes);
    if (cache) setD(cache); else setD(vacio());
    Promise.all([
      resumenApi.get(anio, mes), gastosApi.list(anio, mes), sobresApi.list(),
      tarjetasApi.list(), cuotasApi.list(), categoriasApi.list(),
    ]).then(([resumen, gastos, sobres, tarjetas, cuotas, categorias]) => {
      if (off) return;
      const nuevo = { resumen, gastos, sobres, tarjetas, cuotas, categorias };
      setD(nuevo);
      setError(null);
      try { localStorage.setItem(`${CACHE}${anio}-${mes}`, JSON.stringify(nuevo)); } catch { /* sin espacio */ }
    }).catch((e) => !off && !cache && setError(e instanceof Error ? e.message : "Error al cargar")) // con datos guardados, sin red no se muestra error
      .finally(() => !off && setLoading(false));
    return () => { off = true; };
  }, [anio, mes, tick]);

  return { ...d, loading, error, reload };
}
