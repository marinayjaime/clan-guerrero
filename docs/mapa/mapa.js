// «Ver votos en España»: mapa del partido más votado en cada municipio.
// Datos: escrutinio provisional del Ministerio del Interior (votos.json). Contornos: IGN, vía es-atlas (espana.json).
// Se dibuja en un lienzo, con un trazado por familia de partidos, para que vaya fluido en el móvil.
(function () {
  'use strict';

  const ANCHO = 1000, ALTO = 780;            // medidas del mapa ya proyectado
  const ZOOM_MAX = 40;
  // Un color por familia de partidos; las candidaturas regionales (PSC, PSN, UPN-PP…) van con su familia.
  const FAMILIAS = {
    'PP': ['PP', '#1f8ad6'], 'UPN-PP': ['PP', '#1f8ad6'],
    'PSOE': ['PSOE', '#e1232b'],
    'VOX': ['Vox', '#5cb531'],
    'FA': ['Frente Amplio', '#f2661d'],
    'ERC': ['ERC', '#f2b632'],
    'JxCat': ['Junts', '#19b8ad'],
    'EH BILDU': ['EH Bildu', '#c3d86a'],
    'EAJ-PNV': ['PNV', '#2f7d57'],
    'BNG': ['BNG', '#7fb7e6'],
    'CCa-1ºCAN': ['Coalición Canaria', '#e8d44d'],
    'COMPROMIS-EUPV-PODEM-ERPV': ['Compromís', '#e58fb0'],
  };
  const OTROS = ['Otros', '#9aa0b5'];
  const SIN_DATOS = '#d5d8e3';

  const num = (n) => n.toLocaleString('es-ES');
  const pct = (n) => n.toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' %';
  const llano = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const titulo = (t) => t.toLowerCase().replace(/(^|[\s\-/'(])(\p{L})/gu, (_, a, b) => a + b.toUpperCase());
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  window.abrirMapaVotos = async function abrirMapaVotos(base) {
    const [topo, datos] = await Promise.all([
      fetch(base + 'espana.json').then((r) => { if (!r.ok) throw new Error('mapa'); return r.json(); }),
      fetch(base + 'votos.json').then((r) => { if (!r.ok) throw new Error('votos'); return r.json(); }),
    ]);
    const familiaDe = (codigo) => FAMILIAS[datos.partidos[codigo]?.[1]] ?? OTROS;

    /* ---------- Geometría ---------- */
    const formas = [];                         // { id, anillos, caja:[x0,y0,x1,y1] }
    const porId = new Map();
    const lotes = new Map();                   // color → Path2D con todos los municipios de ese color
    const recuento = new Map();                // nombre de familia → nº de municipios que gana
    for (const g of topojson.feature(topo, topo.objects.m).features) {
      if (!g.geometry) continue;
      const poligonos = g.geometry.type === 'Polygon' ? [g.geometry.coordinates] : g.geometry.coordinates;
      const anillos = [];
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const pol of poligonos) for (const anillo of pol) {
        anillos.push(anillo);
        for (const [x, y] of anillo) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      const m = datos.municipios[g.id];
      const ganador = m && m[4].length ? familiaDe(m[4][0][0]) : null;
      const color = ganador ? ganador[1] : SIN_DATOS;
      if (ganador) recuento.set(ganador[0], (recuento.get(ganador[0]) || 0) + 1);
      let lote = lotes.get(color);
      if (!lote) lotes.set(color, (lote = new Path2D()));
      for (const anillo of anillos) {
        lote.moveTo(anillo[0][0], anillo[0][1]);
        for (let i = 1; i < anillo.length; i++) lote.lineTo(anillo[i][0], anillo[i][1]);
        lote.closePath();
      }
      const forma = { id: g.id, anillos, caja: [x0, y0, x1, y1] };
      formas.push(forma);
      porId.set(g.id, forma);
    }
    const bordeProvincias = new Path2D();
    for (const linea of topojson.mesh(topo, topo.objects.p).coordinates) {
      bordeProvincias.moveTo(linea[0][0], linea[0][1]);
      for (let i = 1; i < linea.length; i++) bordeProvincias.lineTo(linea[i][0], linea[i][1]);
    }
    const marcoCanarias = new Path2D();
    for (const linea of topo.canarias || []) {
      marcoCanarias.moveTo(linea[0][0], linea[0][1]);
      for (let i = 1; i < linea.length; i++) marcoCanarias.lineTo(linea[i][0], linea[i][1]);
    }

    // Rejilla para saber rápido qué municipio hay bajo el dedo.
    const COLS = 50, FILAS = 39, celda = ANCHO / COLS;
    const rejilla = Array.from({ length: COLS * FILAS }, () => []);
    formas.forEach((f, i) => {
      const c0 = Math.max(0, Math.floor(f.caja[0] / celda)), c1 = Math.min(COLS - 1, Math.floor(f.caja[2] / celda));
      const r0 = Math.max(0, Math.floor(f.caja[1] / celda)), r1 = Math.min(FILAS - 1, Math.floor(f.caja[3] / celda));
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) rejilla[r * COLS + c].push(i);
    });
    function dentro(f, x, y) {
      let d = false;
      for (const a of f.anillos) {
        for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
          const xi = a[i][0], yi = a[i][1], xj = a[j][0], yj = a[j][1];
          if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) d = !d;
        }
      }
      return d;
    }
    function municipioEn(x, y) {
      if (x < 0 || y < 0 || x >= ANCHO || y >= ALTO) return null;
      for (const i of rejilla[Math.floor(y / celda) * COLS + Math.floor(x / celda)]) {
        const f = formas[i];
        if (x >= f.caja[0] && x <= f.caja[2] && y >= f.caja[1] && y <= f.caja[3] && dentro(f, x, y)) return f;
      }
      return null;
    }

    /* ---------- Lienzo y vista ---------- */
    const lienzo = document.getElementById('mapa-canvas');
    const ctx = lienzo.getContext('2d');
    const vista = { k: 1, x: 0, y: 0 };        // escala y desplazamiento, en píxeles de pantalla
    let anchoCss = 0, altoCss = 0, s0 = 1, elegido = null, pendiente = 0;
    const tono = (v, porDefecto) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || porDefecto;

    function medir() {
      const r = lienzo.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      anchoCss = r.width; altoCss = r.width * (ALTO / ANCHO); s0 = anchoCss / ANCHO;
      lienzo.width = Math.round(anchoCss * dpr); lienzo.height = Math.round(altoCss * dpr);
      lienzo.dataset.dpr = dpr;
      acotar(); pedirDibujo();
    }
    function acotar() {
      vista.k = Math.min(ZOOM_MAX, Math.max(1, vista.k));
      vista.x = Math.min(0, Math.max(anchoCss - anchoCss * vista.k, vista.x));
      vista.y = Math.min(0, Math.max(altoCss - altoCss * vista.k, vista.y));
      // Sin ampliar, un dedo desliza la página; ampliado, mueve el mapa.
      lienzo.style.touchAction = vista.k > 1.01 ? 'none' : 'pan-y';
    }
    function pedirDibujo() { if (!pendiente) pendiente = requestAnimationFrame(dibujar); }
    function dibujar() {
      pendiente = 0;
      const dpr = Number(lienzo.dataset.dpr) || 1, e = s0 * vista.k;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = tono('--hueco', '#f4f5fa');
      ctx.fillRect(0, 0, lienzo.width, lienzo.height);
      ctx.setTransform(dpr * e, 0, 0, dpr * e, dpr * vista.x, dpr * vista.y);
      for (const [color, lote] of lotes) { ctx.fillStyle = color; ctx.fill(lote, 'evenodd'); }
      ctx.lineJoin = 'round';
      if (vista.k >= 2.5) {                      // límites municipales, solo al acercarse
        ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 0.5 / e;
        for (const lote of lotes.values()) ctx.stroke(lote);
      }
      ctx.strokeStyle = 'rgba(23,26,58,0.75)'; ctx.lineWidth = 0.8 / e; ctx.stroke(bordeProvincias);
      ctx.strokeStyle = tono('--suave', '#5a5f85'); ctx.lineWidth = 1 / e; ctx.stroke(marcoCanarias);
      if (elegido) {
        const p = new Path2D();
        for (const a of elegido.anillos) { p.moveTo(a[0][0], a[0][1]); for (let i = 1; i < a.length; i++) p.lineTo(a[i][0], a[i][1]); p.closePath(); }
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4.5 / e; ctx.stroke(p);
        ctx.strokeStyle = '#171a3a'; ctx.lineWidth = 2 / e; ctx.stroke(p);
      }
    }
    function ampliar(factor, cx, cy) {         // (cx, cy): punto de la pantalla que se queda quieto
      const k = Math.min(ZOOM_MAX, Math.max(1, vista.k * factor)), f = k / vista.k;
      vista.x = cx - (cx - vista.x) * f; vista.y = cy - (cy - vista.y) * f; vista.k = k;
      acotar(); pedirDibujo();
    }
    function irA(f) {
      const ancho = Math.max(f.caja[2] - f.caja[0], 6), alto = Math.max(f.caja[3] - f.caja[1], 6);
      vista.k = Math.min(18, Math.max(2.5, 0.28 * Math.min(ANCHO / ancho, ALTO / alto)));
      vista.x = anchoCss / 2 - ((f.caja[0] + f.caja[2]) / 2) * s0 * vista.k;
      vista.y = altoCss / 2 - ((f.caja[1] + f.caja[3]) / 2) * s0 * vista.k;
      acotar(); pedirDibujo();
    }

    /* ---------- Gestos ---------- */
    const dedos = new Map();
    let arrastre = null, pellizco = null;
    const local = (ev) => { const r = lienzo.getBoundingClientRect(); return [ev.clientX - r.left, ev.clientY - r.top]; };
    lienzo.addEventListener('pointerdown', (ev) => {
      dedos.set(ev.pointerId, local(ev));
      try { lienzo.setPointerCapture(ev.pointerId); } catch {}
      if (dedos.size === 1) arrastre = { inicio: local(ev), vx: vista.x, vy: vista.y, movido: false };
      if (dedos.size === 2) {
        const [a, b] = [...dedos.values()];
        pellizco = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: vista.k };
        arrastre = null;
      }
    });
    lienzo.addEventListener('pointermove', (ev) => {
      if (!dedos.has(ev.pointerId)) return;
      dedos.set(ev.pointerId, local(ev));
      if (dedos.size === 2 && pellizco) {
        const [a, b] = [...dedos.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (pellizco.d > 0) ampliar((pellizco.k * (d / pellizco.d)) / vista.k, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
      } else if (arrastre) {
        const [x, y] = local(ev);
        if (Math.hypot(x - arrastre.inicio[0], y - arrastre.inicio[1]) > 6) arrastre.movido = true;
        if (arrastre.movido && vista.k > 1.01) {
          vista.x = arrastre.vx + (x - arrastre.inicio[0]); vista.y = arrastre.vy + (y - arrastre.inicio[1]);
          acotar(); pedirDibujo();
        }
      }
    });
    function soltar(ev, cancelado) {
      if (!dedos.has(ev.pointerId)) return;
      const era = arrastre;
      dedos.delete(ev.pointerId);
      if (dedos.size < 2) pellizco = null;
      if (dedos.size === 0) {
        arrastre = null;
        if (era && !era.movido && !cancelado) {  // toque sin arrastrar: elegir municipio
          const [x, y] = local(ev);
          elegir(municipioEn((x - vista.x) / (s0 * vista.k), (y - vista.y) / (s0 * vista.k)));
        }
      }
    }
    lienzo.addEventListener('pointerup', (ev) => soltar(ev, false));
    lienzo.addEventListener('pointercancel', (ev) => soltar(ev, true));
    lienzo.addEventListener('wheel', (ev) => { ev.preventDefault(); const [x, y] = local(ev); ampliar(ev.deltaY < 0 ? 1.25 : 0.8, x, y); }, { passive: false });
    document.getElementById('mapa-mas').addEventListener('click', () => ampliar(1.8, anchoCss / 2, altoCss / 2));
    document.getElementById('mapa-menos').addEventListener('click', () => ampliar(1 / 1.8, anchoCss / 2, altoCss / 2));
    document.getElementById('mapa-entero').addEventListener('click', () => { vista.k = 1; vista.x = vista.y = 0; acotar(); pedirDibujo(); });

    /* ---------- Ficha del municipio ---------- */
    const ficha = document.getElementById('mapa-ficha');
    const provinciaDe = (id) => titulo(datos.provincias[id.slice(0, 2)] || '');
    function elegir(f) {
      elegido = f; pedirDibujo();
      ficha.replaceChildren();
      if (!f) { ficha.append(el('p', 'sub', 'Toca un municipio en el mapa o búscalo por su nombre para ver sus votos.')); return; }
      const m = datos.municipios[f.id];
      if (!m) { ficha.append(el('p', 'sub', 'No hay datos de votos para esta zona del mapa.')); return; }
      const [nombre, censo, validos, participacion, votos] = m;
      const prov = provinciaDe(f.id);
      ficha.append(el('h3', '', prov && llano(prov) !== llano(nombre) ? `${nombre} (${prov})` : nombre));
      ficha.append(el('p', 'sub', `${participacion != null ? 'Participación del ' + pct(participacion) + ' · ' : ''}${num(validos)} votos válidos · censo de ${num(censo)}`));
      if (!votos.length) { ficha.append(el('p', 'sub', 'Sin votos escrutados.')); return; }
      const lista = el('ul', 'mapa-votos');
      const tope = votos[0][1] || 1;
      for (const [codigo, n] of votos) {
        const fam = familiaDe(codigo);
        const li = el('li');
        const pista = el('div', 'reparto__pista');
        const relleno = el('i');
        relleno.style.width = (n / tope) * 100 + '%';
        relleno.style.background = fam[1];
        pista.append(relleno);
        const cifras = el('span', 'mapa-votos__n');
        cifras.append(el('b', '', validos ? pct((n / validos) * 100) : ''), el('small', '', num(n)));
        li.append(el('span', 'mapa-votos__quien', datos.partidos[codigo]?.[0] || codigo), pista, cifras);
        lista.append(li);
      }
      ficha.append(lista);
    }

    /* ---------- Buscador ---------- */
    const indice = Object.entries(datos.municipios).filter(([id]) => porId.has(id)).map(([id, m]) => [llano(m[0]), id, m[0]]);
    const caja = document.getElementById('mapa-buscar');
    const sugerencias = document.getElementById('mapa-sugerencias');
    caja.addEventListener('input', () => {
      const q = llano(caja.value.trim());
      sugerencias.replaceChildren();
      if (q.length < 2) { sugerencias.hidden = true; return; }
      const empiezan = [], contienen = [];
      for (const fila of indice) {
        if (fila[0].startsWith(q)) empiezan.push(fila); else if (fila[0].includes(q)) contienen.push(fila);
        if (empiezan.length >= 8) break;
      }
      const orden = (a, b) => (datos.municipios[b[1]][1] || 0) - (datos.municipios[a[1]][1] || 0);   // primero los más poblados
      const hallados = [...empiezan.sort(orden), ...contienen.sort(orden)].slice(0, 8);
      if (!hallados.length) { sugerencias.append(el('li', 'sub', 'No hay ningún municipio con ese nombre.')); sugerencias.hidden = false; return; }
      for (const [, id, nombre] of hallados) {
        const li = el('li');
        const b = el('button', 'mapa-sugerencia', `${nombre} (${provinciaDe(id)})`);
        b.type = 'button';
        b.addEventListener('click', () => {
          const f = porId.get(id);
          caja.value = nombre; sugerencias.hidden = true;
          irA(f); elegir(f);
          lienzo.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
        });
        li.append(b);
        sugerencias.append(li);
      }
      sugerencias.hidden = false;
    });

    /* ---------- Leyenda ---------- */
    const leyenda = document.getElementById('mapa-leyenda');
    const colorDe = new Map([...Object.values(FAMILIAS), OTROS].map(([n, c]) => [n, c]));
    for (const [nombre, n] of [...recuento].sort((a, b) => b[1] - a[1])) {
      const li = el('li');
      const muestra = el('i');
      muestra.style.background = colorDe.get(nombre);
      li.append(muestra, document.createTextNode(`${nombre} `), el('small', '', num(n)));
      leyenda.append(li);
    }

    elegir(null);
    medir();
    new ResizeObserver(medir).observe(lienzo);
    matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', pedirDibujo);
    return { elegir: (id) => { const f = porId.get(id); if (f) { irA(f); elegir(f); } return !!f; }, municipios: formas.length };
  };
})();
