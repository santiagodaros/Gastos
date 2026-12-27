# Cargar gastos con la voz o un botón (iPhone y Android)

El endpoint `captura` recibe texto como el del bot de Telegram (`3500 café`, `heladera 600000 visa 6c`, `apple 20 usd`, `nafta 8000 ayer`) y carga el gasto calculando solo el mes en que impacta. Responde una frase lista para que el teléfono la lea en voz alta.

- URL: `https://<TU_PROJECT_REF>.supabase.co/functions/v1/captura`
- Token: el valor de `CAPTURA_TOKEN` (no lo compartas ni lo subas a ningún repositorio).

## iPhone (app Atajos)
1. Atajos → **+** → nuevo atajo, nombre «Anotá gasto» (ese nombre es lo que le decís a Siri).
2. Acción **Pedir entrada** → tipo Texto, pregunta «¿Qué gasto?».
3. Acción **Obtener contenido de URL**:
   - URL: la de arriba. Método **POST**.
   - Encabezados: `Authorization` = `Bearer <TU_TOKEN>`.
   - Cuerpo de la solicitud: **JSON**, clave `texto` (tipo Texto) = la variable *Entrada proporcionada*.
4. Acción **Obtener valor del diccionario** → clave `mensaje`.
5. Acción **Decir texto** (o **Mostrar resultado**) con ese valor.
6. Para tenerlo a un toque: compartir → *Añadir a pantalla de inicio*. Para voz: «Oye Siri, anotá gasto».

## Android (app HTTP Shortcuts, gratis)
1. Crear atajo → método **POST**, la URL de arriba.
2. Encabezado `Authorization: Bearer <TU_TOKEN>` y `Content-Type: application/json`.
3. Cuerpo: `{"texto": "{texto}"}` con una variable *texto* de tipo «Pedir texto» al ejecutar.
4. Respuesta: mostrar el campo `mensaje`.
5. Agregarlo como widget o ícono a la pantalla de inicio.

## Consultar «cuánto me queda»
`GET .../captura?q=resumen` con el mismo encabezado devuelve `{"te_queda": 139350, "mensaje": "Te quedan $139.350. …"}`.
`?q=proximos` devuelve los pagos de los próximos 14 días. Sirven para widgets (Scriptable en iPhone, KWGT en Android).

## Seguridad
- El token da acceso a cargar y leer tus gastos: si se filtra, creá uno nuevo (secreto `CAPTURA_TOKEN` de la función) y actualizá los atajos.
- Si tu app no puede poner encabezados, la URL acepta el token en el camino: `.../captura/<TU_TOKEN>`. Es menos seguro (queda en historiales).
