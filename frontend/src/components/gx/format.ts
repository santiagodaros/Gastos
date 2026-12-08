export const ars = (n: number) =>
  (n < 0 ? "-" : "") + "$" + Math.round(Math.abs(n)).toLocaleString("es-AR");
export const arsK = (n: number) => (Math.abs(n) >= 1_000_000 ? (n / 1_000_000).toFixed(2).replace(".", ",") + " M" : ars(n));
export const fechaCorta = (iso?: string | null) => {
  if (!iso) return "";
  const [, m, d] = iso.split("-");
  return `${Number(d)}/${Number(m)}`;
};
