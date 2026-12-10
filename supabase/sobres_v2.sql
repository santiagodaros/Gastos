-- Sobres v2: un sobre puede agrupar varias categorías + movimientos (compensaciones y cierre a meta).
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query → Run. Es idempotente.

ALTER TABLE sobres ADD COLUMN IF NOT EXISTS categorias JSONB;

CREATE TABLE IF NOT EXISTS sobres_mov (
  id            BIGSERIAL PRIMARY KEY,
  user_id       UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  anio          INT  NOT NULL,
  mes           INT  NOT NULL,
  tipo          TEXT NOT NULL CHECK (tipo IN ('compensacion','cierre')),
  sobre_origen  BIGINT REFERENCES sobres(id) ON DELETE CASCADE,
  sobre_destino BIGINT REFERENCES sobres(id) ON DELETE CASCADE,
  meta_id       BIGINT,
  monto         NUMERIC NOT NULL,
  fecha         DATE NOT NULL DEFAULT CURRENT_DATE,
  nota          TEXT
);
CREATE INDEX IF NOT EXISTS sobres_mov_periodo ON sobres_mov (user_id, anio, mes);
ALTER TABLE sobres_mov ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON sobres_mov;
CREATE POLICY "own" ON sobres_mov FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
