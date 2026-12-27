-- Saldo por cuenta (para controlar «Te queda» contra la plata real). Idempotente.
CREATE TABLE IF NOT EXISTS cuentas (
  id          BIGSERIAL PRIMARY KEY,
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  nombre      TEXT NOT NULL,
  tipo        TEXT NOT NULL DEFAULT 'liquida' CHECK (tipo IN ('liquida','inversion')),
  saldo       NUMERIC NOT NULL DEFAULT 0,
  moneda      TEXT NOT NULL DEFAULT 'ARS',
  actualizado DATE NOT NULL DEFAULT CURRENT_DATE,
  nota        TEXT,
  orden       INT NOT NULL DEFAULT 0
);
ALTER TABLE cuentas ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON cuentas;
CREATE POLICY "own" ON cuentas FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
