import { useCallback, useEffect, useMemo, useState } from "react";
import { gastosPorCompra, sobresMovApi, type SobreMov } from "../../api_client";
import { iso, rangoCiclo, sumarMes } from "../../lib/ciclo";
import { estadoSobres, reservaAlRitmo, reservaSobres, type GastoIn, type SobreEst } from "../../lib/sobres";
import type { GxData } from "./useGx";

/** Sobres del mes de cobro, medidos por fecha de compra (con cualquier medio). Trae 3 ciclos más para el promedio. */
export function useSobres(gx: GxData, anio: number, mes: number) {
  const [gastos, setGastos] = useState<GastoIn[]>([]);
  const [movs, setMovs] = useState<SobreMov[]>([]);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let off = false;
    const ini = rangoCiclo(sumarMes({ anio, mes }, -3)).desde; const fin = rangoCiclo({ anio, mes }).hasta;
    Promise.all([gastosPorCompra(iso(ini), iso(fin), ini.getFullYear() - 1, fin.getFullYear() + 1), sobresMovApi.list(anio, mes)])
      .then(([g, m]) => { if (!off) { setGastos(g); setMovs(m); } }).catch(() => {});
    return () => { off = true; };
  }, [anio, mes, tick, gx.sobres.length]);

  const est: SobreEst[] = useMemo(() => {
    if (!gx.resumen) return [];
    const credito = new Set(gx.tarjetas.filter((t) => (t.tipo ?? "").toLowerCase().startsWith("cr")).map((t) => t.id));
    return estadoSobres({ sobres: gx.sobres, gastos, movs, dolar: gx.resumen.dolar_rate, ciclo: { anio, mes }, creditoIds: credito });
  }, [gx.sobres, gx.tarjetas, gx.resumen, gastos, movs, anio, mes]);
  return { est, movs, reload, reserva: reservaSobres(est), alRitmo: reservaAlRitmo(est) };
}
