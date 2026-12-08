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

/** Carga todo lo que necesitan Hoy y Movimientos para un mes de cobro. */
export function useGx(anio: number, mes: number): GxData {
  const [d, setD] = useState<Omit<GxData, "reload" | "loading" | "error">>({
    resumen: null, gastos: [], sobres: [], tarjetas: [], cuotas: [], categorias: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    let off = false;
    setLoading(true);
    Promise.all([
      resumenApi.get(anio, mes), gastosApi.list(anio, mes), sobresApi.list(),
      tarjetasApi.list(), cuotasApi.list(), categoriasApi.list(),
    ]).then(([resumen, gastos, sobres, tarjetas, cuotas, categorias]) => {
      if (off) return;
      setD({ resumen, gastos, sobres, tarjetas, cuotas, categorias });
      setError(null);
    }).catch((e) => !off && setError(e instanceof Error ? e.message : "Error al cargar"))
      .finally(() => !off && setLoading(false));
    return () => { off = true; };
  }, [anio, mes, tick]);

  return { ...d, loading, error, reload };
}
