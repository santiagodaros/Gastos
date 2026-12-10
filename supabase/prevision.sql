-- Previsión: día de cobro y fin de prueba gratis en gastos fijos / suscripciones.
-- Ejecutar en: Supabase Dashboard → SQL Editor → New query → Run. Es idempotente.
ALTER TABLE gastos_fijos ADD COLUMN IF NOT EXISTS dia_pago INT CHECK (dia_pago BETWEEN 1 AND 31);
ALTER TABLE gastos_fijos ADD COLUMN IF NOT EXISTS fin_prueba DATE;
