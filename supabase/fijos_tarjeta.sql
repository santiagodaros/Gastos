-- Gastos fijos: con qué tarjeta se pagan (NULL = sale de cuenta / débito / efectivo).
-- Seguro de correr varias veces. No contiene datos personales.
ALTER TABLE gastos_fijos ADD COLUMN IF NOT EXISTS tarjeta_id BIGINT REFERENCES tarjetas(id) ON DELETE SET NULL;
