-- Gastos fijos: grupo_id se asigna en la misma operación del INSERT (antes la app hacía insert + update por separado).
-- También repara filas huérfanas con grupo_id = 0. Seguro de correr varias veces. Sin datos personales.

CREATE OR REPLACE FUNCTION gastos_fijos_set_grupo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.grupo_id IS NULL OR NEW.grupo_id = 0 THEN
    NEW.grupo_id := NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_gastos_fijos_grupo ON gastos_fijos;
CREATE TRIGGER trg_gastos_fijos_grupo BEFORE INSERT ON gastos_fijos
  FOR EACH ROW EXECUTE FUNCTION gastos_fijos_set_grupo();

-- Cada fijo huérfano pasa a ser su propio grupo.
UPDATE gastos_fijos SET grupo_id = id WHERE grupo_id = 0;
