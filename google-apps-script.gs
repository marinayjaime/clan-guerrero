/**
 * CLAN GUERRERO · Porra 29N
 * Guarda las porras de la web en esta misma Google Sheet (igual que la web de la boda).
 *
 * INSTALACIÓN
 * 1. Crea una Google Sheet nueva en Google Drive (por ejemplo «Porra Clan Guerrero»).
 * 2. Extensiones > Apps Script.
 * 3. Borra el contenido de Code.gs y pega este archivo entero.
 * 4. Guarda (icono del disquete).
 * 5. Implementar > Nueva implementación > tipo «Aplicación web».
 *    - Ejecutar como: Yo (tu cuenta)
 *    - Quién tiene acceso: Cualquier usuario
 * 6. Copia la URL que termina en /exec y pásasela a Claude (o pégala en
 *    docs/index.html, en la constante API_URL).
 *
 * La clave de organizador aparece sola en la pestaña «Organizador» de la hoja
 * la primera vez que alguien abre la web.
 *
 * Reglas que se cumplen aquí, no en la página:
 *  - cada persona del clan tiene una única porra,
 *  - una porra guardada ya no se puede modificar,
 *  - no se admiten porras cuando cierran los colegios (domingo 20:00).
 */

const CIERRE = Date.parse('2026-11-29T19:00:00Z'); // domingo 29N, 20:00 hora peninsular
const PARTIDOS = ['vox', 'pp', 'psoe', 'frente'];
const TOTAL = 350;
const HOJA_PORRAS = 'Porras';
const HOJA_ORGANIZADOR = 'Organizador';

const PERSONAS = [
  { slug: 'xisca', nombre: 'Xisca' },
  { slug: 'yayo', nombre: 'Yayo' },
  { slug: 'yaya', nombre: 'Yaya' },
  { slug: 'mar', nombre: 'Mar' },
  { slug: 'paul', nombre: 'Paul' },
  { slug: 'jaime', nombre: 'Jaime' },
  { slug: 'jaime-peque', nombre: 'Jaime Peque' },
  { slug: 'marta', nombre: 'Marta' },
  { slug: 'maria', nombre: 'María' },
  { slug: 'pablo', nombre: 'Pablo' },
  { slug: 'hugo', nombre: 'Hugo' },
];

function doGet() {
  return salida_(estado_());
}

function doPost(e) {
  let cuerpo;
  try {
    cuerpo = JSON.parse(e.postData.contents);
  } catch (err) {
    return salida_({ ok: false, error: 'Los datos no se han podido leer.' });
  }
  const candado = LockService.getScriptLock();
  try {
    candado.waitLock(20000);
  } catch (err) {
    return salida_({ ok: false, error: 'Hay mucha gente guardando a la vez. Prueba otra vez en unos segundos.' });
  }
  try {
    return salida_(accion_(cuerpo));
  } catch (err) {
    return salida_({ ok: false, error: err.aviso ? err.message : 'Algo ha fallado al guardar. Prueba otra vez en un momento.' });
  } finally {
    candado.releaseLock();
  }
}

function accion_(c) {
  switch (c && c.accion) {
    case 'guardar':
      return guardar_(c);
    case 'comprobar':
      exigirClave_(c);
      return { ok: true };
    case 'resultado':
      exigirClave_(c);
      propiedades_().setProperty('resultado', JSON.stringify({ escanos: leerEscanos_(c.escanos, false), publicado: Date.now() }));
      return { ok: true };
    case 'quitar-resultado':
      exigirClave_(c);
      propiedades_().deleteProperty('resultado');
      return { ok: true };
    case 'borrar':
      exigirClave_(c);
      borrar_(c.quien);
      return { ok: true };
    default:
      throw aviso_('No se ha entendido la petición.');
  }
}

function guardar_(c) {
  if (Date.now() >= CIERRE) throw aviso_('La porra se cerró el domingo a las 20:00. Ya no se admiten apuestas.');
  const persona = PERSONAS.filter(function (p) { return p.slug === c.quien; })[0];
  if (!persona) throw aviso_('Esa persona no está en el clan.');
  const escanos = leerEscanos_(c.escanos, true);

  // Escritura única: si esa persona ya tiene porra, no se toca.
  const hoja = hojaPorras_();
  if (filaDe_(hoja, persona.slug) > 0) throw aviso_('La porra de ' + persona.nombre + ' ya está guardada y no se puede cambiar.');
  const creada = Date.now();
  hoja.appendRow([persona.slug, persona.nombre, escanos.vox, escanos.pp, escanos.psoe, escanos.frente, creada, new Date(creada)]);
  return { ok: true, slug: persona.slug, nombre: persona.nombre };
}

function borrar_(slug) {
  const hoja = hojaPorras_();
  const fila = filaDe_(hoja, slug);
  if (fila > 0) hoja.deleteRow(fila);
}

function estado_() {
  const filas = hojaPorras_().getDataRange().getValues();
  const guardadas = {};
  for (let i = 1; i < filas.length; i++) {
    const f = filas[i];
    if (!f[0]) continue;
    guardadas[String(f[0])] = {
      escanos: { vox: Number(f[2]) || 0, pp: Number(f[3]) || 0, psoe: Number(f[4]) || 0, frente: Number(f[5]) || 0 },
      creada: Number(f[6]) || 0,
    };
  }
  claveOrganizador_(); // deja la clave escrita en la hoja la primera vez
  const resultado = propiedades_().getProperty('resultado');
  const ahora = Date.now();
  return {
    ok: true,
    ahora: ahora,
    cierre: CIERRE,
    cerrada: ahora >= CIERRE,
    personas: PERSONAS.map(function (p) {
      return { slug: p.slug, nombre: p.nombre, porra: guardadas[p.slug] || null };
    }),
    resultado: resultado ? JSON.parse(resultado) : null,
  };
}

/* ---------- Utilidades ---------- */

function leerEscanos_(entrada, exigirAlguno) {
  const escanos = {};
  let suma = 0;
  for (let i = 0; i < PARTIDOS.length; i++) {
    const n = entrada ? entrada[PARTIDOS[i]] : null;
    if (typeof n !== 'number' || Math.floor(n) !== n || n < 0 || n > TOTAL) {
      throw aviso_('Los escaños tienen que ser números enteros entre 0 y 350.');
    }
    escanos[PARTIDOS[i]] = n;
    suma += n;
  }
  if (suma > TOTAL) throw aviso_('Has repartido ' + suma + ' escaños y solo hay ' + TOTAL + '.');
  if (exigirAlguno && suma === 0) throw aviso_('Reparte algún escaño antes de guardar.');
  return escanos;
}

function hojaPorras_() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(HOJA_PORRAS);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA_PORRAS);
    hoja.appendRow(['id', 'Nombre', 'Vox', 'PP', 'PSOE', 'Frente Amplio', 'Guardada (ms)', 'Guardada']);
  }
  return hoja;
}

function filaDe_(hoja, slug) {
  const filas = hoja.getDataRange().getValues();
  for (let i = 1; i < filas.length; i++) {
    if (String(filas[i][0]) === slug) return i + 1;
  }
  return 0;
}

function propiedades_() {
  return PropertiesService.getScriptProperties();
}

function claveOrganizador_() {
  const props = propiedades_();
  let clave = props.getProperty('clave');
  if (!clave) {
    clave = Utilities.getUuid().replace(/-/g, '').slice(0, 12);
    props.setProperty('clave', clave);
    const libro = SpreadsheetApp.getActiveSpreadsheet();
    const hoja = libro.getSheetByName(HOJA_ORGANIZADOR) || libro.insertSheet(HOJA_ORGANIZADOR);
    hoja.appendRow(['Clave de organizador (no la compartas)', clave]);
  }
  return clave;
}

function exigirClave_(c) {
  if (!c.clave || String(c.clave) !== claveOrganizador_()) throw aviso_('La clave de organizador no es correcta.');
}

function aviso_(texto) {
  const e = new Error(texto);
  e.aviso = true;
  return e;
}

function salida_(datos) {
  return ContentService.createTextOutput(JSON.stringify(datos)).setMimeType(ContentService.MimeType.JSON);
}
