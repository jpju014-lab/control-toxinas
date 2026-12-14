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
var MAX_INTENTOS = 8;          // intentos fallidos de clave antes de bloquear
var MINUTOS_BLOQUEO = 15;

var COLECCIONES = {
  products: { hoja: 'Productos', vista: [['name', 'Nombre'], ['units', 'Presentación'], ['brand', 'Marca'], ['inv', 'INVIMA'], ['min', 'Stock mínimo'], ['active', 'Activo']] },
  entries:  { hoja: 'Movimientos', vista: [['date', 'Fecha'], ['kind', 'Tipo'], ['pid', 'Producto (código)'], ['lot', 'Lote'], ['exp', 'Vence'], ['qty', 'Viales'], ['reason', 'Motivo']] },
  sales:    { hoja: 'Ventas', vista: [['no', 'Número'], ['date', 'Fecha'], ['cid', 'Cliente (código)'], ['due', 'Fecha límite'], ['total', 'Total'], ['status', 'Estado']] },
  clients:  { hoja: 'Clientes', vista: [['name', 'Nombre'], ['kind', 'Tipo'], ['phone', 'Celular'], ['city', 'Ciudad'], ['list', 'Lista de precios'], ['plazo', 'Plazo (días)']] },
  expenses: { hoja: 'Gastos', vista: [['date', 'Fecha'], ['cat', 'Categoría'], ['amount', 'Valor'], ['desc', 'Descripción']] },
  config:   { hoja: 'Ajustes', vista: [['business', 'Negocio']] }
};
var FIJAS = ['Código', 'Actualizado', 'Por', 'Borrado'];
var HOJA_USUARIOS = 'Usuarios';

// Si el script se creó aparte (no desde Extensiones > Apps Script de la hoja),
// escribe aquí el código de la hoja: la parte de su dirección entre /d/ y /edit.
var HOJA_ID = '';

/* ------------------------------------------------------------------ */
/* Menú e instalación                                                  */
/* ------------------------------------------------------------------ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Toxinas')
    .addItem('Instalar o reparar hojas', 'instalar')
    .addItem('Generar clave para un usuario', 'generarClave')
    .addToUi();
}

function instalar() {
  var ss = libro();
  for (var col in COLECCIONES) hojaCol(col);
  var us = ss.getSheetByName(HOJA_USUARIOS);
  var clave = null;
  if (!us) {
    us = ss.insertSheet(HOJA_USUARIOS, 0);
    us.getRange(1, 1, 1, 3).setValues([['Nombre', 'Clave', 'Rol (editor o lector)']]).setFontWeight('bold');
    us.setFrozenRows(1);
    us.getRange('B:B').setNumberFormat('@');
    clave = claveAleatoria();
    us.getRange(2, 1, 1, 3).setValues([['Administrador', clave, 'editor']]);
    us.setColumnWidths(1, 3, 180);
  }
  var msg = 'Hojas listas.';
  if (clave) msg += '\n\nSe creó el usuario "Administrador" con la clave ' + clave + '.\nCámbiele el nombre y agregue a su equipo en la pestaña Usuarios.';
  try { SpreadsheetApp.getUi().alert(msg); } catch (e) { Logger.log(msg); }
}

function generarClave() {
  var c = claveAleatoria();
  try { SpreadsheetApp.getUi().alert('Clave nueva: ' + c + '\n\nCópiela en la columna Clave del usuario en la pestaña Usuarios.'); } catch (e) { Logger.log(c); }
}

function claveAleatoria() {
  var a = 'abcdefghjkmnpqrstuvwxyz23456789', s = '';
  for (var i = 0; i < 8; i++) s += a.charAt(Math.floor(Math.random() * a.length));
  return s;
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
    var u = autenticar(req.user, req.pin);
    switch (req.action) {
      case 'login': return salida({ ok: true, name: u.nombre, role: u.rol, api: API_VERSION });
      case 'sync':  return salida(sincronizar(req));
      case 'put':   exigirEditor(u); return salida(guardar(req, u));
      case 'del':   exigirEditor(u); return salida(borrar(req, u));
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
/* Usuarios                                                            */
/* ------------------------------------------------------------------ */

function usuarios() {
  var sh = libro().getSheetByName(HOJA_USUARIOS);
  if (!sh) throw fallo('setup', 'Falta la pestaña Usuarios. El administrador debe ejecutar "instalar" en Apps Script.');
  var v = sh.getDataRange().getDisplayValues();
  var out = [];
  for (var i = 1; i < v.length; i++) {
    var n = String(v[i][0] || '').trim(), c = String(v[i][1] || '').trim();
    if (!n || !c) continue;
    out.push({ nombre: n, clave: c, rol: String(v[i][2] || '').trim().toLowerCase() === 'editor' ? 'editor' : 'lector' });
  }
  return out;
}

function autenticar(user, pin) {
  user = String(user || '').trim(); pin = String(pin || '').trim();
  if (!user || !pin) throw fallo('auth', 'Escribe tu usuario y tu clave.');
  var cache = CacheService.getScriptCache(), k = 'f_' + user.toLowerCase().slice(0, 200);
  var n = Number(cache.get(k) || 0);
  if (n >= MAX_INTENTOS) throw fallo('locked', 'Demasiados intentos fallidos. Espera ' + MINUTOS_BLOQUEO + ' minutos.');
  var us = usuarios(), u = null;
  for (var i = 0; i < us.length; i++) if (us[i].nombre.toLowerCase() === user.toLowerCase()) { u = us[i]; break; }
  if (!u || u.clave !== pin) {
    cache.put(k, String(n + 1), MINUTOS_BLOQUEO * 60);
    throw fallo('auth', 'Usuario o clave incorrectos.');
  }
  return u;
}

function exigirEditor(u) {
  if (u.rol !== 'editor') throw fallo('readonly', 'Tu usuario es de solo consulta. Pide al administrador el rol editor.');
}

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

function guardar(req, u) {
  var col = validarCol(req.col), id = validarId(req.id);
  var data = req.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw fallo('bad_request', 'Datos no válidos.');
  if (JSON.stringify(data).length > MAX_JSON) throw fallo('too_large', 'El registro es demasiado grande para guardarlo.');
  var t = conBloqueo(function () { return escribir(col, id, data, u.nombre, false); });
  return { ok: true, t: t };
}

function borrar(req, u) {
  var col = validarCol(req.col), id = validarId(req.id);
  var t = conBloqueo(function () { return escribir(col, id, {}, u.nombre, true); });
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
