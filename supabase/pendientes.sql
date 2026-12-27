-- Bandeja «por confirmar»: consumos detectados (SMS, mail, notificación) que esperan tu OK antes de entrar a los gastos. Idempotente.
CREATE TABLE IF NOT EXISTS gastos_pendientes (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  texto      TEXT NOT NULL,                 -- texto original recibido
  monto      NUMERIC,                       -- null si no se pudo leer
  moneda     TEXT NOT NULL DEFAULT 'ARS',
  comercio   TEXT,
  categoria  TEXT,
  fecha      DATE,
  tarjeta_id INT,
  origen     TEXT NOT NULL DEFAULT 'atajo',
  estado     TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','confirmado','descartado')),
  gasto_id   BIGINT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS gastos_pendientes_estado ON gastos_pendientes (user_id, estado);
ALTER TABLE gastos_pendientes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON gastos_pendientes;
CREATE POLICY "own" ON gastos_pendientes FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
