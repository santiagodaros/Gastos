// COPIA de frontend/src/lib/galiciaParser.ts — no editar acá: corré `npm run sync:shared` desde frontend/.
/**
 * Parser de resúmenes de tarjeta Galicia (VISA / MASTERCARD).
 * Recibe las líneas de texto del PDF (ver pdfText.ts) y devuelve las
 * transacciones del "DETALLE DEL CONSUMO".
 *
 * Soporta los dos formatos de Galicia:
 *  - MASTERCARD: fecha con nombre de mes (31-May-26).
 *  - VISA:       fecha numérica (28-05-26).
 * Las cuotas se detectan por el token NN/MM en la línea (sirve para ambas).
 */

export interface StmtTx {
  fecha: string;               // YYYY-MM-DD
  descripcion: string;
  monto: number;               // con signo: negativo = crédito / reintegro / reversa
  moneda: "ARS" | "USD";
  tipo: "compra" | "cuota";
  cuota?: string;              // "03/03" si es cuota
}

export interface ParsedStatement {
  tarjeta: "VISA" | "MASTERCARD" | null;
  transacciones: StmtTx[];
  /** Impuestos, percepciones, intereses y comisiones (con signo; las devoluciones son negativas). */
  cargos: StmtTx[];
  /** Percepción 30% (RG 5617 / RG 4815) sobre consumos en USD: el resumen la muestra pero NO se paga si los dólares se pagan con dólares propios. Ya excluida de `cargos`. */
  percepcionUsd: number;
  /** Fechas del resumen (YYYY-MM-DD) si se pudieron leer. */
  cierre?: string;
  vencimiento?: string;
  proximoCierre?: string;
  proximoVencimiento?: string;
  /** Totales que imprime el banco, para controlar que leímos todo. */
  consumosImpresos?: { ars: number; usd: number };
  totalAPagar?: { ars: number; usd: number };
  /** «Cuotas a vencer» que informa el banco (mes del resumen donde cae cada una, en orden). */
  cuotasAVencer?: { anio: number; mes: number; monto: number }[];
}

const MESES: Record<string, string> = {
  ene: "01", feb: "02", mar: "03", abr: "04", may: "05", jun: "06",
  jul: "07", ago: "08", sep: "09", set: "09", oct: "10", nov: "11", dic: "12",
};

const AMOUNT_RE = /(-?)(\d{1,3}(?:\.\d{3})*,\d{2})/g;
// Fecha al inicio: dd-Mmm-yy (Mastercard) o dd-mm-yy (Visa).
const DATE_START_RE = /^(\d{2})-([A-Za-zÁÉÍÓÚáéíóú]{3}|\d{2})-(\d{2})\s+(.*)$/;
const CUOTA_RE = /\b(\d{2}\/\d{2})\b/;

// Líneas que NO son ni consumos ni cargos (saldos, pagos, totales, límites…).
const SKIP_RE = /SALDO|SU PAGO|PAGO MINIMO|SUBTOTAL|TOTAL|CONSOLIDADO|L[IÍ]MITE|TASA|PENDIENTE|ANTERIOR/i;
// Impuestos y cargos de la tarjeta: no son compras, pero se pagan con el resumen.
const CARGO_RE = /PERCEP|DEV PER|\bIVA\b|INTERES|IIBB|\bRG\b|CREDITO PROV|SELLOS|COMISI|MANTENIMIENTO|IMPUESTO|CARGO/i;

function parseMonto(s: string): number {
  return parseFloat(s.replace(/\./g, "").replace(",", ".")) || 0;
}

function toISO(dd: string, mon: string, yy: string): string | null {
  const mm = /^\d{2}$/.test(mon) ? mon : MESES[mon.toLowerCase().slice(0, 3)];
  if (!mm || mm < "01" || mm > "12") return null;
  return `20${yy}-${mm}-${dd}`;
}

export function parseGaliciaStatement(lines: string[]): ParsedStatement {
  const text = lines.join("\n");
  const cab = /^Tarjeta Cr[eé]dito\s+(VISA|MASTERCARD)/im.exec(text)?.[1]?.toUpperCase() as "VISA" | "MASTERCARD" | undefined;
  const tarjeta: ParsedStatement["tarjeta"] = cab ?? (/MASTERCARD/i.test(text) ? "MASTERCARD" : /VISA/i.test(text) ? "VISA" : null);

  const transacciones: StmtTx[] = [];
  const cargos: StmtTx[] = [];
  const meta = leerMetaResumen(lines);

  // «Zona de saldo anterior»: desde SALDO ANTERIOR hasta el detalle. Pagos y devoluciones de
  // impuestos de resúmenes viejos viven ahí y NO son consumos ni cargos de este período.
  let zonaSaldo = false;
  for (const line of lines) {
    if (/^SALDO ANTERIOR/i.test(line)) { zonaSaldo = true; continue; }
    if (zonaSaldo) {
      if (/SALDO PENDIENTE|TOTAL CONSUMOS|DETALLE DEL CONSUMO|SUBTOTAL/i.test(line)) zonaSaldo = false; else continue;
    }
    if (SKIP_RE.test(line)) continue;

    // Percepciones/impuestos sin fecha (Mastercard): «PERCEPCION IVA DTO 354/18 6.470,70».
    if (!DATE_START_RE.test(line) && /^(PERCEP|PERC\b|IMPUESTO|IVA\b|INTERES|COMISI|SELLOS|IIBB|CARGO)/i.test(line)) {
      const am = [...line.matchAll(AMOUNT_RE)];
      if (am.length) {
        const last = am[am.length - 1];
        cargos.push({ fecha: meta.cierre ?? "", descripcion: line.replace(AMOUNT_RE, "").replace(/\s+/g, " ").trim(), monto: parseMonto(last[2]) * (last[1] === "-" ? -1 : 1), moneda: "ARS", tipo: "compra" });
      }
      continue;
    }

    const m = DATE_START_RE.exec(line);
    if (!m) continue;

    const [, dd, mon, yy, rest] = m;
    const fecha = toISO(dd, mon, yy);
    if (!fecha) continue;

    // El monto es el último importe con formato AR de la línea. Sin importe
    // no es un consumo (ej: la fila de fechas de vencimiento). El signo se
    // conserva: negativo = crédito / reintegro / reversa (resta de lo que debés).
    // Los pagos de la tarjeta (SU PAGO) ya los saltea SKIP_RE más arriba.
    const matches = [...rest.matchAll(AMOUNT_RE)];
    if (matches.length === 0) continue;
    const last = matches[matches.length - 1];
    const monto = parseMonto(last[2]) * (last[1] === "-" ? -1 : 1);
    if (monto === 0) continue;

    // Compras en el exterior traen «(USA,USD, 2,99)» o «(USA,ARS, 25599,00)»: el importe de la columna es en dólares.
    const moneda: StmtTx["moneda"] = /USD|U\$S|\([A-Z]{2,3},(?:USD|ARS),/i.test(line) ? "USD" : "ARS";
    const cuotaMatch = rest.match(CUOTA_RE);

    // Descripción: saco paréntesis USD, corto en el comprobante/monto, limpio
    // flags iniciales (K, *), token de cuota y "USD" colgado.
    let desc = rest.replace(/\([A-Z]{2,3},(?:USD|ARS),[^)]*\)/i, " ");
    const cut = desc.search(/\s+\d{5,}\b|\s+-?\d{1,3}(?:\.\d{3})*,\d{2}/);
    if (cut > 0) desc = desc.slice(0, cut);
    desc = desc
      .replace(/\b\d{2}\/\d{2}\b/, "")
      .replace(/\s+C\.?\s*$/i, "")
      .replace(/[\s(]+$/, "")
      .replace(/^[*K]\s+/i, "")
      .replace(/\bUSD\b\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
    // código de referencia pegado al comercio (letras+números mezclados, ej. "in1UYbtQBUSD")
    const toks = desc.split(" ");
    while (toks.length > 1 && /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9]{7,}$/.test(toks[toks.length - 1])) toks.pop();
    desc = toks.join(" ").replace(/\bUSD\b\s*$/i, "").trim() || desc;

    const tx: StmtTx = {
      fecha,
      descripcion: desc || "(sin descripción)",
      monto,
      moneda,
      tipo: cuotaMatch ? "cuota" : "compra",
      cuota: cuotaMatch?.[1],
    };
    if (!cuotaMatch && CARGO_RE.test(line)) cargos.push(tx); else transacciones.push(tx);
  }

  // La percepción del 30% por consumos en moneda extranjera no se paga con pesos: la separamos de los cargos.
  const esPercepcionUsd = (c: StmtTx) => c.monto > 0 && /\bRG\s*(5617|4815)\b/i.test(c.descripcion) && /30\s*%/.test(c.descripcion);
  const percepcionUsd = Math.round(cargos.filter(esPercepcionUsd).reduce((a, c) => a + c.monto, 0) * 100) / 100;
  const cargosPagables = cargos.filter((c) => !esPercepcionUsd(c));
  return { tarjeta, transacciones, cargos: cargosPagables, percepcionUsd, ...meta };
}

const MES_LARGO: Record<string, number> = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const ARS_RE = /(-?)(\d{1,3}(?:\.\d{3})*,\d{2})/g;

/** Metadatos del resumen: fechas, totales impresos y cuotas a vencer. Mejor esfuerzo. */
export function leerMetaResumen(lines: string[]): Pick<ParsedStatement, "cierre" | "vencimiento" | "proximoCierre" | "proximoVencimiento" | "consumosImpresos" | "totalAPagar" | "cuotasAVencer"> {
  const out: ReturnType<typeof leerMetaResumen> = {};
  const fecha = (d: string, m: string, y: string) => toISO(d, m, y);

  // Fila de fechas sin etiquetas: cierre ant., vto ant., CIERRE, [VTO], próx. cierre, próx. vto.
  const DATE_ALL = /(\d{2})-([A-Za-z]{3})-(\d{2})/g;
  const fila = lines.find((l) => (l.match(DATE_ALL) ?? []).length >= 5 && !/\d,\d{2}/.test(l));
  if (fila) {
    const f = [...fila.matchAll(DATE_ALL)].map((x) => fecha(x[1], x[2], x[3])).filter(Boolean) as string[];
    out.cierre = f[2];
    if (f.length >= 6) { out.vencimiento = f[3]; out.proximoCierre = f[4]; out.proximoVencimiento = f[5]; }
    else { out.proximoCierre = f[3]; out.proximoVencimiento = f[4]; }
  }
  // Vencimiento explícito: «Fecha Vencimiento : 04/12/26», o una línea con una sola fecha (Mastercard).
  for (const l of lines) {
    const m = /Fecha Vencimiento\s*:?\s*(\d{2})\/(\d{2})\/(\d{2})/i.exec(l);
    if (m) { out.vencimiento = fecha(m[1], m[2], m[3]) ?? out.vencimiento; break; }
  }
  if (!out.vencimiento) {
    const solo = lines.find((l) => /^\d{2}-[A-Za-z]{3}-\d{2}$/.test(l.trim()));
    if (solo) { const m = /(\d{2})-([A-Za-z]{3})-(\d{2})/.exec(solo)!; out.vencimiento = fecha(m[1], m[2], m[3]) ?? undefined; }
  }

  const amounts = (l: string) => [...l.matchAll(ARS_RE)].map((m) => parseMonto(m[2]) * (m[1] === "-" ? -1 : 1));
  const ci = lines.findIndex((l) => /TOTAL CONSUMOS/i.test(l));
  if (ci >= 0) { const a = amounts(lines[ci]).slice(-2); out.consumosImpresos = { ars: a.length === 2 ? a[0] : (a[0] ?? 0), usd: a.length === 2 ? a[1] : 0 }; }
  const ti = lines.findIndex((l) => /^TOTAL A PAGAR/i.test(l));
  if (ti >= 0) {
    let a = amounts(lines[ti]);
    if (!a.length && ti > 0) a = amounts(lines[ti - 1]);   // Visa imprime los importes en la línea anterior
    if (a.length) out.totalAPagar = { ars: a[0], usd: a[1] ?? 0 };
  }

  const vi = lines.findIndex((l) => /^Cuotas a vencer/i.test(l));
  if (vi >= 0) {
    const meses = [...(lines[vi + 1] ?? "").matchAll(/([A-Za-záéíóú]+)[\/-](\d{2})/g)];
    const montos = [...(lines[vi + 2] ?? "").matchAll(/\$\s*(\d{1,3}(?:\.\d{3})*,\d{2})/g)].map((m) => parseMonto(m[1]));
    if (meses.length && meses.length === montos.length) {
      out.cuotasAVencer = meses.map((m, i) => ({ anio: 2000 + parseInt(m[2]), mes: MES_LARGO[m[1].toLowerCase()] ?? 0, monto: montos[i] })).filter((c) => c.mes > 0);
    }
  }
  return out;
}
