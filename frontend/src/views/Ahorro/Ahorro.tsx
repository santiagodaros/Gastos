import Reservas from "./Reservas";
import type { AhorroSub } from "../../components/gx/GxShell";

export default function Ahorro({ sub, onSub, renderMetas }: { sub: AhorroSub; onSub: (s: AhorroSub) => void; renderMetas: () => React.ReactNode }) {
  return (
    <>
      <div className="gx-top"><h1>Ahorro</h1></div>
      <div className="gx-chips gx-only-mob">
        <button className={`gx-chip ${sub === "metas" ? "on" : ""}`} onClick={() => onSub("metas")}>Metas</button>
        <button className={`gx-chip ${sub === "reservas" ? "on" : ""}`} onClick={() => onSub("reservas")}>Reservas (FCI)</button>
      </div>
      {sub === "metas" ? <div className="gx-legacy">{renderMetas()}</div> : <Reservas />}
    </>
  );
}
