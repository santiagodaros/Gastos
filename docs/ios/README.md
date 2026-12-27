# Gastos en el iPhone: del ícono a la pantalla de bloqueo

Todo usa el endpoint `captura` (ver `../atajos.md`). El token vive solo en tu teléfono (llavero de Scriptable o el Atajo); no se sube a ningún repositorio.

## 1. Instalar la app
Safari → abrí la app → Compartir → **Añadir a pantalla de inicio**. Mantené apretado el ícono: aparecen «Nuevo gasto», «Hoy» y «Sobres» (iOS 17+ muestra los atajos del manifest).
> iOS no tiene «Compartir hacia la app» para webs; para eso se usa el Atajo (punto 4).

## 2. Voz: «Oye Siri, anotá gasto»
Atajo «Anotá gasto» de `../atajos.md`. Si querés que no pregunte nada, decile el gasto en la misma frase: el atajo puede usar **Dictar texto**.

## 3. Botón de acción / toque en la espalda (iPhone 15 Pro o posterior / cualquiera)
- **Botón de acción**: Ajustes → Botón de acción → Atajo → «Anotá gasto».
- **Toque en la espalda**: Ajustes → Accesibilidad → Tocar → Toque atrás → Doble toque → «Anotá gasto».

## 4. Compartir un texto hacia Gastos
En el Atajo activá **Mostrar en la hoja de compartir** (tipos: Texto, URL). Desde el mail o chat de una compra: Compartir → «Anotá gasto», y el texto se manda al endpoint.

## 5. Widget de «Te queda» y sobres
`gastos-widget.js` en esta carpeta, con la app **Scriptable**. Funciona en pantalla de inicio (chico y mediano) y en la de bloqueo (inline y rectangular). Se actualiza cada ~15 min.

## 6. Automatizaciones (la parte «sin tocar nada»)
Atajos → Automatización → **+**:
- **Mensaje** que contenga «compra» (o el texto que manda tu banco por SMS) → ejecutar «Anotá gasto» con el *Mensaje*. Como el texto parece el aviso de un consumo, **no se carga solo: queda en «Por confirmar»** (tarjeta Hoy de la app y botones ✅/🗑️ en Telegram). En iOS 17+ la automatización puede correr sin pedir confirmación. Funciona solo con SMS/iMessage, no con mails ni notificaciones de apps.
  - Para forzar la bandeja con cualquier texto, mandá `{"texto": "…", "pendiente": true}`; para cargar directo un texto que parece aviso, `"pendiente": false`.
- **Hora del día** (21:00) → abrir la app para repasar el día.
- **Transacción de Wallet**: si pagás con Apple Pay, dispara con comercio y monto (depende de que tu tarjeta esté en Wallet).
