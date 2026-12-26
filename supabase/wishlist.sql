-- Wishlist: cosas que querés comprar, con precio, fecha y forma de pago. Idempotente.
CREATE TABLE IF NOT EXISTS wishlist (
  id         BIGSERIAL PRIMARY KEY,
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE DEFAULT auth.uid(),
  nombre     TEXT NOT NULL,
  precio     NUMERIC NOT NULL DEFAULT 0,
  moneda     TEXT NOT NULL DEFAULT 'ARS',
  prioridad  INT  NOT NULL DEFAULT 5,
  cuando     DATE,                       -- mes objetivo (día 1)
  pago       TEXT NOT NULL DEFAULT 'contado',
  cuotas     INT  NOT NULL DEFAULT 1,
  estado     TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','comprado')),
  nota       TEXT,
  url        TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE wishlist ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "own" ON wishlist;
CREATE POLICY "own" ON wishlist FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
