-- ============================================================
-- Alertas proactivas del bot: dispara el chequeo diario (10:00 AR).
-- Antes de correr:
--   1) Deploy del bot:  supabase functions deploy telegram-bot --no-verify-jwt
--   2) Creá un secreto CRON_SECRET (≥16 caracteres) en los secrets de la función
--      y reemplazá TU_CRON_SECRET abajo por ese mismo valor.
-- ============================================================
create extension if not exists pg_cron;
create extension if not exists pg_net;

select cron.schedule(
  'gastos-alertas-diarias',
  '0 13 * * *',
  $$
  select net.http_post(
    url := 'https://miiesbxfimxdszwubqpy.supabase.co/functions/v1/telegram-bot?task=cron&secret=TU_CRON_SECRET'
  );
  $$
);
-- Para desactivarlo:  select cron.unschedule('gastos-alertas-diarias');

-- Repaso de las 21:00 AR (00:00 UTC): qué cargaste hoy, bandeja por confirmar y pregunta «¿cargaste todo?».
select cron.schedule(
  'gastos-repaso-diario',
  '0 0 * * *',
  $$
  select net.http_post(
    url := 'https://miiesbxfimxdszwubqpy.supabase.co/functions/v1/telegram-bot?task=repaso&secret=TU_CRON_SECRET'
  );
  $$
);
-- Para desactivarlo:  select cron.unschedule('gastos-repaso-diario');
