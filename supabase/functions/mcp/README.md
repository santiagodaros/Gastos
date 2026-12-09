# MCP de Gastos

Servidor MCP (HTTP, sin estado) para consultar y cargar tus gastos desde Claude. Usa las mismas reglas de **mes de cobro**
que la app y las mismas herramientas que el bot de Telegram (`_shared/`).

## Herramientas
| Herramienta | Qué hace |
|---|---|
| `estado_hoy` | Fecha, mes de cobro actual, tarjetas (cierre/vencimiento) y categorías |
| `resumen_mes` | Ingresos, fijos, mensuales, cuotas, total y balance de un mes |
| `listar_movimientos` | Gastos y cuotas que impactan en un mes |
| `estado_sobres` | Presupuesto, gastado y restante por sobre |
| `cuando_impacta` | "Si compro hoy con la Visa en 6 cuotas, ¿cuándo me pega?" (no escribe) |
| `cargar_gasto` | Gasto contado, crédito o en cuotas; devuelve el mes de impacto |
| `cargar_ingreso` | Sueldo / otros ingresos |
| `deshacer` | Borra lo recién cargado |

## Setup
1. Generá un secreto largo (mínimo 16 caracteres; sin él el servidor rechaza todo):
```bash
openssl rand -hex 32
```
2. Cargalo y desplegá (el `APP_USER_ID` ya está si configuraste el bot):
```bash
supabase secrets set MCP_SECRET="EL_SECRETO" APP_USER_ID="tu-uuid"
```
```bash
supabase functions deploy mcp --no-verify-jwt
```
3. Conectalo:
   - **Claude web/desktop** → Configuración → Conectores → *Agregar conector personalizado* →
     URL `https://TU_PROJECT_REF.supabase.co/functions/v1/mcp/EL_SECRETO`
   - **Claude Code**:
```bash
claude mcp add --transport http gastos https://TU_PROJECT_REF.supabase.co/functions/v1/mcp --header "Authorization: Bearer EL_SECRETO"
```

## Seguridad
- Corre con la `service_role` key (saltea RLS) y es de **un solo usuario**: el secreto es lo único que protege tus datos.
  Tratalo como una contraseña; si se filtra, cambialo con `supabase secrets set` y redesplegá.
- La URL con el secreto queda en el historial del conector: usala solo en tus cuentas.
- `cargar_gasto`/`cargar_ingreso`/`deshacer` modifican datos: Claude te pide confirmación según tu configuración de permisos.
