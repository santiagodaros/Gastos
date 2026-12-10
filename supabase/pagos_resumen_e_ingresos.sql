-- Modelo de cobro: resúmenes de tarjeta pagados solo por total (históricos) e ingresos a cobrar (aguinaldo, etc.).
-- Seguro de correr varias veces. No contiene datos personales.

-- Resumen pagado, cargado solo con su total (compras anteriores a la app, sin ítems).
CREATE TABLE IF NOT EXISTS pagos_resumen (
    id               BIGSERIAL PRIMARY KEY,
    user_id          UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    tarjeta_id       BIGINT REFERENCES tarjetas(id) ON DELETE SET NULL,
    mes              INTEGER NOT NULL,          -- mes de cobro que lo pagó (por vencimiento)
    anio             INTEGER NOT NULL,
    fecha_pago       DATE,
    total_ars        FLOAT NOT NULL DEFAULT 0,  -- pesos que salieron de la cuenta (sin la percepción 30% de USD)
    usd              FLOAT NOT NULL DEFAULT 0,  -- consumos en dólares del resumen
    usd_origen       TEXT  NOT NULL DEFAULT 'saldo',  -- 'saldo' = dólares propios · 'compra' = comprados con pesos
    tc_compra        FLOAT,                     -- tipo de cambio real de la compra de dólares (si usd_origen = 'compra')
    descontado_caja  BOOLEAN NOT NULL DEFAULT FALSE,
    nota             TEXT,
    created_at       TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE pagos_resumen ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON pagos_resumen;
CREATE POLICY "own" ON pagos_resumen FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Ingresos extra (aguinaldo, bonos…): no suman al disponible hasta marcarlos cobrados.
CREATE TABLE IF NOT EXISTS ingresos_extra (
    id              BIGSERIAL PRIMARY KEY,
    user_id         UUID REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
    mes             INTEGER NOT NULL,           -- mes financiero que financia
    anio            INTEGER NOT NULL,
    nombre          TEXT NOT NULL,
    monto           FLOAT NOT NULL DEFAULT 0,
    moneda          TEXT NOT NULL DEFAULT 'ARS',
    fecha_esperada  DATE,
    cobrado         BOOLEAN NOT NULL DEFAULT FALSE,
    fecha_cobro     DATE,
    reparto         JSONB,                      -- [{"meta_id": 1, "monto": 500000}, {"meta_id": 2, "monto": null}]  (null = el resto)
    created_at      TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE ingresos_extra ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON ingresos_extra;
CREATE POLICY "own" ON ingresos_extra FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
