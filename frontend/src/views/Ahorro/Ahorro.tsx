import { useState } from "react";
import Reservas from "./Reservas";

export default function Ahorro({ renderMetas }: { renderMetas: () => React.ReactNode }) {
  const [sub, setSub] = useState<"metas" | "reservas">("metas");
  return (
    <>
      <div className="gx-chips">
        <button className={`gx-chip ${sub === "metas" ? "on" : ""}`} onClick={() => setSub("metas")}>Metas</button>
        <button className={`gx-chip ${sub === "reservas" ? "on" : ""}`} onClick={() => setSub("reservas")}>Reservas (FCI)</button>
      </div>
      {sub === "metas" ? <div className="gx-legacy">{renderMetas()}</div> : <Reservas />}
    </>
  );
}
