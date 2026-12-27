-- Qué gastos fijos ya pagaste en cada mes de cobro. Idempotente.
CREATE TABLE IF NOT EXISTS fijos_pagos (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  grupo_id   BIGINT NOT NULL,
  anio       INT NOT NULL,
  mes        INT NOT NULL,
  pagado_el  DATE NOT NULL DEFAULT CURRENT_DATE,
  UNIQUE (user_id, grupo_id, anio, mes)
);
ALTER TABLE fijos_pagos ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON fijos_pagos;
CREATE POLICY "own" ON fijos_pagos FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
