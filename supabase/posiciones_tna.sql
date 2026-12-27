-- TNA (%) por posición, para calcular la tasa ponderada de cada meta. Idempotente.
ALTER TABLE posiciones ADD COLUMN IF NOT EXISTS tna NUMERIC;
