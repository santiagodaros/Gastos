export const ars = (n: number) =>
  (n < 0 ? "-" : "") + "$" + Math.round(Math.abs(n)).toLocaleString("es-AR");
export const arsK = (n: number) => (Math.abs(n) >= 1_000_000 ? (n / 1_000_000).toFixed(2).replace(".", ",") + " M" : ars(n));
export const fechaCorta = (iso?: string | null) => {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${Number(d)}/${Number(m)}`;
};
/** Pesos con centavos (para totales de resúmenes). */
export const arsC = (n: number) =>
  (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const usdC = (n: number) => "US$" + n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "175.980,77" · "175980,77" · "175980.77" → 175980.77 */
export const numAR = (t: string): number => {
  const s = t.trim().replace(/\s/g, "");
  if (!s) return 0;
  const n = /,\d{1,2}$/.test(s) ? s.replace(/\./g, "").replace(",", ".") : /\.\d{1,2}$/.test(s) && !/,/.test(s) ? s : s.replace(/[.,]/g, "");
  return Number(n) || 0;
};
