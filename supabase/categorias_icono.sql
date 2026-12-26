-- Ícono (emoji) por categoría. Ejecutar en Supabase → SQL Editor. Es idempotente.
ALTER TABLE categorias ADD COLUMN IF NOT EXISTS icono TEXT;
