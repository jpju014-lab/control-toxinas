/**
 * Control de toxinas: servidor en Google Apps Script.
 *
 * Este código vive dentro de la hoja de cálculo (Extensiones > Apps Script)
 * y la publica como aplicación web. La página de GitHub le envía las
 * ventas, abonos, inventario y gastos, y este código los guarda en las
 * pestañas de la hoja.
 *
 * Instalación: siga los pasos de README.md. En resumen:
 *   1. Pegue este archivo en Extensiones > Apps Script y guarde.
 *   2. Ejecute la función "instalar" una vez y autorice los permisos.
 *   3. Implementar > Nueva implementación > Aplicación web,
 *      "Ejecutar como: yo" y "Quién tiene acceso: cualquier persona".
 *   4. Copie la URL que termina en /exec en config.js de la página.
 *
 * No edite a mano las pestañas de datos: la columna "Datos" es la que usa
 * la aplicación; las demás columnas son solo para consulta.
 */

var API_VERSION = 1;
var MAX_JSON = 45000;

var COLECCIONES = {
  products: { hoja: 'Productos', vista: [['name', 'Nombre'], ['units', 'Presentación'], ['brand', 'Marca'], ['inv', 'INVIMA'], ['min', 'Stock mínimo'], ['active', 'Activo']] },
  entries:  { hoja: 'Movimientos', vista: [['date', 'Fecha'], ['kind', 'Tipo'], ['pid', 'Producto (código)'], ['lot', 'Lote'], ['exp', 'Vence'], ['qty', 'Viales'], ['reason', 'Motivo']] },
  sales:    { hoja: 'Ventas', vista: [['no', 'Número'], ['date', 'Fecha'], ['cid', 'Cliente (código)'], ['due', 'Fecha límite'], ['total', 'Total'], ['status', 'Estado']] },
  clients:  { hoja: 'Clientes', vista: [['name', 'Nombre'], ['kind', 'Tipo'], ['phone', 'Celular'], ['city', 'Ciudad'], ['list', 'Lista de precios'], ['plazo', 'Plazo (días)']] },
  expenses: { hoja: 'Gastos', vista: [['date', 'Fecha'], ['cat', 'Categoría'], ['amount', 'Valor'], ['desc', 'Descripción']] },
  config:   { hoja: 'Ajustes', vista: [['business', 'Negocio']] }
};
var FIJAS = ['Código', 'Actualizado', 'Por', 'Borrado'];
// Si el script se creó aparte (no desde Extensiones > Apps Script de la hoja),
// escribe aquí el código de la hoja: la parte de su dirección entre /d/ y /edit.
var HOJA_ID = '';

/* ------------------------------------------------------------------ */
/* Menú e instalación                                                  */
/* ------------------------------------------------------------------ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Toxinas')
    .addItem('Instalar o reparar hojas', 'instalar')
    .addToUi();
}

function instalar() {
  for (var col in COLECCIONES) hojaCol(col);
  var msg = 'Hojas listas.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

/* ------------------------------------------------------------------ */
/* Puntos de entrada                                                   */
/* ------------------------------------------------------------------ */

function doGet() {
  return salida({ ok: true, app: 'control-de-toxinas', api: API_VERSION });
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); }
  catch (x) { return salida({ error: 'bad_request', message: 'Solicitud no válida.' }); }
  try {
    switch (req.action) {
      case 'sync':  return salida(sincronizar(req));
      case 'put':   return salida(guardar(req));
      case 'del':   return salida(borrar(req));
      default: throw fallo('bad_request', 'Acción desconocida.');
    }
  } catch (x) {
    if (x && x.code) return salida({ error: x.code, message: x.message });
    return salida({ error: 'server', message: String((x && x.message) || x) });
  }
}

function salida(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function fallo(code, message) { var e = new Error(message); e.code = code; return e; }

/* ------------------------------------------------------------------ */
/* Datos                                                               */
/* ------------------------------------------------------------------ */

var _libro = null;
function libro() {
  if (_libro) return _libro;
  _libro = SpreadsheetApp.getActiveSpreadsheet();
  if (!_libro) {
    var id = HOJA_ID || PropertiesService.getScriptProperties().getProperty('HOJA_ID');
    if (!id) throw fallo('setup', 'El script no está dentro de la hoja: escribe el código de la hoja en HOJA_ID.');
    _libro = SpreadsheetApp.openById(id);
  }
  return _libro;
}

function hojaCol(col) {
  var def = COLECCIONES[col], ss = libro();
  var sh = ss.getSheetByName(def.hoja);
  var head = FIJAS.concat(def.vista.map(function (x) { return x[1]; }), ['Datos']);
  if (!sh) {
    sh = ss.insertSheet(def.hoja);
    sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange('A:A').setNumberFormat('@');
    sh.getRange(1, head.length, sh.getMaxRows(), 1).setNumberFormat('@');
    sh.getRange('B:B').setNumberFormat('dd/mm/yyyy hh:mm:ss');
  }
  return sh;
}

function validarCol(col) {
  if (!Object.prototype.hasOwnProperty.call(COLECCIONES, col)) throw fallo('bad_request', 'Colección no válida.');
  return col;
}

function validarId(id) {
  id = String(id || '');
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw fallo('bad_request', 'Código de registro no válido.');
  return id;
}

/** Evita que un texto que empieza por =, +, - o @ se tome como fórmula. */
function celda(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'number') return isFinite(v) ? v : '';
  if (typeof v === 'object') v = JSON.stringify(v);
  v = String(v);
  return /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
}

function filaDe(sh, id) {
  var n = sh.getLastRow();
  if (n < 2) return 0;
  var ids = sh.getRange(2, 1, n - 1, 1).getDisplayValues();
  for (var i = 0; i < ids.length; i++) if (ids[i][0] === id) return i + 2;
  return 0;
}

function escribir(col, id, data, por, borrado) {
  var def = COLECCIONES[col], sh = hojaCol(col), t = new Date();
  var fila = [id, t, celda(por), borrado ? 'Sí' : ''];
  for (var i = 0; i < def.vista.length; i++) fila.push(borrado ? '' : celda(data[def.vista[i][0]]));
  fila.push(borrado ? '' : JSON.stringify(data));
  var r = filaDe(sh, id);
  if (!r) { if (borrado) return t.getTime(); r = sh.getLastRow() + 1; }
  sh.getRange(r, 1, 1, fila.length).setValues([fila]);
  return t.getTime();
}

function conBloqueo(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25000)) throw fallo('busy', 'El servidor está ocupado. Intenta de nuevo en unos segundos.');
  try { var r = fn(); SpreadsheetApp.flush(); subirVersion(); return r; }
  finally { lock.releaseLock(); }
}

function guardar(req) {
  var col = validarCol(req.col), id = validarId(req.id);
  var data = req.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw fallo('bad_request', 'Datos no válidos.');
  if (JSON.stringify(data).length > MAX_JSON) throw fallo('too_large', 'El registro es demasiado grande para guardarlo.');
  var t = conBloqueo(function () { return escribir(col, id, data, '', false); });
  return { ok: true, t: t };
}

function borrar(req) {
  var col = validarCol(req.col), id = validarId(req.id);
  var t = conBloqueo(function () { return escribir(col, id, {}, '', true); });
  return { ok: true, t: t };
}

function version() {
  var c = CacheService.getScriptCache(), v = c.get('ver');
  if (v === null) {
    v = PropertiesService.getScriptProperties().getProperty('ver') || '0';
    c.put('ver', v, 21600);
  }
  return v;
}

function subirVersion() {
  var v = String(Date.now());
  PropertiesService.getScriptProperties().setProperty('ver', v);
  CacheService.getScriptCache().put('ver', v, 21600);
}

/**
 * Devuelve los registros cambiados desde "since" (milisegundos del servidor).
 * Si la versión no cambió desde la última consulta, responde sin leer la hoja.
 */
function sincronizar(req) {
  var now = Date.now(), ver = version(), since = Number(req.since) || 0;
  if (since && req.ver && String(req.ver) === ver) return { now: now, ver: ver, docs: [], same: true };
  var docs = [];
  for (var col in COLECCIONES) {
    var sh = libro().getSheetByName(COLECCIONES[col].hoja);
    if (!sh) continue;
    var n = sh.getLastRow(), w = sh.getLastColumn();
    if (n < 2) continue;
    var v = sh.getRange(2, 1, n - 1, w).getValues();
    for (var i = 0; i < v.length; i++) {
      var r = v[i], id = String(r[0] || '');
      if (!id) continue;
      var t = r[1] instanceof Date ? r[1].getTime() : Number(r[1]) || 0;
      if (t <= since) continue;
      if (r[3] === 'Sí') { if (since) docs.push({ col: col, id: id, deleted: true, t: t }); continue; }
      var data;
      try { data = JSON.parse(r[w - 1]); } catch (x) { continue; }
      docs.push({ col: col, id: id, data: data, t: t, by: String(r[2] || '') });
    }
  }
  return { now: now, ver: ver, docs: docs };
}
