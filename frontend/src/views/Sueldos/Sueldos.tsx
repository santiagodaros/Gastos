import { useState, useEffect } from "react";
import { ingresosApi, cotizacionesApi, type Ingresos } from "../../api_client";
import { Card } from "../../components/Card";
import PeriodSelector from "../../components/PeriodSelector";
import { usePeriod } from "../../lib/period";
import "../../styles/abm.css";

function fmt(n: number) {
  return n.toLocaleString("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
}

export default function Sueldos() {
  const { anio, mes, prev, next, goToday, isCurrent } = usePeriod();

  const [data, setData]     = useState<Ingresos | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [saved, setSaved]     = useState(false);
  const [error, setError]     = useState<string | null>(null);

  const [sueldo, setSueldo] = useState(0);
  const [otros, setOtros]   = useState(0);
  const [dolar, setDolar]   = useState(0);

  function load() {
    setLoading(true);
    setError(null);
    setSaved(false);
    cotizacionesApi.get(anio, mes).then((v) => setDolar(v ?? 0)).catch(() => setDolar(0));
    ingresosApi.get(anio, mes)
      .then((d) => {
        setData(d);
        setSueldo(d.sueldo);
        setOtros(d.otros);
      })
      .catch((e: Error) => {
        // 404 = no hay registro — empezamos en 0
        if (e.message === "Not Found") {
          setData(null);
          setSueldo(0);
          setOtros(0);
        } else {
          setError(e.message);
        }
      })
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, [anio, mes]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      await ingresosApi.upsert(anio, mes, { sueldo, otros });
      if (dolar > 0) await cotizacionesApi.upsert(anio, mes, dolar);
      setSaved(true);
      load();
    } catch (e: unknown) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="abm">
      <div className="abm__toolbar">
        <div className="abm__toolbar-left">
          <PeriodSelector anio={anio} mes={mes} onPrev={prev} onNext={next} onToday={goToday} isCurrent={isCurrent} />
          {data && <span className="badge badge--positive">Registrado</span>}
          {!data && !loading && <span className="badge badge--neutral">Sin registro</span>}
        </div>
      </div>

      <p style={{ fontSize: "var(--text-sm)", color: "var(--text-muted)" }}>El aguinaldo y otros ingresos que todavía no cobraste no van en «Otros»: cargalos en Hoy → Desglose → <b>Ingresos extra</b>. Quedan «a cobrar» y no suman a «Te queda» hasta que los marques cobrados.</p>
      {error && <p style={{ color: "var(--negative)", fontSize: "var(--text-sm)" }}>{error}</p>}

      <div style={{
        display: "flex", gap: "var(--space-3)", alignItems: "flex-start",
        padding: "var(--space-3) var(--space-4)", marginBottom: "var(--space-4)",
        background: "var(--accent-muted)", border: "1px solid var(--border)",
        borderRadius: "var(--radius)", fontSize: "var(--text-sm)",
        color: "var(--text-secondary)", lineHeight: 1.55,
      }}>
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0, marginTop: 1 }}>
          <circle cx="12" cy="12" r="10" /><line x1="12" y1="16" x2="12" y2="12" /><line x1="12" y1="8" x2="12.01" y2="8" />
        </svg>
        <div>
          En cada mes cargá <b>el sueldo de ese mes</b> (el de julio va en julio, lo cobres
          el 30 de julio o el 1° de agosto). No importa el día que caiga la plata ni qué tarjeta
          paga: <b>cada mes lleva su propio sueldo</b>, contra los gastos de ese mismo mes.
        </div>
      </div>

      <Card>
        {loading ? (
          <div className="abm-loading"><div className="spinner" /></div>
        ) : (
          <form className="form sueldo-form" onSubmit={handleSubmit}>
            <div className="form__field">
              <label className="form__label">Sueldo</label>
              <input
                className="form__input"
                type="number"
                min={0}
                step="0.01"
                value={sueldo || ""}
                onChange={(e) => setSueldo(parseFloat(e.target.value) || 0)}
                placeholder="0"
                autoFocus
              />
            </div>
            <div className="form__field">
              <label className="form__label">Otros ingresos</label>
              <input
                className="form__input"
                type="number"
                min={0}
                step="0.01"
                value={otros || ""}
                onChange={(e) => setOtros(parseFloat(e.target.value) || 0)}
                placeholder="0"
              />
            </div>
            <div className="form__field">
              <label className="form__label">Dólar de este mes</label>
              <input
                className="form__input"
                type="number"
                min={0}
                step="0.01"
                value={dolar || ""}
                onChange={(e) => setDolar(parseFloat(e.target.value) || 0)}
                placeholder="se toma el dólar actual"
              />
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)", marginTop: 2 }}>
                Se usa para convertir tus gastos en USD de este mes. Se completa solo con el dólar actual; ajustalo si querés fijar el de meses pasados.
              </span>
            </div>

            {/* Total preview */}
            <div style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              padding: "var(--space-4)",
              background: "var(--bg-elevated)",
              borderRadius: "var(--radius)",
              border: "1px solid var(--border)",
            }}>
              <span style={{ fontSize: "var(--text-xs)", color: "var(--text-muted)", textTransform: "uppercase", letterSpacing: "0.06em" }}>
                Total ingresos
              </span>
              <span style={{ fontSize: "var(--text-xl)", fontWeight: "var(--font-bold)", color: "var(--positive)", fontVariantNumeric: "tabular-nums" }}>
                {fmt(sueldo + otros)}
              </span>
            </div>

            <div className="form__actions">
              {saved && (
                <span style={{ fontSize: "var(--text-sm)", color: "var(--positive)", marginRight: "auto" }}>
                  ✓ Guardado
                </span>
              )}
              <button type="submit" className="btn-primary" disabled={saving}>
                {saving ? "Guardando..." : data ? "Actualizar" : "Guardar"}
              </button>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
