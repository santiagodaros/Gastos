import { useState, useEffect } from "react";
import { fijosApi, fijosPagosApi, categoriasApi, tarjetasApi, type GastoFijo, type GastoFijoCreate, type Categoria, type Tarjeta } from "../../api_client";
import { getCotizacionDolar } from "../../lib/finance";
import { Card } from "../../components/Card";
import { Modal } from "../../components/Modal";
import { nombreMes } from "../../lib/ciclo";
import PeriodSelector from "../../components/PeriodSelector";
import { usePeriod } from "../../lib/period";
import "../../styles/abm.css";

const MONEDAS = ["ARS", "USD"];

const EMPTY_FORM: GastoFijoCreate = {
  nombre: "",
  monto: 0,
  activo: 1,
  moneda: "ARS",
  mes: new Date().getMonth() + 1,
  anio: new Date().getFullYear(),
  categoria: "Sin categoría",
  nota: null,
};

function fmt(n: number, moneda: string) {
  if (moneda === "USD") return `U$D ${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
}

export default function Fijos() {
  const { anio, mes, prev, next, goToday, isCurrent } = usePeriod();

  const [items, setItems]       = useState<GastoFijo[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [dolarRate, setDolarRate] = useState(0);
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState<string | null>(null);

  const [modal, setModal]       = useState<"add" | "edit" | null>(null);
  const [editItem, setEditItem] = useState<GastoFijo | null>(null);
  const [form, setForm]         = useState<GastoFijoCreate>({ ...EMPTY_FORM });
  const [toDelete, setToDelete] = useState<GastoFijo | null>(null);
  const [alcance, setAlcance] = useState<"adelante" | "mes">("adelante");
  const [alcanceDel, setAlcanceDel] = useState<"mes" | "adelante" | "todo">("adelante");
  const periodoTxt = `${nombreMes(mes)} ${anio}`;
  const [deleting, setDeleting] = useState(false);
  const [pagados, setPagados] = useState<Set<number>>(new Set());
  useEffect(() => { fijosPagosApi.list(anio, mes).then((l) => setPagados(new Set(l.map((x) => x.grupo_id)))); }, [anio, mes]);
  async function alternarPago(item: GastoFijo) {
    const ya = pagados.has(item.grupo_id);
    try { if (ya) await fijosPagosApi.desmarcar(item.grupo_id, anio, mes); else await fijosPagosApi.marcar(item.grupo_id, anio, mes);
      setPagados((p) => { const n = new Set(p); if (ya) n.delete(item.grupo_id); else n.add(item.grupo_id); return n; }); }
    catch (e) { setError(e instanceof Error ? e.message : "No se pudo guardar"); }
  }


  function load() {
    setLoading(true);
    setError(null);
    fijosApi.listVigentes(anio, mes)
      .then(setItems)
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [anio, mes]);
  useEffect(() => {
    getCotizacionDolar().then(setDolarRate).catch(() => {});
    categoriasApi.list().then(setCategorias).catch(() => {});
    tarjetasApi.list().then(setTarjetas).catch(() => {});
  }, []);

  function openAdd() {
    setForm({ ...EMPTY_FORM, mes, anio });
    setEditItem(null);
    setModal("add");
  }

  function openEdit(item: GastoFijo) {
    // mes/anio = currently viewed month, so the change applies "from here forward"
    setForm({ nombre: item.nombre, monto: item.monto, activo: item.activo, moneda: item.moneda, mes, anio, categoria: item.categoria || "Sin categoría", nota: item.nota ?? null, ...(item.dia_pago !== undefined ? { dia_pago: item.dia_pago } : {}), ...(item.fin_prueba !== undefined ? { fin_prueba: item.fin_prueba } : {}), ...(item.tarjeta_id !== undefined ? { tarjeta_id: item.tarjeta_id } : {}) });
    setEditItem(item);
    setAlcance("adelante");
    setModal("edit");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      if (modal === "edit" && editItem) {
        const { mes: _m, anio: _a, ...cambios } = form; void _m; void _a;
        await fijosApi.aplicar(editItem, { anio, mes }, alcance, cambios);
      } else {
        await fijosApi.create(form);
      }
      setModal(null);
      load();
    } catch (e: unknown) {
      alert((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!toDelete) return;
    setDeleting(true);
    try {
      await fijosApi.quitar(toDelete, { anio, mes }, alcanceDel);
      setToDelete(null);
      load();
    } finally {
      setDeleting(false);
    }
  }

  const activos  = items.filter((i) => i.activo);
  const totalARS = activos.reduce((s, i) => {
    return s + (i.moneda === "USD" ? i.monto * dolarRate : i.monto);
  }, 0);

  return (
    <div className="abm">
      <div className="abm__toolbar">
        <div className="abm__toolbar-left">
          <PeriodSelector anio={anio} mes={mes} onPrev={prev} onNext={next} onToday={goToday} isCurrent={isCurrent} />
          {!loading && (
            <span className="badge badge--neutral">{activos.length} activos</span>
          )}
        </div>
        <button className="btn-primary" onClick={openAdd}>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
          </svg>
          Agregar
        </button>
      </div>

      {error && <p style={{ color: "var(--negative)", fontSize: "var(--text-sm)" }}>{error}</p>}

      <Card>
        {loading ? (
          <div className="abm-loading"><div className="spinner" /></div>
        ) : items.length === 0 ? (
          <div className="abm-empty">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
              <polyline points="9 22 9 12 15 12 15 22" />
            </svg>
            Sin gastos fijos para este período
          </div>
        ) : (
          <table className="abm-table">
            <thead>
              <tr>
                <th>Nombre</th>
                <th>Estado</th>
                <th style={{ textAlign: "right" }}>Monto</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr key={item.id} style={{ opacity: item.activo ? 1 : 0.45 }}>
                  <td>
                    <span style={{ color: "var(--text-primary)", fontWeight: "var(--font-medium)" }}>{categorias.find((c) => c.nombre === item.categoria)?.icono ?? ""} {item.nombre}</span>
                    {item.dia_pago ? <div style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)", marginTop: 2 }}>día {item.dia_pago}</div> : null}
                    {item.tarjeta_id ? <div style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)", marginTop: 2 }}>💳 {tarjetas.find((t) => t.id === item.tarjeta_id)?.nombre ?? "Tarjeta"}</div> : null}
                    {item.nota && <div style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)", marginTop: 2 }}>{item.nota}</div>}
                  </td>
                  <td>
                    <span className={`badge ${item.activo ? "badge--positive" : "badge--neutral"}`}>
                      {item.activo ? "Activo" : "Inactivo"}
                    </span>
                    {item.activo === 1 && !item.tarjeta_id && item.monto > 0 && (
                      <button type="button" className={`badge ${pagados.has(item.grupo_id) ? "badge--positive" : "badge--neutral"}`} style={{ marginLeft: 6, cursor: "pointer", border: 0 }} onClick={() => alternarPago(item)}>
                        {pagados.has(item.grupo_id) ? "✓ Pagado" : "Marcar pagado"}
                      </button>)}
                  </td>
                  <td className="num">{fmt(item.monto, item.moneda)}</td>
                  <td>
                    <div className="row-actions">
                      <button className="row-action-btn" onClick={() => openEdit(item)} title="Editar">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                          <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                        </svg>
                      </button>
                      <button className="row-action-btn danger" onClick={() => { setAlcanceDel("adelante"); setToDelete(item); }} title="Sacar">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                        </svg>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2} style={{ paddingTop: "var(--space-4)", fontSize: "var(--text-xs)", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                  Total activos ARS
                  {dolarRate > 0 && <span style={{ display: "block", marginTop: 2, textTransform: "none", letterSpacing: 0 }}>USD @ {fmt(dolarRate, "ARS")}</span>}
                </td>
                <td className="num" style={{ paddingTop: "var(--space-4)", color: "var(--text-primary)", fontWeight: "var(--font-bold)" }}>
                  {fmt(totalARS, "ARS")}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </Card>

      {modal && (
        <Modal title={modal === "add" ? "Nuevo Gasto Fijo" : "Editar Gasto Fijo"} onClose={() => setModal(null)}>
          <form className="form" onSubmit={handleSubmit}>
            <div className="form__field">
              <label className="form__label">Nombre</label>
              <input
                className="form__input"
                value={form.nombre}
                onChange={(e) => setForm({ ...form, nombre: e.target.value })}
                placeholder="Ej: Alquiler, expensas..."
                required
                autoFocus
              />
            </div>
            <div className="form__row">
              <div className="form__field">
                <label className="form__label">Monto</label>
                <input
                  className="form__input"
                  type="number"
                  min={0}
                  step="0.01"
                  value={form.monto || ""}
                  onChange={(e) => setForm({ ...form, monto: parseFloat(e.target.value) || 0 })}
                  required
                />
              </div>
              <div className="form__field">
                <label className="form__label">Moneda</label>
                <select className="form__select" value={form.moneda} onChange={(e) => setForm({ ...form, moneda: e.target.value })}>
                  {MONEDAS.map((m) => <option key={m}>{m}</option>)}
                </select>
              </div>
            </div>
            <div className="form__row">
              <div className="form__field">
                <label className="form__label">Categoría</label>
                <select className="form__select" value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })}>
                  <option value="Sin categoría">Sin categoría</option>
                  {categorias.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
                </select>
              </div>
              <div className="form__field">
                <label className="form__label">Estado</label>
                <select className="form__select" value={form.activo} onChange={(e) => setForm({ ...form, activo: parseInt(e.target.value) })}>
                  <option value={1}>Activo</option>
                  <option value={0}>Inactivo</option>
                </select>
              </div>
            </div>
            <div className="form__field">
              <label className="form__label">Se paga con</label>
              <select className="form__select" value={form.tarjeta_id ?? ""} onChange={(e) => setForm({ ...form, tarjeta_id: e.target.value ? parseInt(e.target.value) : null })}>
                <option value="">Cuenta / débito / efectivo</option>
                {tarjetas.filter((t) => t.activa !== 0).map((t) => <option key={t.id} value={t.id}>{t.nombre} ···{t.ultimos_4}</option>)}
              </select>
            </div>
            <div className="form__row">
              <div className="form__field">
                <label className="form__label">Día de cobro <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(opcional)</span></label>
                <input className="form__input" type="number" min={1} max={31} value={form.dia_pago ?? ""} onChange={(e) => setForm({ ...form, dia_pago: e.target.value ? Math.min(31, Math.max(1, parseInt(e.target.value))) : null })} placeholder="Ej: 10" />
              </div>
              <div className="form__field">
                <label className="form__label">Fin de prueba gratis <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(opcional)</span></label>
                <input className="form__input" type="date" value={form.fin_prueba ?? ""} onChange={(e) => setForm({ ...form, fin_prueba: e.target.value || null })} />
              </div>
            </div>
            <div className="form__field">
              <label className="form__label">Nota <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0 }}>(opcional)</span></label>
              <textarea
                className="form__input"
                value={form.nota ?? ""}
                onChange={(e) => setForm({ ...form, nota: e.target.value || null })}
                placeholder="Ej: contrato vence en diciembre..."
                rows={2}
                style={{ resize: "vertical" }}
              />
            </div>
            {modal === "edit" && (
              <div className="form__field">
                <label className="form__label">¿Hasta cuándo aplica este cambio?</label>
                <label style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "4px 0" }}>
                  <input type="radio" checked={alcance === "adelante"} onChange={() => setAlcance("adelante")} />
                  <span>Desde {periodoTxt} en adelante<br /><small style={{ color: "var(--text-muted)" }}>Los meses anteriores quedan como estaban; reemplaza cualquier cambio que ya tengas cargado más adelante.</small></span>
                </label>
                <label style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "4px 0" }}>
                  <input type="radio" checked={alcance === "mes"} onChange={() => setAlcance("mes")} />
                  <span>Solo {periodoTxt}<br /><small style={{ color: "var(--text-muted)" }}>El mes siguiente vuelve a como estaba. Con «Inactivo» es «este mes no hubo».</small></span>
                </label>
              </div>
            )}
            <div className="form__actions">
              <button type="button" className="btn-ghost" onClick={() => setModal(null)}>Cancelar</button>
              <button type="submit" className="btn-primary" disabled={saving}>{saving ? "Guardando..." : "Guardar"}</button>
            </div>
          </form>
        </Modal>
      )}

      {toDelete && (
        <Modal title={`Sacar «${toDelete.nombre}»`} onClose={() => setToDelete(null)}>
          <div className="form">
            {([
              ["mes", `Solo ${periodoTxt}`, "Este mes no hubo; el mes siguiente vuelve a contar."],
              ["adelante", `Desde ${periodoTxt} en adelante`, "Deja de contar de acá en más. Los meses anteriores quedan intactos y podés reactivarlo."],
              ["todo", "Borrarlo por completo", "Se elimina también de los meses anteriores: cambian los totales del historial."],
            ] as const).map(([v, t, d]) => (
              <label key={v} style={{ display: "flex", gap: 8, alignItems: "flex-start", padding: "6px 0" }}>
                <input type="radio" checked={alcanceDel === v} onChange={() => setAlcanceDel(v)} />
                <span><b style={v === "todo" ? { color: "var(--danger, #e11d48)" } : undefined}>{t}</b><br /><small style={{ color: "var(--text-muted)" }}>{d}</small></span>
              </label>))}
            <div className="form__actions">
              <button type="button" className="btn-ghost" onClick={() => setToDelete(null)}>Cancelar</button>
              <button type="button" className="btn-primary" onClick={handleDelete} disabled={deleting}>{deleting ? "Guardando..." : "Confirmar"}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
