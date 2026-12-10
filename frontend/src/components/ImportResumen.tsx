import { useEffect, useMemo, useState } from "react";
import {
  gastosApi, fijosApi, cuotasApi, tarjetasApi, categoriasApi, resumenesApi, comprobantesApi,
  type GastoMensual, type GastoMensualCreate, type GastoFijo, type Cuota, type CuotaCreate, type Categoria, type Tarjeta,
} from "../api_client";
import type { ParsedStatement, StmtTx } from "../lib/galiciaParser";
import { categoriaSugerida, conciliar, mesDelResumen } from "../lib/conciliar";
import { nombreMes, sumarMes, type Mes } from "../lib/ciclo";
import { useToast } from "./Toast";
import { ars } from "./gx/format";
import "./ImportResumen.css";

interface Props { anio: number; mes: number; onClose: () => void; onApplied: () => void }

const money = (n: number, moneda: string) =>
  moneda === "USD" ? `US$${n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ars(n);
const fdm = (iso?: string | null) => { if (!iso) return ""; const [, m, d] = iso.split("-"); return `${d}/${m}`; };
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const esCredito = (t?: Tarjeta | null) => !!t && !/d[eé]bito/i.test(t.tipo);

export default function ImportResumen({ anio, mes, onClose, onApplied }: Props) {
  const toast = useToast();
  const [step, setStep] = useState<"pick" | "parsing" | "review">("pick");
  const [parsed, setParsed] = useState<ParsedStatement | null>(null);
  const [savedNote, setSavedNote] = useState<"nuevo" | "existente" | null>(null);
  const [savedId, setSavedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);

  const [target, setTarget] = useState<Mes>({ anio, mes });
  const [fuente, setFuente] = useState<"vencimiento" | "tarjeta" | "pantalla">("pantalla");
  const [gastos, setGastos] = useState<GastoMensual[]>([]);
  const [fijos, setFijos] = useState<GastoFijo[]>([]);
  const [cuotas, setCuotas] = useState<Cuota[]>([]);
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [tarjetaId, setTarjetaId] = useState<number | null>(null);

  // selecciones
  const [addG, setAddG] = useState<Record<number, boolean>>({});
  const [catG, setCatG] = useState<Record<number, string>>({});
  const [addC, setAddC] = useState<Record<number, boolean>>({});
  const [mismo, setMismo] = useState<Record<number, boolean>>({});
  const [corregir, setCorregir] = useState(true);
  const [addCargos, setAddCargos] = useState(true);

  // Datos fijos de la cuenta (una vez) …
  useEffect(() => {
    Promise.all([cuotasApi.list(), tarjetasApi.list(), categoriasApi.list()])
      .then(([c, t, cats]) => { setCuotas(c); setTarjetas(t); setCategorias(cats); })
      .catch((e) => setError((e as Error).message));
  }, []);
  // … y los del mes de cobro que se está conciliando (cambia si lo corregís).
  useEffect(() => {
    Promise.all([gastosApi.list(target.anio, target.mes), fijosApi.list(target.anio, target.mes)])
      .then(([g, f]) => { setGastos(g); setFijos(f); })
      .catch((e) => setError((e as Error).message));
  }, [target.anio, target.mes]);

  const catNames = useMemo(() => categorias.map((c) => c.nombre), [categorias]);
  const tarjeta = tarjetas.find((t) => t.id === tarjetaId) ?? null;

  async function handleFile(file: File) {
    setStep("parsing"); setError(null);
    try {
      const { extractPdfLines } = await import("../lib/pdfText");
      const { parseGaliciaStatement } = await import("../lib/galiciaParser");
      const res = parseGaliciaStatement(await extractPdfLines(file));
      if (res.transacciones.length === 0 && res.cargos.length === 0) {
        setError("No se detectaron consumos en el PDF. ¿Es un resumen de Galicia?"); setStep("pick"); return;
      }
      const guess = tarjetas.find((t) => res.tarjeta && (t.nombre.toUpperCase().includes(res.tarjeta) || t.tipo.toUpperCase().includes(res.tarjeta.slice(0, 4))))
        ?? (tarjetas.filter(esCredito).length === 1 ? tarjetas.filter(esCredito)[0] : undefined);
      const m = mesDelResumen(res, guess, { anio, mes });
      setParsed(res); setTarjetaId(guess?.id ?? null); setTarget(m.mes); setFuente(m.fuente);
      setStep("review");
      void guardarResumen(res, file, guess?.id ?? null, m.mes);
    } catch (e) { setError("No pude leer el PDF: " + (e as Error).message); setStep("pick"); }
  }

  // Sube el PDF + guarda el resumen en Documentos (dedup por período + total + cantidad).
  async function guardarResumen(res: ParsedStatement, file: File, tid: number | null, m: Mes) {
    try {
      const all = [...res.transacciones, ...res.cargos];
      const totalArs = all.filter((t) => t.moneda !== "USD").reduce((s, t) => s + t.monto, 0);
      const totalUsd = all.filter((t) => t.moneda === "USD").reduce((s, t) => s + t.monto, 0);
      const dup = (await resumenesApi.list()).find((r) => r.periodo_mes === m.mes && r.periodo_anio === m.anio && r.cant_items === all.length && Math.round(r.total_ars) === Math.round(totalArs));
      if (dup) { setSavedId(dup.id); setSavedNote("existente"); return; }
      const pdfPath = await comprobantesApi.upload(file);
      const id = await resumenesApi.create({ tarjeta: res.tarjeta ?? null, tarjeta_id: tid, periodo_mes: m.mes, periodo_anio: m.anio, total_ars: totalArs, total_usd: totalUsd, cant_items: all.length, pdf_path: pdfPath });
      setSavedId(id); setSavedNote("nuevo");
    } catch { /* no bloquea la conciliación */ }
  }

  const con = useMemo(() => parsed ? conciliar({ parsed, gastos, cuotas, fijos, tarjetaId, anio: target.anio, mes: target.mes }) : null, [parsed, gastos, cuotas, fijos, tarjetaId, target]);

  // Selecciones por defecto cuando cambia la conciliación.
  useEffect(() => {
    if (!con) return;
    const a: Record<number, boolean> = {}, c: Record<number, string> = {}, ac: Record<number, boolean> = {}, md: Record<number, boolean> = {};
    con.compras.forEach((f, i) => { c[i] = categoriaSugerida(f.tx.descripcion, catNames); if (f.estado === "falta") a[i] = true; if (f.estado === "dudoso") md[i] = true; });
    con.cuotas.forEach((f, i) => { if (f.estado === "falta") ac[i] = true; });
    setAddG(a); setCatG(c); setAddC(ac); setMismo(md);
  }, [con, catNames]);

  if (step !== "review" || !con || !parsed) {
    return (
      <Shell onClose={onClose} titulo="Conciliar resumen de tarjeta">
        {error && <div className="gx-note amber">{error}</div>}
        {step === "pick" && (
          <>
            <ol className="ir-steps">
              <li><b>1</b> Subí el PDF del resumen (Galicia · Visa o Mastercard)</li>
              <li><b>2</b> Lo cruzo con tus gastos, fijos y cuotas</li>
              <li><b>3</b> Vos confirmás qué falta y qué sobra, y te digo si <i>cuadra el total</i></li>
            </ol>
            <label className="ir-drop">
              <input type="file" accept="application/pdf,.pdf" style={{ display: "none" }} onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); }} />
              <span className="ir-drop-ico">⬆</span><b>Elegir PDF del resumen</b>
              <span className="gx-mute">El texto se lee en tu dispositivo. El PDF queda guardado en Documentos (tu cuenta).</span>
            </label>
          </>)}
        {step === "parsing" && <div className="ir-loading"><div className="spinner" /><span>Leyendo el resumen…</span></div>}
      </Shell>
    );
  }

  // ── derivados ──
  const compras = con.compras.map((f, i) => ({ f, i }));
  const esFalta = ({ f, i }: { f: typeof compras[number]["f"]; i: number }) => f.estado === "falta" || (f.estado === "dudoso" && mismo[i] === false);
  const faltantes = compras.filter(esFalta);
  const dudosas = compras.filter(({ f, i }) => f.estado === "dudoso" && mismo[i] !== false);
  const okays = compras.filter(({ f }) => f.estado === "ok");
  const cuotasFalt = con.cuotas.map((f, i) => ({ f, i })).filter(({ f }) => f.estado === "falta");
  const cuotasOk = con.cuotas.filter((f) => f.estado !== "falta");
  const rechazados = compras.filter(({ f, i }) => f.estado === "dudoso" && mismo[i] === false).map(({ f }) => f.gasto!);
  const sobrantes = [...con.gastosSinResumen, ...rechazados];
  const cargosNeto = con.cargos.filter((c) => c.moneda !== "USD").reduce((s, c) => s + c.monto, 0);

  const aAgregar = faltantes.filter(({ i }) => addG[i]).reduce((s, { f }) => s + (f.tx.moneda === "USD" ? 0 : f.tx.monto), 0)
    + cuotasFalt.filter(({ i }) => addC[i]).reduce((s, { f }) => s + (f.tx.moneda === "USD" ? 0 : f.tx.monto), 0)
    + (addCargos ? cargosNeto : 0);
  const appHoy = con.totalApp - rechazados.filter((g) => g.moneda !== "USD").reduce((s, g) => s + g.monto, 0);
  const diferencia = Math.round((con.totalResumen.ars - (appHoy + aAgregar)) * 100) / 100;
  const cuadra = Math.abs(diferencia) < 1;
  const sobrantesTotal = sobrantes.filter((g) => g.moneda !== "USD").reduce((s, g) => s + g.monto, 0)
    + con.cuotasSinResumen.filter((c) => c.moneda !== "USD").reduce((s, c) => s + c.monto_cuota, 0);
  const explicada = !cuadra && diferencia < 0 && Math.abs(diferencia + sobrantesTotal) < 1;
  const cantAplicar = faltantes.filter(({ i }) => addG[i]).length + cuotasFalt.filter(({ i }) => addC[i]).length + (addCargos && cargosNeto > 0 ? 1 : 0);
  const arreglos = okays.concat(dudosas).filter(({ f }) => f.gasto && (f.fechaDistinta || f.sinTarjeta)).length;

  async function apply() {
    if (!con || !parsed) return;
    setApplying(true); setError(null);
    try {
      const credito = esCredito(tarjeta);
      const nuevos: GastoMensualCreate[] = faltantes.filter(({ i }) => addG[i]).map(({ f, i }) => ({
        mes: target.mes, anio: target.anio, nombre: f.tx.descripcion, monto: f.tx.monto, categoria: catG[i] || "Otros",
        moneda: f.tx.moneda, nota: null, fecha: f.tx.fecha, tarjeta_id: tarjetaId, verificado: true,
        medio: credito ? "credito" : null, comprobante_url: null,
      } as GastoMensualCreate));
      if (addCargos && cargosNeto > 0) {
        nuevos.push({
          mes: target.mes, anio: target.anio, nombre: `Impuestos y cargos${tarjeta ? " " + tarjeta.nombre : ""}`, monto: Math.round(cargosNeto * 100) / 100,
          categoria: categoriaSugerida("servicios impuestos", catNames, "Otros"), moneda: "ARS", nota: "Del resumen de tarjeta", fecha: parsed.cierre ?? parsed.transacciones[parsed.transacciones.length - 1]?.fecha ?? null,
          tarjeta_id: tarjetaId, verificado: true, medio: credito ? "credito" : null, comprobante_url: null,
        } as unknown as GastoMensualCreate);
      }
      await gastosApi.createMany(nuevos);

      // Los que ya estaban: corregir fecha / asignar tarjeta y marcar como verificados.
      const conciliados = okays.concat(dudosas).filter(({ f }) => f.gasto);
      for (const { f } of conciliados) {
        const patch: Partial<GastoMensualCreate> = {};
        if (corregir && f.fechaDistinta) patch.fecha = f.tx.fecha;
        if (corregir && f.sinTarjeta && tarjetaId !== null) { patch.tarjeta_id = tarjetaId; if (credito) patch.medio = "credito"; }
        if (Object.keys(patch).length) await gastosApi.update(f.gasto!.id, patch);
      }
      await gastosApi.marcarVerificados(conciliados.map(({ f }) => f.gasto!.id));

      // Cuotas que faltan: "NN/MM" = cuota NN de MM en este mes → la 1ª cayó NN-1 meses antes.
      for (const { f, i } of cuotasFalt) {
        if (!addC[i]) continue;
        const [nn, mm] = (f.tx.cuota ?? "1/1").split("/").map((s) => parseInt(s) || 1);
        const inicio = sumarMes(target, -(nn - 1));
        const body: CuotaCreate = {
          nombre: f.tx.descripcion, monto_cuota: f.tx.monto, cuota_actual: 1, total_cuotas: mm, mes_inicio: inicio.mes, anio_inicio: inicio.anio,
          activa: 1, moneda: f.tx.moneda, tarjeta_id: tarjetaId, categoria: catNames.includes("Sin categoría") ? "Sin categoría" : categoriaSugerida(f.tx.descripcion, catNames), nota: null,
        };
        await cuotasApi.create(body);
      }
      if (savedId !== null) { try { await resumenesApi.setTarjeta(savedId, tarjetaId, tarjeta?.nombre ?? parsed.tarjeta ?? null); } catch { /* no bloquea */ } }
      toast.success(cuadra ? "Resumen conciliado: cuadra ✓" : "Resumen aplicado");
      onApplied(); onClose();
    } catch (e) { setError((e as Error).message); setApplying(false); }
  }

  const fila = (tx: StmtTx, extra?: React.ReactNode, lead?: React.ReactNode) => (
    <div className="ir-row" key={tx.fecha + tx.descripcion + tx.monto}>
      {lead}
      <span className="ir-date">{fdm(tx.fecha)}</span>
      <span className="ir-desc">{tx.descripcion}{tx.cuota ? <span className="gx-tag" style={{ marginLeft: 6 }}>cuota {tx.cuota}</span> : null}{tx.monto < 0 ? <span className="gx-tag green" style={{ marginLeft: 6 }}>crédito</span> : null}</span>
      <b className="gx-num" style={tx.monto < 0 ? { color: "var(--g-green)" } : undefined}>{money(tx.monto, tx.moneda)}</b>
      {extra}
    </div>);

  return (
    <Shell onClose={onClose} titulo="Conciliar resumen de tarjeta">
      {error && <div className="gx-note amber">{error}</div>}

      <div className={`ir-banner ${cuadra ? "ok" : "warn"}`}>
        <div className="ir-banner-t">{cuadra ? "✅ Cuadra" : `⚠️ Diferencia de ${ars(Math.abs(diferencia))}`}</div>
        <div className="ir-banner-s">{cuadra
          ? "Lo que ya tenías cargado + lo que vas a agregar coincide con el total del resumen."
          : explicada ? "Se explica por lo que está en la app y no en el resumen (abajo, " + ars(sobrantesTotal) + "). Si es de otra tarjeta o de un resumen futuro, está bien."
          : diferencia > 0 ? "El resumen suma más que lo cargado: revisá lo que falta, los impuestos o una cuota." : "La app suma más que el resumen: puede haber gastos de más (ver abajo) o de otro resumen."}</div>
        <div className="ir-nums">
          <span>Resumen<b>{ars(con.totalResumen.ars)}</b></span>
          <span>Ya en la app<b>{ars(appHoy)}</b></span>
          <span>A agregar<b>{ars(aAgregar)}</b></span>
          <span>Diferencia<b style={{ color: cuadra ? "var(--g-green)" : "var(--g-rose)" }}>{ars(diferencia)}</b></span>
        </div>
        {con.totalResumen.usd !== 0 && <div className="gx-mute" style={{ marginTop: 6 }}>Además hay consumos en dólares: {money(con.totalResumen.usd, "USD")}; en la app tenés {money(con.totalAppUsd, "USD")} (no entran en la comparación en pesos).</div>}
        {con.lectura && (con.lectura.ok
          ? <div className="gx-mute" style={{ marginTop: 6 }}>✓ Lectura completa: leí {ars(con.lectura.leidoArs)}, igual al «Total consumos» impreso.</div>
          : <div className="gx-note amber" style={{ marginTop: 6 }}>No pude leer todo el PDF: leí {ars(con.lectura.leidoArs)} y el resumen imprime {ars(con.lectura.impresoArs)}. Puede faltar alguna línea; revisá a mano.</div>)}
        {con.percepcionUsd > 0 && <div className="gx-mute" style={{ marginTop: 6 }}>Percepción 30% por consumos en USD: {ars(con.percepcionUsd)}. <b>No se paga</b> si los dólares los pagás con dólares propios, por eso no está en el total en pesos.</div>}
        {con.ajusteSaldo !== null && Math.abs(con.ajusteSaldo) >= 0.5 && <div className="gx-mute" style={{ marginTop: 6 }}>El «Total a pagar» del banco difiere en {ars(con.ajusteSaldo)} de consumos + cargos: es saldo/pagos del resumen anterior, no entra en la comparación.</div>}
        {con.futuras.some((f) => f.banco > f.app + 1) && (
          <details className="gx-help" style={{ marginTop: 8 }}>
            <summary>Cuotas a vencer: el banco tiene más que tu app</summary>
            <div className="gx-mute">{con.futuras.filter((f) => f.banco > f.app + 1).map((f) => (
              <div key={`${f.anio}-${f.mes}`}>{cap(nombreMes(f.mes))} {f.anio}: banco {ars(f.banco)} · app {ars(f.app)}</div>))}
              <div style={{ marginTop: 4 }}>Puede ser una compra en cuotas que todavía no cargaste (o con otra tarjeta).</div></div>
          </details>)}
      </div>

      <div className="ir-meta">
        <label>Tarjeta
          <select className="gx-field" value={tarjetaId ?? ""} onChange={(e) => setTarjetaId(e.target.value ? parseInt(e.target.value) : null)}>
            <option value="">Sin tarjeta (débito / efectivo)</option>
            {tarjetas.map((t) => <option key={t.id} value={t.id}>{t.nombre} ···{t.ultimos_4}</option>)}
          </select></label>
        <div>Se paga con el cobro de
          <div className="ir-mes"><button onClick={() => setTarget(sumarMes(target, -1))} aria-label="Mes anterior">‹</button>
            <b>{cap(nombreMes(target.mes))} {target.anio}</b><button onClick={() => setTarget(sumarMes(target, 1))} aria-label="Mes siguiente">›</button></div></div>
      </div>
      <div className="gx-mute ir-fuente">
        {fuente === "vencimiento" && <>Detecté el vencimiento del resumen ({fdm(parsed.vencimiento)}{parsed.cierre ? `, cierre ${fdm(parsed.cierre)}` : ""}). </>}
        {fuente === "tarjeta" && <>No encontré el vencimiento en el PDF: lo calculé con el cierre/vencimiento de la tarjeta. Revisá el mes. </>}
        {fuente === "pantalla" && <>No pude deducir el mes: usé el de la pantalla. Corregilo con ‹ ›. </>}
        {savedNote && <span className="gx-tag green">{savedNote === "nuevo" ? "Guardado en Documentos" : "Ya estaba en Documentos"}</span>}
      </div>

      {faltantes.length > 0 && (
        <Seccion titulo={`➕ Faltan en la app (${faltantes.length})`} hint="Marcá los que querés agregar y elegí la categoría.">
          {faltantes.map(({ f, i }) => fila(f.tx,
            <select className="ir-cat" value={catG[i] ?? "Otros"} onChange={(e) => setCatG({ ...catG, [i]: e.target.value })}>
              {catNames.map((n) => <option key={n}>{n}</option>)}</select>,
            <input type="checkbox" checked={!!addG[i]} onChange={(e) => setAddG({ ...addG, [i]: e.target.checked })} />))}
        </Seccion>)}

      {dudosas.length > 0 && (
        <Seccion titulo={`🤔 Coinciden solo por monto (${dudosas.length})`} hint="Mismo importe pero no el mismo nombre ni fecha. Confirmá que es el mismo gasto; si no, se agrega como nuevo.">
          {dudosas.map(({ f, i }) => fila(f.tx,
            <span className="ir-vs">¿es «{f.gasto!.nombre}» ({fdm(f.gasto!.fecha)})?
              <button className="gx-chip" onClick={() => setMismo({ ...mismo, [i]: false })}>No, es otro</button></span>,
            <span className="ir-check">≈</span>))}
        </Seccion>)}

      {(cuotasFalt.length > 0 || cuotasOk.length > 0) && (
        <Seccion titulo={`🧾 Cuotas del resumen (${con.cuotas.length})`} hint={cuotasFalt.length ? "Las que no tenés cargadas se pueden crear; quedan con el número de cuota correcto." : undefined}>
          {cuotasOk.map((f) => fila(f.tx, <span className="gx-mute">→ {f.cuota!.nombre}{f.numeroOk === false ? ` · en la app toca la ${f.esperada}/${f.cuota!.total_cuotas}` : ""}</span>, <span className={f.numeroOk === false ? "ir-check warn" : "ir-check"}>{f.numeroOk === false ? "!" : "✓"}</span>))}
          {cuotasFalt.map(({ f, i }) => fila(f.tx, <span className="gx-tag amber">falta en Cuotas</span>, <input type="checkbox" checked={!!addC[i]} onChange={(e) => setAddC({ ...addC, [i]: e.target.checked })} />))}
        </Seccion>)}

      {con.cargos.length > 0 && (
        <Seccion titulo={`🏛 Impuestos y cargos (${con.cargos.length}) · ${ars(cargosNeto)}`} hint="No son compras pero se pagan con el resumen. Se agregan juntos como un solo gasto.">
          <label className="ir-row"><input type="checkbox" checked={addCargos} onChange={(e) => setAddCargos(e.target.checked)} />
            <span className="ir-desc">Agregar «Impuestos y cargos» por {ars(cargosNeto)}</span></label>
          {con.cargos.map((c) => fila(c))}
        </Seccion>)}

      {(sobrantes.length > 0 || con.cuotasSinResumen.length > 0) && (
        <Seccion titulo={`⚠️ En la app pero no en el resumen (${sobrantes.length + con.cuotasSinResumen.length})`} hint="Pueden ser de otra tarjeta, de un resumen que todavía no cerró o un error de carga. No los toco.">
          {sobrantes.map((g) => <div className="ir-row muted" key={"g" + g.id}><span className="ir-date">{fdm(g.fecha)}</span><span className="ir-desc">{g.nombre}</span><b className="gx-num">{money(g.monto, g.moneda)}</b></div>)}
          {con.cuotasSinResumen.map((c) => <div className="ir-row muted" key={"c" + c.id}><span className="ir-date">cuota</span><span className="ir-desc">{c.nombre} (toca la {c.cuota_actual + (target.anio - c.anio_inicio) * 12 + (target.mes - c.mes_inicio)}/{c.total_cuotas})</span><b className="gx-num">{money(c.monto_cuota, c.moneda)}</b></div>)}
        </Seccion>)}

      {okays.length > 0 && (
        <Seccion titulo={`✅ Ya cargados (${okays.length})`} cerrada>
          {okays.map(({ f }) => fila(f.tx, <span className="gx-mute">→ {f.gasto?.nombre ?? f.fijo?.nombre}{f.fijo ? " (fijo)" : ""}{f.fechaDistinta ? ` · fecha ${fdm(f.gasto!.fecha)}→${fdm(f.tx.fecha)}` : ""}{f.sinTarjeta ? " · sin tarjeta" : ""}</span>, <span className="ir-check">✓</span>))}
        </Seccion>)}

      {arreglos > 0 && <label className="ir-fix"><input type="checkbox" checked={corregir} onChange={(e) => setCorregir(e.target.checked)} /> Corregir {arreglos} {arreglos === 1 ? "gasto ya cargado" : "gastos ya cargados"} (fecha del resumen y tarjeta asignada)</label>}

      <button className="gx-btn" disabled={applying} onClick={apply}>
        {applying ? "Aplicando…" : cantAplicar > 0 ? `Confirmar y agregar ${cantAplicar}` : "Confirmar: todo está cargado"}
      </button>
      <button className="gx-btn ghost" onClick={onClose}>Cancelar</button>
    </Shell>
  );
}

function Shell({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="gx-sheet-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="gx-sheet gx-sheet--wide" role="dialog" aria-label={titulo}>
        <div className="gx-row"><h3 className="gx-grow">{titulo}</h3><button className="gx-chip" onClick={onClose}>Cerrar</button></div>
        {children}
      </div>
    </div>);
}

function Seccion({ titulo, hint, cerrada, children }: { titulo: string; hint?: string; cerrada?: boolean; children: React.ReactNode }) {
  return (
    <details className="ir-sec" open={!cerrada}>
      <summary>{titulo}</summary>
      {hint && <div className="gx-mute ir-hint">{hint}</div>}
      <div className="ir-list">{children}</div>
    </details>);
}
