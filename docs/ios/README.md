# Gastos en el iPhone: del ícono a la pantalla de bloqueo

Todo usa el endpoint `captura` (ver `../atajos.md`). El token vive solo en tu teléfono (llavero de Scriptable o el Atajo); no se sube a ningún repositorio.

## 1. Instalar la app
Safari → abrí la app → Compartir → **Añadir a pantalla de inicio** y dejá activado **Abrir como app web** (en iOS 26, si está apagado se crea un marcador que abre Safari: mantené apretado el ícono, y si dice «Eliminar marcador», borralo y repetí).
> iOS no soporta los atajos del ícono (eso es solo Android) ni «Compartir hacia la app» para webs. En iPhone, para cargar rápido usá el Atajo (puntos 2 a 4).

## 2. Voz: «Oye Siri, anotá gasto»
Atajo «Anotá gasto» de `../atajos.md`. Si querés que no pregunte nada, decile el gasto en la misma frase: el atajo puede usar **Dictar texto**.

## 2b. Preguntarle a Siri: «¿cuánto me queda?»
Atajo «Cuánto me queda»: **Obtener contenido de URL** (GET a `…/captura?q=resumen`, encabezado `Authorization: Bearer <token>`) → **Obtener valor del diccionario** (`mensaje`) → **Decir texto**. Responde algo como «Te quedan $139.350. Sobres pasados: Uber/Cabify, …». Para los pagos de los próximos días usá `?q=proximos`.

## 3. Botón de acción / toque en la espalda (iPhone 15 Pro o posterior / cualquiera)
- **Botón de acción**: Ajustes → Botón de acción → Atajo → «Anotá gasto».
- **Toque en la espalda**: Ajustes → Accesibilidad → Tocar → Toque atrás → Doble toque → «Anotá gasto».

## 4. Compartir un texto hacia Gastos
En el Atajo activá **Mostrar en la hoja de compartir** (tipos: Texto, URL). Desde el mail o chat de una compra: Compartir → «Anotá gasto», y el texto se manda al endpoint.

## 5. Widget de «Te queda» y sobres
`gastos-widget.js` en esta carpeta, con la app **Scriptable**. Funciona en pantalla de inicio (chico y mediano) y en la de bloqueo (inline y rectangular). Se actualiza cada ~15 min.

## 5b. Gasto desde una captura (cualquier pantalla de un gasto)
Sirve para la notificación de Mercado Pago o Galicia, el detalle de una compra en Mercado Libre, un ticket o un comprobante. Un modelo con visión lee el **total pagado** y el consumo queda en «Por confirmar». Requiere `ANTHROPIC_API_KEY` en los secretos de Supabase.

Atajo «Gasto desde captura» (en la hoja de compartir, solo imágenes). Acciones:
1. **Convert Image** → JPEG.
2. **Resize Image** → ancho 1000.
3. **Base64 Encode** (sin saltos de línea).
4. **Get Contents of URL**: POST al endpoint, encabezado `Authorization: Bearer <token>`, cuerpo JSON con `imagen` = el resultado de Base64.
5. **Get Dictionary Value** `mensaje` → **Show Result**.

Uso: captura de la notificación o de la pantalla del gasto → Compartir → «Gasto desde captura» (recortar no hace falta, pero ayuda si hay mucho ruido). Sin clave, el atajo avisa que falta activarla; mientras tanto se puede usar la lectura de texto (`Extract Text from Image` y `texto` + `pendiente`).

## 5c. Mails de consumo
Los mails no se pueden leer desde Atajos. `../gmail/captura.gs` es un Apps Script para tu cuenta de Google que manda a la bandeja los mails que coincidan con una búsqueda.

## 6. Automatizaciones (la parte «sin tocar nada»)
Atajos → Automatización → **+**:
- **Mensaje** que contenga «compra» (solo si tu banco manda SMS; si no, usá 5b o 5c) → ejecutar «Anotá gasto» con el *Mensaje*. Como el texto parece el aviso de un consumo, **no se carga solo: queda en «Por confirmar»** (tarjeta Hoy de la app y botones ✅/🗑️ en Telegram). En iOS 17+ la automatización puede correr sin pedir confirmación. Funciona solo con SMS/iMessage, no con mails ni notificaciones de apps.
  - Para forzar la bandeja con cualquier texto, mandá `{"texto": "…", "pendiente": true}`; para cargar directo un texto que parece aviso, `"pendiente": false`.
- **Hora del día** (21:00) → abrir la app para repasar el día.
- **Transacción de Wallet**: si pagás con Apple Pay, dispara con comercio y monto (depende de que tu tarjeta esté en Wallet).

## 7. Abre al instante
La app guarda en el teléfono lo último que vio y lo muestra apenas la abrís; se actualiza sola cuando llega la red (y sin conexión queda con eso). Al cerrar sesión se borra.
