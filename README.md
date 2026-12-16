# Control de toxinas

Aplicación web para llevar las ventas, los abonos y la cartera, el inventario por lote, los precios, los clientes y los gastos del negocio de toxinas botulínicas. Funciona en celulares Android y iPhone, y en computador.

- **La página** se publica gratis en GitHub Pages (esta carpeta).
- **Los datos** quedan en una hoja de Google Sheets de su propiedad. Un pequeño programa de Google Apps Script, dentro de esa hoja, recibe y entrega la información.
- La app abre directo, **sin usuario ni clave**: quien tenga el enlace puede ver y registrar.
- Los cambios de los demás aparecen solos en unos 15 segundos.

El código de esta carpeta es público en GitHub y **no contiene datos**: las ventas, clientes y precios están en su hoja de Google. Como la app no pide clave, **comparta el enlace solo con su equipo**: cualquiera que lo tenga puede ver y cambiar la información.

## Qué hace

- **Inicio** es un resumen para revisar el negocio de un vistazo: lo vendido en el periodo comparado con el periodo anterior, utilidad, cartera por edades, inventario disponible y separado, lo más vendido, mejores clientes y alertas.
- **Guías de envío**: en cada venta (o en la ficha del cliente) el botón *Imprimir guía* arma guías en hoja tamaño carta, dos por hoja, una por caja, con avisos de refrigeración, frágil y este lado arriba. Los datos del destinatario salen del cliente (documento, teléfono, departamento, ciudad y dirección) y los del remitente se llenan una vez en *Ajustes*. Si el cliente tiene varias direcciones, se elige cuál usar al vender, al separar o al imprimir la guía.
- **Gastos de bolsillo y reintegros**: cada gasto indica si lo pagó el negocio o el socio administrador de su bolsillo. Lo que se le debe queda a la vista en Inicio y en Gastos; se le devuelve con *Registrar reintegro* o, al registrar el abono de un cliente, con la casilla que reintegra el despacho de esa venta.
- **Saldos anteriores**: en la ficha del cliente, *Saldo anterior* registra deudas de antes de usar la app; quedan en la cartera sin mover inventario ni ventas.
- **Aviso de envío por WhatsApp**: en cada venta, *Registrar envío* guarda transportadora y guía y arma el mensaje para el cliente, con la foto de la guía cuando el celular lo permite.
- **Separar mercancía**: aparta viales para un cliente sin venderlos todavía. Lo separado no se puede vender a otros, no cuenta como venta ni como cartera, y luego se convierte en venta o se libera. En la hoja de Google queda en la pestaña Ventas con estado "separado" y número S-0001, S-0002…

---

## Instalación (una sola vez, unos 15 minutos)

### 1. Crear la hoja y el servidor en Google

1. Entre a [sheets.google.com](https://sheets.google.com) con la cuenta de Google del negocio y cree una hoja en blanco. Póngale un nombre, por ejemplo *Control de toxinas — datos*.
2. En la hoja, abra **Extensiones › Apps Script**.
3. Borre lo que aparece en el editor, pegue todo el contenido del archivo [`apps-script/Codigo.gs`](apps-script/Codigo.gs) y guarde (ícono de disquete).
4. Arriba, en la lista de funciones, elija **instalar** y pulse **Ejecutar**. Google pedirá permisos: elija su cuenta, luego *Configuración avanzada › Ir a … (no seguro)* y *Permitir*. Es normal: el programa es suyo y no está verificado por Google.
5. Vuelva a la hoja. Verá las pestañas *Productos, Movimientos, Ventas, Clientes, Gastos* y *Ajustes*.

### 2. Publicar el servidor

1. En Apps Script pulse **Implementar › Nueva implementación**.
2. En el engranaje elija **Aplicación web**.
3. *Ejecutar como*: **Yo**. *Quién tiene acceso*: **Cualquier persona**.
4. Pulse **Implementar** y copie la **URL de la aplicación web** (termina en `/exec`).

> "Cualquier persona" permite que la página hable con el servidor. Como no hay clave, cualquiera que conozca esta dirección puede leer y escribir los datos: no la publique fuera de la app.

### 3. Conectar la página

Abra el archivo [`config.js`](config.js) y pegue la URL entre las comillas:

```js
window.TOX_API = "https://script.google.com/macros/s/XXXXXXXX/exec";
```


### 4. Publicar en GitHub Pages

1. En GitHub cree un repositorio público (por ejemplo `control-toxinas`) y suba todos los archivos de esta carpeta.
2. En el repositorio: **Settings › Pages › Build and deployment**, *Source*: **Deploy from a branch**, rama **main**, carpeta **/ (root)**, y **Save**.
3. En uno o dos minutos la página queda en `https://SU-USUARIO.github.io/control-toxinas/`.

### 5. Instalarla en el celular

- **iPhone (Safari):** abra la dirección, toque **Compartir › Agregar a inicio**.
- **Android (Chrome):** abra la dirección, menú **⋮ › Instalar aplicación** (o *Agregar a la pantalla principal*).

Queda como una app con su ícono, a pantalla completa.

---

## Buenas prácticas

- **No edite a mano las pestañas de datos.** La columna *Datos* es la que usa la app; las demás son solo para consultar. Para corregir algo, hágalo desde la app.
- Para análisis propios, use los botones **Descargar** de la sección *Reportes* (archivos que abren en Excel o Google Sheets), o haga una copia de la hoja.
- Google guarda el historial de la hoja: **Archivo › Historial de versiones** permite volver a un estado anterior.
- Si cambia el código de `Codigo.gs`, publique otra vez con **Implementar › Administrar implementaciones › Editar (lápiz) › Versión: nueva**. Así la URL sigue siendo la misma.

## Límites a tener en cuenta

- Los cambios de otras personas tardan hasta 15 segundos en verse (no es instantáneo).
- Guardar un registro toma de 1 a 3 segundos, según la señal.
- Sin internet se puede **consultar** la última información descargada, pero no registrar.
- Google Apps Script gratuito alcanza de sobra para un equipo pequeño (decenas de personas y miles de ventas al año).

## Archivos

| Archivo | Para qué sirve |
|---|---|
| `index.html` | La aplicación completa |
| `config.js` | Dirección del servidor de Google |
| `apps-script/Codigo.gs` | El servidor que se pega en Apps Script |
| `manifest.webmanifest`, `sw.js`, `icons/` | Para instalarla en el celular y abrirla sin señal |
