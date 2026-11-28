// CLAN GUERRERO · Porra 29N
// Servidor de la porra. La página (GitHub Pages) solo pinta; aquí se decide:
//  - cada persona del clan tiene un único campo,
//  - una porra guardada ya no se puede modificar,
//  - no se admiten porras cuando cierran los colegios.

const CIERRE = Date.parse('2026-11-29T19:00:00Z'); // domingo 29N, 20:00 hora peninsular
const PARTIDOS = ['vox', 'pp', 'psoe', 'frente']; // solo se apuesta por estos cuatro
const TOTAL = 350;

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

// Desde dónde se puede llamar a la porra: la página publicada y las pruebas en local.
const ORIGENES = [/^https:\/\/marinayjaime\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];

function cors(request) {
  const origen = request.headers.get('origin');
  if (!origen || !ORIGENES.some((r) => r.test(origen))) return {};
  return {
    'access-control-allow-origin': origen,
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, x-clave',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
const fallo = (status, error) => json({ error }, status);

class Invalido extends Error {}

function leerApuesta(body) {
  if (!body || typeof body !== 'object') throw new Invalido('Faltan los datos de la porra.');
  const escanos = {};
  let suma = 0;
  for (const id of PARTIDOS) {
    const n = body.escanos?.[id];
    if (!Number.isInteger(n) || n < 0 || n > TOTAL) {
      throw new Invalido('Los escaños tienen que ser números enteros entre 0 y 350.');
    }
    escanos[id] = n;
    suma += n;
  }
  if (suma > TOTAL) throw new Invalido(`Has repartido ${suma} escaños y solo hay ${TOTAL}.`);
  const p = body.participacion;
  if (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100) {
    throw new Invalido('La participación tiene que ser un porcentaje entre 0 y 100.');
  }
  return { escanos, participacion: Math.round(p * 10) / 10 };
}

async function leerJson(request) {
  const texto = await request.text();
  if (texto.length > 4000) throw new Invalido('Demasiados datos.');
  try {
    return JSON.parse(texto);
  } catch {
    throw new Invalido('Los datos no se han podido leer.');
  }
}

async function esOrganizador(request, env) {
  const clave = request.headers.get('x-clave') || '';
  if (!env.ADMIN_KEY || !clave) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(clave)),
    crypto.subtle.digest('SHA-256', enc.encode(env.ADMIN_KEY)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let distinto = 0;
  for (let i = 0; i < x.length; i++) distinto |= x[i] ^ y[i];
  return distinto === 0;
}

let esquemaListo = false;
async function esquema(db) {
  if (esquemaListo) return;
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS porras (slug TEXT PRIMARY KEY, datos TEXT NOT NULL, creada INTEGER NOT NULL)'),
    db.prepare('CREATE TABLE IF NOT EXISTS ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL)'),
  ]);
  esquemaListo = true;
}

async function estado(env) {
  const [porras, resultado] = await env.DB.batch([
    env.DB.prepare('SELECT slug, datos, creada FROM porras'),
    env.DB.prepare("SELECT valor FROM ajustes WHERE clave = 'resultado'"),
  ]);
  const guardadas = new Map(porras.results.map((f) => [f.slug, { creada: f.creada, ...JSON.parse(f.datos) }]));
  const ahora = Date.now();
  return json({
    ahora,
    cierre: CIERRE,
    cerrada: ahora >= CIERRE,
    personas: PERSONAS.map((p) => ({ ...p, porra: guardadas.get(p.slug) ?? null })),
    resultado: resultado.results[0] ? JSON.parse(resultado.results[0].valor) : null,
  });
}

async function crearPorra(request, env) {
  if (Date.now() >= CIERRE) return fallo(403, 'La porra se cerró el domingo a las 20:00. Ya no se admiten apuestas.');
  const body = await leerJson(request);
  const persona = PERSONAS.find((p) => p.slug === body?.quien);
  if (!persona) throw new Invalido('Elige primero quién eres.');
  const apuesta = leerApuesta(body);

  // Escritura única: si esa persona ya tiene porra, no se toca.
  const creada = Date.now();
  const res = await env.DB.prepare(
    'INSERT INTO porras (slug, datos, creada) VALUES (?, ?, ?) ON CONFLICT(slug) DO NOTHING',
  )
    .bind(persona.slug, JSON.stringify(apuesta), creada)
    .run();
  if (res.meta.changes !== 1) {
    return fallo(409, `La porra de ${persona.nombre} ya está guardada y no se puede cambiar.`);
  }
  return json({ ...persona, porra: { creada, ...apuesta } }, 201);
}

async function api(request, env, url) {
  const ruta = url.pathname;
  const metodo = request.method;

  if (ruta === '/api/estado' && metodo === 'GET') return estado(env);
  if (ruta === '/api/porras' && metodo === 'POST') return crearPorra(request, env);

  if (ruta.startsWith('/api/organizador/')) {
    if (!(await esOrganizador(request, env))) return fallo(401, 'La clave de organizador no es correcta.');

    if (ruta === '/api/organizador/comprobar' && metodo === 'POST') return json({ ok: true });

    if (ruta === '/api/organizador/resultado' && metodo === 'PUT') {
      const apuesta = leerApuesta(await leerJson(request));
      const valor = JSON.stringify({ ...apuesta, publicado: Date.now() });
      await env.DB.prepare(
        "INSERT INTO ajustes (clave, valor) VALUES ('resultado', ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor",
      )
        .bind(valor)
        .run();
      return json({ ok: true });
    }
    if (ruta === '/api/organizador/resultado' && metodo === 'DELETE') {
      await env.DB.prepare("DELETE FROM ajustes WHERE clave = 'resultado'").run();
      return json({ ok: true });
    }
    const borrar = ruta.match(/^\/api\/organizador\/porras\/([a-z0-9-]{1,40})$/);
    if (borrar && metodo === 'DELETE') {
      await env.DB.prepare('DELETE FROM porras WHERE slug = ?').bind(borrar[1]).run();
      return json({ ok: true });
    }
  }
  return fallo(404, 'No encontrado.');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return new Response('No encontrado', { status: 404 });
    const cabeceras = cors(request);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cabeceras });

    let respuesta;
    try {
      await esquema(env.DB);
      respuesta = await api(request, env, url);
    } catch (e) {
      if (e instanceof Invalido) respuesta = fallo(400, e.message);
      else {
        console.error(e);
        respuesta = fallo(500, 'Algo ha fallado en el servidor. Prueba otra vez en un momento.');
      }
    }
    for (const [k, v] of Object.entries(cabeceras)) respuesta.headers.set(k, v);
    return respuesta;
  },
};
