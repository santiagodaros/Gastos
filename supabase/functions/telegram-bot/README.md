# Bot de Telegram — carga rápida

Edge Function que recibe mensajes de un bot de Telegram y carga **gastos, ingresos y
cuotas** en tu base de Supabase. Comandos simples, respuesta de confirmación, y
**solo responde a tu chat** (whitelist).

## Qué hace

| Escribís | Pasa |
|---|---|
| `nafta 8000` | Gasto de contado, categoría detectada |
| `heladera 600000 visa 6c` | Compra en **6 cuotas** con la Visa |
| `café 3500 ayer` | Gasto con fecha de ayer |
| `ingreso sueldo 500000` | Sueldo del mes de cobro actual |
| `cuota heladera 15000 12` | Cuotas ya en curso (sin tarjeta) |
| `/mes` `/hoy` `/sobres` `/cuotas` `/tarjetas` `/ultimo` | Consultas |
| foto/PDF + epígrafe `50000 alquiler` | Gasto con comprobante |
| **texto libre** (ver abajo) | Lenguaje natural |

Cada carga responde **en qué mes impacta** y por qué (cierre/vencimiento de la tarjeta). Todas traen ↩️ Deshacer.
El "mes" es el **mes de cobro**, igual que en la app (no el mes calendario).

### Lenguaje natural (opcional)
Telegram solo entrega mensajes; entender frases libres requiere un modelo. Si cargás un secreto
`ANTHROPIC_API_KEY`, los mensajes que no son una carga simple ("compré una heladera de 600 lucas en 6 cuotas con la visa",
"¿cuánto llevo gastado en comida?", "si compro hoy con la visa, ¿cuándo me impacta?") los resuelve Claude usando las
**mismas herramientas que el MCP** (consulta tus datos reales, no inventa). Usa un modelo chico (`claude-haiku-5-5`,
cambiable con `BOT_LLM_MODEL`), así que el costo por mensaje es mínimo. Las cargas simples tipo `nafta 8000` siguen
resolviéndose sin modelo. **Sin la key el bot funciona igual con comandos.**

```bash
supabase secrets set ANTHROPIC_API_KEY="sk-ant-..."
```

### Alertas (cron diario)
Cobro mañana · vence una tarjeta (3 días antes y el día) · sobre al 80% y al 100% · cierre del mes de cobro.
Se mandan una sola vez cada una (dedup en `notificaciones`).

---

## Setup (una sola vez)

### 1. Crear el bot en Telegram
1. Abrí Telegram y buscá **@BotFather**.
2. Mandale `/newbot`, elegí nombre y usuario. Te da un **token** tipo
   `123456:ABC-DEF...`. Guardalo → es `TELEGRAM_BOT_TOKEN`.

### 2. Instalar el Supabase CLI y linkear el proyecto
```bash
npm install -g supabase
```
```bash
supabase login
```
```bash
supabase link --project-ref TU_PROJECT_REF
```
> `TU_PROJECT_REF` es el que aparece en la URL de tu proyecto:
> `https://TU_PROJECT_REF.supabase.co` (Dashboard → Project Settings → General).

### 3. Conseguir tu `APP_USER_ID`
Dashboard → **Authentication → Users** → clic en tu usuario → copiá el **User UID**
(un UUID). Ese es `APP_USER_ID`.

### 4. Cargar los secretos
> `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` **ya los provee la plataforma solos**
> (no se pueden setear a mano, empiezan con `SUPABASE_`). Solo cargás estos:

```bash
supabase secrets set TELEGRAM_BOT_TOKEN="123456:ABC-DEF..." APP_USER_ID="tu-uuid" TELEGRAM_WEBHOOK_SECRET="una-cadena-larga-al-azar"
```

### 5. Desplegar la función
```bash
supabase functions deploy telegram-bot --no-verify-jwt
```
> El bot importa `../_shared` (reglas de mes de cobro): el CLI lo incluye solo, desplegá desde la raíz del repo.
> `--no-verify-jwt` es necesario: Telegram no manda un JWT de Supabase. La seguridad
> la dan el `TELEGRAM_WEBHOOK_SECRET` + la whitelist de `chat_id`.

La función queda en:
`https://TU_PROJECT_REF.supabase.co/functions/v1/telegram-bot`

### 6. Registrar el webhook en Telegram
```bash
curl "https://api.telegram.org/botTU_BOT_TOKEN/setWebhook" -H "Content-Type: application/json" -d "{\"url\":\"https://TU_PROJECT_REF.supabase.co/functions/v1/telegram-bot\",\"secret_token\":\"una-cadena-larga-al-azar\"}"
```
(el `secret_token` debe ser **el mismo** que pusiste en `TELEGRAM_WEBHOOK_SECRET`).

### 7. Conseguir tu `chat_id` y cerrar la whitelist
1. Escribile al bot: `/id` → te responde tu `chat_id` (un número).
2. Cargá ese id como secreto y **redesplegá** para que tome el cambio:
```bash
supabase secrets set TELEGRAM_ALLOWED_CHAT_ID="123456789"
```
```bash
supabase functions deploy telegram-bot --no-verify-jwt
```

Listo. Probá mandando `nafta 8000` → deberías ver la confirmación y el gasto en la app.

---

## Notas
- Es **de un solo usuario**: la función carga todo para `APP_USER_ID`. Si algún día
  sumás usuarios, hay que mapear cada `chat_id` a su `user_id`.
- La función usa la **service_role key** (saltea RLS). Por eso la whitelist de
  `chat_id` y el `secret_token` no son opcionales en la práctica: sin eso, cualquiera
  que descubra la URL o el bot podría cargarte datos.
- Ver logs / debug: Dashboard → Edge Functions → `telegram-bot` → Logs, o
  `supabase functions logs telegram-bot`.
- Para cambiar el webhook o borrarlo: `.../deleteWebhook` o volvé a correr `setWebhook`.
```bash
curl "https://api.telegram.org/botTU_BOT_TOKEN/getWebhookInfo"
```

## Resumen de tarjeta por PDF

Mandá el PDF del resumen (Galicia Visa/Mastercard) al bot, sin epígrafe o con «resumen». Lo lee, lo cruza con lo cargado en el mes de cobro que le toca (por el vencimiento) y responde qué falta, qué sobra y si cuadra con el total impreso. El botón «Cargar faltantes» los inserta de una (más un gasto «Impuestos y cargos»). Las cuotas que faltan también se cargan con el botón: «NN/MM» del resumen es la cuota NN del mes de impacto, así que arrancan ahí. Usa `unpdf` (esm.sh); el parser es copia de la app: tras tocar `frontend/src/lib/galiciaParser.ts` corré `npm run sync:shared` en `frontend/`.

## Migración pendiente

`supabase/fijos_tarjeta.sql` agrega `tarjeta_id` a `gastos_fijos` (con qué tarjeta se paga cada fijo). Correla en el SQL Editor; sin ella la app anda igual pero no guarda ese dato.
