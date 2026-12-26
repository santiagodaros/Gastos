-- Tope de un sobre solo para ciertos meses de cobro: {"2027-1": 50000}. Idempotente.
ALTER TABLE sobres ADD COLUMN IF NOT EXISTS topes_mes JSONB;
