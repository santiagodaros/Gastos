/**
 * Mails de consumo → bandeja «Por confirmar» de Gastos.
 * Corre en TU cuenta de Google (Apps Script, gratis). No lee nada fuera de lo que coincida con CONSULTA.
 *
 * Instalación:
 *  1. script.google.com → Proyecto nuevo → pegá este código.
 *  2. Configuración del proyecto → Propiedades de la secuencia de comandos, agregá:
 *       CAPTURA_URL   = https://<tu-proyecto>.supabase.co/functions/v1/captura
 *       CAPTURA_TOKEN = el token de captura
 *  3. Ajustá CONSULTA a los remitentes/asuntos reales de tus avisos de consumo.
 *  4. Ejecutá «procesar» una vez (te pide permisos) y creá un activador: cada 5 minutos.
 */
const CONSULTA = 'from:(mercadopago.com OR mercadolibre.com) (compra OR consumo OR pagaste OR "pago aprobado")'; // EDITAR
const ETIQUETA = 'gastos-enviado';

function procesar() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('CAPTURA_URL'), token = p.getProperty('CAPTURA_TOKEN');
  if (!url || !token) throw new Error('Faltan CAPTURA_URL / CAPTURA_TOKEN en las propiedades del script');
  const etiqueta = GmailApp.getUserLabelByName(ETIQUETA) || GmailApp.createLabel(ETIQUETA);
  const hilos = GmailApp.search(`${CONSULTA} -label:${ETIQUETA} newer_than:2d`, 0, 20);
  for (const hilo of hilos) {
    const msg = hilo.getMessages().pop();
    const texto = `${msg.getSubject()}. ${msg.getPlainBody()}`.replace(/\s+/g, ' ').slice(0, 500);
    const r = UrlFetchApp.fetch(url, {
      method: 'post', contentType: 'application/json', muteHttpExceptions: true,
      headers: { Authorization: 'Bearer ' + token },
      payload: JSON.stringify({ texto, pendiente: true, origen: 'mail' }),
    });
    if (r.getResponseCode() === 200) hilo.addLabel(etiqueta);
  }
}
