import { useCallback, useEffect, useMemo, useState } from "react";
import { cuentasApi, type Cuenta } from "../../api_client";
import { ars, arsC } from "./format";
import { useToast } from "../Toast";

const num = (v: string) => Number(v.replace(/\./g, "").replace(",", ".")) || 0;
const hace = (f: string) => { const d = Math.round((Date.now() - new Date(f + "T00:00:00").getTime()) / 86400000); return d <= 0 ? "hoy" : d === 1 ? "ayer" : `hace ${d} días`; };

/** Saldo real por cuenta contra «Te queda»: dice cuánto difiere y qué cuentas llevan tiempo sin actualizarse. */
export default function CuentasCard({ disponible }: { disponible: number }) {
  const toast = useToast();
  const [cuentas, setCuentas] = useState<Cuenta[] | null>(null);
  const [edit, setEdit] = useState<{ id: number | null; nombre: string; saldo: string; tipo: "liquida" | "inversion" } | null>(null);
  const cargar = useCallback(() => cuentasApi.list().then(setCuentas), []);
  useEffect(() => { cargar(); }, [cargar]);
  const liquidas = useMemo(() => (cuentas ?? []).filter((c) => c.tipo === "liquida" && c.moneda === "ARS"), [cuentas]);
  const inversiones = useMemo(() => (cuentas ?? []).filter((c) => c.tipo === "inversion"), [cuentas]);
  const totalLiq = liquidas.reduce((s, c) => s + c.saldo, 0);
  const dif = Math.round((totalLiq - disponible) * 100) / 100;
  const viejas = liquidas.filter((c) => (Date.now() - new Date(c.actualizado + "T00:00:00").getTime()) / 86400000 > 3);

  async function guardar() {
    if (!edit?.nombre.trim()) return;
    const body = { nombre: edit.nombre.trim(), saldo: num(edit.saldo), tipo: edit.tipo, actualizado: new Date().toISOString().slice(0, 10) };
    try { if (edit.id) await cuentasApi.update(edit.id, body); else await cuentasApi.create({ ...body, moneda: "ARS", nota: null, orden: (cuentas?.length ?? 0) + 1 }); setEdit(null); await cargar(); }
    catch (e) { toast.error(e instanceof Error ? e.message : "No se pudo guardar"); }
  }
  const fila = (c: Cuenta) => (
    <div className="gx-row" key={c.id} style={{ padding: "5px 0" }}>
      <button className="gx-grow" style={{ textAlign: "left", background: "none", border: 0, cursor: "pointer", padding: 0, color: "inherit" }} onClick={() => setEdit({ id: c.id, nombre: c.nombre, saldo: String(c.saldo), tipo: c.tipo })}>
        <b>{c.nombre}</b><div className="gx-mute" style={{ fontSize: 12 }}>actualizado {hace(c.actualizado)}{c.nota ? ` · ${c.nota}` : ""}</div></button>
      <span className="gx-num">{ars(c.saldo)}</span>
    </div>);

  if (!cuentas) return null;
  return (
    <div style={{ marginTop: 10 }}>
      <div className="gx-lbl">Controlá contra tu plata real</div>
      {liquidas.map(fila)}
      <div className="gx-row" style={{ padding: "8px 0", borderTop: "1px solid var(--g-line)" }}><b className="gx-grow">Total líquido</b><b className="gx-num">{ars(totalLiq)}</b></div>
      {totalLiq > 0 && (Math.abs(dif) < 1
        ? <div className="gx-note">✅ Coincide con «Te queda».</div>
        : <div className="gx-note amber">Diferencia de <b>{arsC(dif)}</b> contra «Te queda»: {dif < 0 ? "la app muestra más de lo que tenés (falta cargar un gasto o resumen, o sobra un ingreso)." : "tenés más que lo que muestra la app (falta cargar un ingreso, o sobra un gasto)."}
          {viejas.length > 0 && <> Ojo: {viejas.map((c) => c.nombre).join(", ")} no se actualiza{viejas.length > 1 ? "n" : ""} hace más de 3 días.</>}</div>)}
      {inversiones.length > 0 && <details style={{ marginTop: 6 }}><summary className="gx-mute" style={{ cursor: "pointer" }}>Inversiones (no cuentan para el control) · {ars(inversiones.reduce((s, c) => s + c.saldo, 0))}</summary>{inversiones.map(fila)}</details>}
      {edit ? (
        <div style={{ marginTop: 8 }}>
          <div className="gx-edit-row">
            <input className="gx-field" placeholder="Cuenta" value={edit.nombre} onChange={(e) => setEdit({ ...edit, nombre: e.target.value })} />
            <input className="gx-field" inputMode="decimal" placeholder="Saldo hoy" value={edit.saldo} onChange={(e) => setEdit({ ...edit, saldo: e.target.value })} />
            <select className="gx-field" value={edit.tipo} onChange={(e) => setEdit({ ...edit, tipo: e.target.value as "liquida" | "inversion" })}><option value="liquida">Líquida</option><option value="inversion">Inversión</option></select>
          </div>
          <div className="gx-row" style={{ gap: 6 }}>
            <button className="gx-btn" onClick={guardar}>Guardar</button><button className="gx-chip" onClick={() => setEdit(null)}>Cancelar</button>
            {edit.id && <button className="gx-chip" onClick={async () => { if (confirm("¿Eliminar la cuenta?")) { await cuentasApi.delete(edit.id!); setEdit(null); await cargar(); } }}>Eliminar</button>}
          </div>
        </div>) : <button className="gx-chip" style={{ marginTop: 6 }} onClick={() => setEdit({ id: null, nombre: "", saldo: "", tipo: "liquida" })}>+ Agregar cuenta</button>}
    </div>
  );
}
