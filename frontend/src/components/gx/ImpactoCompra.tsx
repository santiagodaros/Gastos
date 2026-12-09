import { nombreMes, sumarMes, type Mes } from "../../lib/ciclo";
import { ars } from "./format";

const fd = (d: Date) => `${d.getDate()}/${d.getMonth() + 1}`;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

interface Props {
  tarjeta?: string;
  /** Cierre y vencimiento del resumen que incluye la compra (solo crédito con fechas cargadas). */
  resumen?: { cierre: Date; vencimiento: Date } | null;
  /** Mes de cobro en que impacta (la 1ª cuota, si es en cuotas). */
  impacto: Mes;
  cuotas: number;
  monto: number;
  moneda?: "ARS" | "USD";
}

/** Responde «¿cuándo me pega esto?»: tarjeta → cierre → vencimiento → mes de cobro, y el calendario de cuotas. */
export default function ImpactoCompra({ tarjeta, resumen, impacto, cuotas, monto, moneda = "ARS" }: Props) {
  const fmt = (n: number) => (moneda === "USD" ? `US$${n.toFixed(2)}` : ars(n));
  const meses = Array.from({ length: cuotas }, (_, i) => sumarMes(impacto, i));
  const cuota = cuotas > 0 ? monto / cuotas : 0;
  const ultimo = meses[meses.length - 1];
  const visibles: (Mes | null)[] = cuotas > 6 ? [...meses.slice(0, 3), null, ...meses.slice(-2)] : meses;

  return (
    <div className="gx-impacto">
      {!tarjeta ? (
        <p>Es un gasto de contado: <b>descuenta de {nombreMes(impacto.mes)}</b>, el mes de cobro en el que lo hacés.</p>
      ) : (
        <>
          <ol className="gx-steps">
            <li><b>Hoy</b><span>comprás con {tarjeta}</span></li>
            {resumen && <li><b>{fd(resumen.cierre)}</b><span>cierra el resumen</span></li>}
            {resumen && <li><b>{fd(resumen.vencimiento)}</b><span>vence: lo pagás</span></li>}
            <li className="on"><b>{cap(nombreMes(impacto.mes))}</b><span>{cuotas > 1 ? "1ª cuota" : "impacta"}</span></li>
          </ol>
          {!resumen && <p className="gx-mute">Esta tarjeta no tiene cierre/vencimiento cargados (Configuración → Tarjetas): lo cuento en el ciclo de la compra.</p>}
          {cuotas > 1 && (
            <>
              <div className="gx-cal">
                {visibles.map((m, i) => m === null
                  ? <span key={`s${i}`} className="gx-cal-gap">…</span>
                  : <span key={i} className={`gx-cal-m ${i === 0 ? "on" : ""}`}><i>{cap(nombreMes(m.mes)).slice(0, 3)} {String(m.anio).slice(2)}</i><b>{fmt(cuota)}</b></span>)}
              </div>
              <p className="gx-mute">{cuotas} cuotas de <b>{fmt(cuota)}</b>: de {nombreMes(impacto.mes)} {impacto.anio} a {nombreMes(ultimo.mes)} {ultimo.anio}. En el mes de la compra <b>no</b> se descuenta nada.</p>
            </>)}
          {cuotas === 1 && <p className="gx-mute">Se descuenta entero con el cobro de <b>{nombreMes(impacto.mes)}</b>; antes no te afecta.</p>}
        </>)}
    </div>
  );
}
