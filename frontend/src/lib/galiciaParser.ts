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
  /** Fechas del resumen (YYYY-MM-DD) si se pudieron leer. */
  cierre?: string;
  vencimiento?: string;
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
const DATE_ANY_RE = /(\d{2})-([A-Za-zÁÉÍÓÚáéíóú]{3}|\d{2})-(\d{2})/;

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
  const tarjeta: ParsedStatement["tarjeta"] =
    /MASTERCARD/i.test(text) ? "MASTERCARD" : /VISA/i.test(text) ? "VISA" : null;

  const transacciones: StmtTx[] = [];
  const cargos: StmtTx[] = [];
  const { cierre, vencimiento } = leerFechasResumen(lines);

  for (const line of lines) {
    if (SKIP_RE.test(line)) continue;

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

    const moneda: StmtTx["moneda"] = /USD|U\$S/i.test(line) ? "USD" : "ARS";
    const cuotaMatch = rest.match(CUOTA_RE);

    // Descripción: saco paréntesis USD, corto en el comprobante/monto, limpio
    // flags iniciales (K, *), token de cuota y "USD" colgado.
    let desc = rest.replace(/\(USA,USD,[^)]*\)/i, " ");
    const cut = desc.search(/\s+\d{5,}\b|\s+-?\d{1,3}(?:\.\d{3})*,\d{2}/);
    if (cut > 0) desc = desc.slice(0, cut);
    desc = desc
      .replace(/\b\d{2}\/\d{2}\b/, "")
      .replace(/\s+C\.?\s*$/i, "")
      .replace(/^[*K]\s+/i, "")
      .replace(/\bUSD\b\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();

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

  return { tarjeta, transacciones, cargos, cierre, vencimiento };
}

/** Busca "CIERRE … dd-mm-aa" y "VENCIMIENTO … dd-mm-aa" (prefiere las líneas "ACTUAL"). Mejor esfuerzo. */
export function leerFechasResumen(lines: string[]): { cierre?: string; vencimiento?: string } {
  const buscar = (kw: RegExp): string | undefined => {
    const cand: { actual: boolean; iso: string }[] = [];
    for (const line of lines) {
      const i = line.search(kw);
      if (i < 0) continue;
      const m = DATE_ANY_RE.exec(line.slice(i));
      const iso = m ? toISO(m[1], m[2], m[3]) : null;
      if (iso) cand.push({ actual: /ACTUAL|PROX|PRÓX/i.test(line) && !/ANTERIOR/i.test(line), iso });
    }
    return (cand.find((c) => c.actual) ?? cand[0])?.iso;
  };
  const cierre = buscar(/CIERRE/i);
  const vencimiento = buscar(/VENC/i);
  return { cierre, vencimiento };
}
