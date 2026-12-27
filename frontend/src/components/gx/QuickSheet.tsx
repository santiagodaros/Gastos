import { useMemo, useState } from "react";
import { gastosApi, cuotasApi, ingresosExtraApi } from "../../api_client";
import { hoyISO, mesDeImpacto, nombreMes, parseISO, resumenDeCompra } from "../../lib/ciclo";
import { useToast } from "../Toast";
import { ars } from "./format";
import ImpactoCompra from "./ImpactoCompra";
import { actualizarBadge, encolar, esErrorDeRed } from "../../lib/cola";
import type { GxData } from "./useGx";

/** Hoja de carga rápida: "3500 café" y listo. Calcula sola a qué mes de cobro impacta. */
export default function QuickSheet({ gx, onClose, onSaved, inicial = "" }: { gx: GxData; onClose: () => void; onSaved: () => void; inicial?: string }) {
  const toast = useToast();
  const [txt, setTxt] = useState(inicial);
  const [usd, setUsd] = useState(false);
  const [cat, setCat] = useState<string>("");
  const [medio, setMedio] = useState<"efectivo" | "debito" | number>("debito"); // número = id tarjeta crédito
  const [cuotas, setCuotas] = useState(1);
  const [fecha, setFecha] = useState(hoyISO());
  const [saving, setSaving] = useState(false);
  const [dividir, setDividir] = useState(false);   // parte que te devuelven otras personas
  const [devuelven, setDevuelven] = useState("");
  const [quien, setQuien] = useState("");

  const creditos = gx.tarjetas.filter((t) => t.activa && !/d[eé]bito/i.test(t.tipo));
  const tarjeta = typeof medio === "number" ? gx.tarjetas.find((t) => t.id === medio) : undefined;

  // "3500 café" · "1.250,50 uber" · "café 3500"
  const parsed = useMemo(() => {
    const m = txt.match(/(\d[\d.,]*)/);
    if (!m) return { monto: 0, nombre: txt.trim() };
    let raw = m[1];
    if (/,\d{1,2}$/.test(raw)) raw = raw.replace(/\./g, "").replace(",", ".");
    else raw = raw.replace(/[.,]/g, "");
    return { monto: Number(raw) || 0, nombre: txt.replace(m[1], "").trim() };
  }, [txt]);

  const impacto = useMemo(() => mesDeImpacto(parseISO(fecha), tarjeta), [fecha, tarjeta]);
  const venc = tarjeta?.dia_cierre && tarjeta.dia_vencimiento
    ? resumenDeCompra(parseISO(fecha), tarjeta.dia_cierre, tarjeta.dia_vencimiento) : null;
  const categoria = cat || gx.categorias.find((c) => c.nombre === "Otros")?.nombre || gx.categorias[0]?.nombre || "Otros";
  const moneda = usd ? "USD" : "ARS";
  const puedeGuardar = parsed.monto > 0 && !saving; // sin detalle: usa la categoría como nombre

  async function guardar() {
    setSaving(true);
    try {
      const base = parsed.nombre || categoria;
      const nombre = base.charAt(0).toUpperCase() + base.slice(1);
      if (tarjeta && cuotas > 1) {
        const bodyCuota = {
          nombre, monto_cuota: Math.round((parsed.monto / cuotas) * 100) / 100, cuota_actual: 1, total_cuotas: cuotas,
          mes_inicio: impacto.mes, anio_inicio: impacto.anio, activa: 1, moneda, tarjeta_id: tarjeta.id, categoria, nota: null,
        };
        try { await cuotasApi.create(bodyCuota); }
        catch (e) { if (esErrorDeRed(e)) { actualizarBadge(encolar({ tipo: "cuota", body: bodyCuota })); toast.success("Sin conexión: quedó guardado en el teléfono y se sube solo"); onSaved(); return; } throw e; }
      } else {
        const ajeno = dividir && !(cuotas > 1) ? Math.min(parsed.monto, Number(devuelven.replace(/\./g, "").replace(",", ".")) || 0) : 0;
        const nuevo = async (n: string, monto: number, c: string) => {
          const body = {
            mes: impacto.mes, anio: impacto.anio, nombre: n, monto, categoria: c, moneda, nota: null, fecha,
            tarjeta_id: tarjeta?.id ?? null, verificado: false,
            medio: typeof medio === "number" ? "credito" : medio, comprobante_url: null,
          };
          try { await gastosApi.create(body); }
          catch (e) { if (esErrorDeRed(e) && !(ajeno > 0)) { actualizarBadge(encolar({ tipo: "gasto", body })); sinRed = true; } else throw e; }
        };
        let sinRed = false;
        if (ajeno > 0) {
          // mi parte va a la categoría (cuenta para el sobre); la de terceros queda aparte y como «a cobrar»
          if (parsed.monto - ajeno > 0) await nuevo(nombre, parsed.monto - ajeno, categoria);
          await nuevo(`${nombre} (parte de ${quien.trim() || "otros"})`, ajeno, "A cobrar (amigas)");
          await ingresosExtraApi.create({ mes: impacto.mes, anio: impacto.anio, nombre: `A cobrar: ${nombre}${quien.trim() ? ` (${quien.trim()})` : ""}`, monto: ajeno, moneda, fecha_esperada: null, cobrado: false, fecha_cobro: null, reparto: null });
        } else await nuevo(nombre, parsed.monto, categoria);
        if (sinRed) { toast.success("Sin conexión: quedó guardado en el teléfono y se sube solo"); onSaved(); return; }
      }
      toast.success(tarjeta && cuotas > 1 ? `Guardado: ${cuotas} cuotas desde ${nombreMes(impacto.mes)}` : `Guardado en ${nombreMes(impacto.mes)}`);
      onSaved();
    } catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); setSaving(false); }
  }

  return (
    <div className="gx-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gx-sheet" role="dialog" aria-label="Cargar gasto">
        <div className="gx-row"><h3 className="gx-grow">Nuevo gasto</h3>
          <button className="gx-chip" onClick={() => setUsd((u) => !u)}>{usd ? "US$" : "ARS"}</button></div>
        <input className="gx-amount" autoFocus inputMode="text" placeholder="3500 café" value={txt}
          onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && puedeGuardar && guardar()} />
        <div className="gx-mute" style={{ marginTop: 6 }}>{parsed.monto > 0 ? <b>{usd ? `US$${parsed.monto}` : ars(parsed.monto)}</b> : "Escribí el monto (y un detalle si querés)"} {parsed.nombre && `· ${parsed.nombre}`}</div>

        <div className="gx-lbl">Medio</div>
        <div className="gx-chips" style={{ marginTop: 6 }}>
          <button className={`gx-chip ${medio === "debito" ? "on" : ""}`} onClick={() => { setMedio("debito"); setCuotas(1); }}>Débito</button>
          <button className={`gx-chip ${medio === "efectivo" ? "on" : ""}`} onClick={() => { setMedio("efectivo"); setCuotas(1); }}>Efectivo</button>
          {creditos.map((t) => <button key={t.id} className={`gx-chip ${medio === t.id ? "on" : ""}`} onClick={() => setMedio(t.id)}>💳 {t.nombre}</button>)}
        </div>

        <div className="gx-lbl">Categoría</div>
        <div className="gx-chips" style={{ marginTop: 6 }}>
          {gx.categorias.map((c) => <button key={c.id} className={`gx-chip ${categoria === c.nombre ? "on" : ""}`} onClick={() => setCat(c.nombre)}>{c.icono ? `${c.icono} ` : ""}{c.nombre}</button>)}
        </div>

        {tarjeta && (
          <>
            <div className="gx-lbl">Cuotas</div>
            <div className="gx-step" style={{ margin: "6px 0" }}>
              <button onClick={() => setCuotas((n) => Math.max(1, n - 1))}>−</button>
              <b>{cuotas === 1 ? "1 pago" : `${cuotas} cuotas`}</b>
              <button onClick={() => setCuotas((n) => Math.min(24, n + 1))}>+</button>
              {cuotas > 1 && parsed.monto > 0 && <span className="gx-mute">de {ars(parsed.monto / cuotas)}</span>}
            </div>
          </>
        )}

        {!(tarjeta && cuotas > 1) && (dividir ? (
          <>
            <div className="gx-lbl">Lo que te devuelven otras personas</div>
            <div className="gx-edit-row">
              <input className="gx-field" inputMode="decimal" placeholder="Monto que te devuelven" value={devuelven} onChange={(e) => setDevuelven(e.target.value)} />
              <input className="gx-field" placeholder="¿Quién? (opcional)" value={quien} onChange={(e) => setQuien(e.target.value)} />
            </div>
            <div className="gx-mute" style={{ fontSize: 12 }}>Tu parte cuenta en la categoría y en el sobre; lo de los demás queda como «a cobrar» hasta que lo marques cobrado.</div>
          </>) : <button className="gx-chip" style={{ marginTop: 8 }} onClick={() => setDividir(true)}>🤝 Me devuelven una parte</button>)}

        <div className="gx-lbl">Fecha</div>
        <input className="gx-field" type="date" value={fecha} onChange={(e) => setFecha(e.target.value || hoyISO())} />

        <ImpactoCompra tarjeta={tarjeta?.nombre} resumen={venc} impacto={impacto} cuotas={tarjeta ? cuotas : 1} monto={parsed.monto} moneda={moneda} />
        <button className="gx-btn" disabled={!puedeGuardar} onClick={guardar}>{saving ? "Guardando…" : "Guardar"}</button>
      </div>
    </div>
  );
}
