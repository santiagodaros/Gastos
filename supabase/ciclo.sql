-- Fase 1 · mes de cobro, cierre/vencimiento de tarjetas y sobres.
-- Seguro de correr varias veces. No contiene datos personales.

ALTER TABLE tarjetas ADD COLUMN IF NOT EXISTS dia_cierre      INTEGER;
ALTER TABLE tarjetas ADD COLUMN IF NOT EXISTS dia_vencimiento INTEGER;

CREATE TABLE IF NOT EXISTS sobres (
    id        BIGSERIAL PRIMARY KEY,
    user_id   UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    nombre    TEXT NOT NULL,
    categoria TEXT NOT NULL,
    monto     FLOAT NOT NULL DEFAULT 0,
    moneda    TEXT NOT NULL DEFAULT 'ARS',
    orden     INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE sobres ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON sobres;
CREATE POLICY "own" ON sobres FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
