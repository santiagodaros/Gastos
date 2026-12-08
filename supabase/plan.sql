-- Plan a 6/12 meses · supuestos editables (una fila por usuario). Sin datos personales.
CREATE TABLE IF NOT EXISTS plan_config (
    user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    data    JSONB NOT NULL DEFAULT '{}'::jsonb
);
ALTER TABLE plan_config ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON plan_config;
CREATE POLICY "own" ON plan_config FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
