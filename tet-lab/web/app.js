// Página de tet-lab: sin dependencias y sin compilar. Todo lo que calcula algo está en Python
// (almacen.py, capturas.py, config_tet.py, lsl.py, marcadores.py); aquí solo se pinta y se llama
// a la API.
'use strict';

const $ = (id) => document.getElementById(id);
const crear = (tag, props = {}, hijos = []) => {
  const el = Object.assign(document.createElement(tag), props);
  for (const h of [].concat(hijos)) el.append(h);
  return el;
};
const reloj = (s) => {
  const x = Math.max(0, Math.floor(s || 0));
  return `${Math.floor(x / 60)}:${String(x % 60).padStart(2, '0')}`;
};
const pesos = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1000)} kB`);

/** Lo último que respondió el servidor. */
let estado = { ajustes: {}, participantes: [], dimensiones: [], capturas: [], avisos: [], grabacion: { hay: false } };
/** Captura elegida en la tabla (la del panel de abajo). */
let elegida = null;
/** Marcadores que se están editando. */
let marcadores = [];
/** Ruta del último archivo de configuración escrito. */
let rutaArchivo = '';
/** Temporizadores de los dos sondeos: los streams y la grabación. */
let tStreams = null;
let tGrabacion = null;

// ---------------------------------------------------------------------------------------------
// API

async function api(ruta, cuerpo) {
  const r = await fetch(ruta, {
    method: cuerpo === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
  });
  const datos = await r.json().catch(() => ({ error: 'El servidor no respondió con JSON.' }));
  if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
  return datos;
}

function decir(texto, clase = '') {
  const el = $('estado');
  el.textContent = texto;
  el.className = clase ? `estado ${clase}` : 'estado';
}

function listaAvisos(ul, mensajes, clasePorDefecto = '') {
  ul.replaceChildren(...mensajes.map((m) => crear('li', { textContent: m, className: clasePorDefecto })));
  ul.hidden = mensajes.length === 0;
}

async function cargar(datos) {
  estado = datos || (await api('/api/datos'));
  listaAvisos($('avisos'), estado.avisos || []);
  pintarAjustes();
  pintarParticipantes();
  pintarDimensiones();
  pintarCaptura();
  pintarCapturas();
  pintarGrabacion(estado.grabacion);
}

// ---------------------------------------------------------------------------------------------
// Pestañas

for (const b of $('pestanas').querySelectorAll('button')) {
  b.addEventListener('click', () => {
    for (const otro of $('pestanas').querySelectorAll('button')) otro.classList.toggle('activa', otro === b);
    for (const s of document.querySelectorAll('main > section')) s.hidden = s.id !== `ver-${b.dataset.ver}`;
    sondearStreams(b.dataset.ver === 'captura');
  });
}

// ---------------------------------------------------------------------------------------------
// Ajustes

function pintarAjustes() {
  const a = estado.ajustes || {};
  $('a-study-root').value = a.study_root || '';
  $('a-labrecorder').value = a.labrecorder_cli || '';
  $('a-serie').value = a.tablet_serie || '';
  $('a-destino').value = a.tablet_destino || '';
  $('a-task').value = a.task || '';
  $('a-rutas').textContent = estado.sourcedata
    ? `Las capturas van en ${estado.sourcedata} · participants.tsv en ${estado.raiz_bids}`
    : 'Sin Study Root no se pueden preparar capturas.';
}

$('a-guardar').addEventListener('click', async () => {
  try {
    await cargar(
      await api('/api/ajustes', {
        ajustes: {
          study_root: $('a-study-root').value,
          labrecorder_cli: $('a-labrecorder').value,
          tablet_serie: $('a-serie').value,
          tablet_destino: $('a-destino').value,
          task: $('a-task').value,
        },
      }),
    );
    decir('Ajustes guardados.', 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// Participantes

function pintarParticipantes() {
  const tbody = $('t-participantes').querySelector('tbody');
  tbody.replaceChildren(
    ...estado.participantes.map((p) => {
      const tr = crear('tr', { className: p.archivado ? 'archivado' : '' });
      for (const v of [p.codigo, p.bids, p.condicion, p.orden, p.awareness, p.edad, p.notas]) {
        tr.append(crear('td', { textContent: v || '' }));
      }
      const td = crear('td');
      td.append(
        crear('button', { type: 'button', className: 'btn chico', textContent: 'Editar', onclick: () => editar(p) }),
      );
      tr.append(td);
      return tr;
    }),
  );

  // El selector de la captura solo muestra a los que siguen activos.
  const sel = $('c-participante');
  const antes = sel.value;
  sel.replaceChildren(
    ...estado.participantes
      .filter((p) => !p.archivado)
      .map((p) => crear('option', { value: p.codigo, textContent: `${p.codigo} · ${p.bids}` })),
  );
  if (antes && sel.querySelector(`option[value="${CSS.escape(antes)}"]`)) sel.value = antes;
}

function editar(p) {
  $('p-titulo').textContent = `Participante ${p.codigo}`;
  $('p-codigo').value = p.codigo || '';
  $('p-bids').value = p.bids || '';
  $('p-condicion').value = p.condicion || 'RM';
  $('p-orden').value = p.orden || 'n/a';
  $('p-awareness').value = p.awareness || 'n/a';
  $('p-edad').value = p.edad || '';
  $('p-nacimiento').value = p.nacimiento || '';
  $('p-notas').value = p.notas || '';
  $('p-archivado').checked = !!p.archivado;
}

$('p-limpiar').addEventListener('click', () => {
  editar({ condicion: 'RM', orden: 'n/a', awareness: 'n/a' });
  $('p-titulo').textContent = 'Nuevo participante';
});

$('p-guardar').addEventListener('click', async () => {
  try {
    const datos = await api('/api/participante', {
      participante: {
        codigo: $('p-codigo').value,
        bids: $('p-bids').value,
        condicion: $('p-condicion').value,
        orden: $('p-orden').value,
        awareness: $('p-awareness').value,
        edad: $('p-edad').value,
        nacimiento: $('p-nacimiento').value,
        notas: $('p-notas').value,
        archivado: $('p-archivado').checked,
      },
    });
    await cargar(datos);
    editar(datos.participante);
    decir(`Participante ${datos.participante.codigo} guardado (${datos.participante.bids}).`, 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// Dimensiones

const CAMPOS_DIM = ['nombre', 'pregunta', 'etiquetaInferior', 'etiquetaSuperior'];

function filaDimension(d = {}) {
  const tr = crear('tr');
  for (const campo of CAMPOS_DIM) {
    const input = crear('input', { type: 'text', value: d[campo] || '' });
    input.dataset.campo = campo;
    tr.append(crear('td', {}, input));
  }
  tr.append(
    crear('td', {}, crear('button', {
      type: 'button', className: 'btn chico', textContent: 'Quitar', onclick: () => tr.remove(),
    })),
  );
  return tr;
}

function pintarDimensiones() {
  $('t-dimensiones').querySelector('tbody').replaceChildren(...estado.dimensiones.map(filaDimension));
  pintarChips();
}

$('d-agregar').addEventListener('click', () => {
  $('t-dimensiones').querySelector('tbody').append(filaDimension());
});

$('d-guardar').addEventListener('click', async () => {
  const filas = [...$('t-dimensiones').querySelectorAll('tbody tr')].map((tr) => {
    const d = {};
    for (const input of tr.querySelectorAll('input')) d[input.dataset.campo] = input.value;
    return d;
  });
  try {
    await cargar(await api('/api/dimensiones', { dimensiones: filas }));
    decir(`${estado.dimensiones.length} dimensiones guardadas.`, 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// Nueva captura

function pintarChips() {
  const caja = $('c-dimensiones');
  const elegidas = new Set(dimensionesElegidas().map((d) => d.nombre));
  caja.replaceChildren(
    ...estado.dimensiones.map((d) => {
      const input = crear('input', { type: 'checkbox', checked: elegidas.size ? elegidas.has(d.nombre) : true });
      input.dataset.nombre = d.nombre;
      input.addEventListener('change', vistaPrevia);
      return crear('label', { title: d.pregunta }, [input, d.nombre]);
    }),
  );
}

function dimensionesElegidas() {
  const marcadas = [...$('c-dimensiones').querySelectorAll('input:checked')].map((i) => i.dataset.nombre);
  return estado.dimensiones.filter((d) => marcadas.includes(d.nombre));
}

function datosCaptura() {
  const p = estado.participantes.find((x) => x.codigo === $('c-participante').value) || {};
  return {
    participante: $('c-participante').value,
    condicion: p.condicion || 'RM',
    sub: p.bids || '',
    ses: $('c-ses').value,
    run: $('c-run').value,
    acq: $('c-acq').value,
    modalidad: $('c-modalidad').value,
    dimensiones: dimensionesElegidas(),
    practica: $('c-practica').checked,
    orden_aleatorio: $('c-aleatorio').checked,
  };
}

async function vistaPrevia() {
  const datos = datosCaptura();
  if (!datos.sub) {
    $('c-previa').textContent = 'Elige un participante (o créalo en la pestaña Participantes).';
    return;
  }
  try {
    const v = await api('/api/captura/vista', datos);
    $('c-previa').replaceChildren(
      `${v.relativa}/\n${v.archivo}`,
      ...(v.errores || []).map((m) => crear('span', { className: 'mal', textContent: m })),
    );
    $('c-crear').disabled = (v.errores || []).length > 0;
  } catch (e) {
    $('c-previa').textContent = e.message;
  }
}

for (const id of ['c-participante', 'c-ses', 'c-run', 'c-acq', 'c-modalidad', 'c-practica', 'c-aleatorio']) {
  $(id).addEventListener('change', vistaPrevia);
  $(id).addEventListener('input', vistaPrevia);
}

$('c-modalidad').addEventListener('change', () => pintarStreams(null));

function pintarCaptura() {
  pintarChips();
  vistaPrevia();
}

$('c-participante').addEventListener('change', async () => {
  // Cada participante tiene su propia cuenta de pasadas.
  const v = await api('/api/captura/vista', datosCaptura()).catch(() => null);
  if (v && v.run_libre) $('c-run').value = v.run_libre;
  vistaPrevia();
});

$('c-crear').addEventListener('click', async () => {
  try {
    const c = await api('/api/captura/crear', datosCaptura());
    await cargar();
    decir(`Carpeta lista: ${c.carpeta}`, 'ok');
    abrirPanel(c);
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// Streams que se ven ahora (SPEC-tet-lab §5.3)

let ultimosStreams = null;

function pintarStreams(r) {
  if (r) ultimosStreams = r;
  const datos = ultimosStreams;
  const caja = $('s-lista');
  if (!datos) {
    caja.replaceChildren(crear('span', { className: 'pista', textContent: 'Buscando…' }));
    return;
  }
  if (datos.error) {
    caja.replaceChildren(crear('span', { className: 'pista mal', textContent: datos.error }));
    return;
  }
  const trozos = (datos.esperados || []).map((e) =>
    crear('span', {
      className: `chip ${e.hay ? 'bien' : 'mal'}`,
      textContent: `${e.hay ? '✓' : '✗'} ${e.etiqueta}`,
    }),
  );
  for (const s of datos.streams || []) {
    trozos.push(crear('span', {
      className: 'chip',
      textContent: `${s.nombre} · ${s.tipo || 'sin tipo'} · ${s.canales} canal(es)`,
      title: `${s.ritmo} Hz · ${s.equipo}`,
    }));
  }
  if (trozos.length === 0) trozos.push(crear('span', { className: 'pista', textContent: 'No se ve ningún stream.' }));
  caja.replaceChildren(...trozos);
}

async function verStreams() {
  try {
    pintarStreams(await api('/api/lsl/streams', { modalidad: $('c-modalidad').value, espera: 0.4 }));
    $('s-cuando').textContent = `· ${new Date().toLocaleTimeString('es-CO')}`;
  } catch (e) {
    pintarStreams({ error: e.message });
  }
}

function sondearStreams(encender) {
  if (tStreams) clearInterval(tStreams);
  tStreams = null;
  if (!encender) return;
  verStreams();
  tStreams = setInterval(verStreams, 2000);
}

// ---------------------------------------------------------------------------------------------
// Capturas

function pintarCapturas() {
  const tbody = $('t-capturas').querySelector('tbody');
  tbody.replaceChildren(
    ...estado.capturas.map((c) => {
      const tr = crear('tr', { className: elegida && elegida.carpeta === c.carpeta ? 'elegida' : '' });
      for (const v of [c.nombre, c.participante, (c.dimensiones || []).map((d) => d.nombre).join(', '),
                       c.tiene_xdf ? 'sí' : 'todavía no']) {
        tr.append(crear('td', { textContent: v }));
      }
      tr.append(
        crear('td', {}, crear('button', {
          type: 'button', className: 'btn chico', textContent: 'Abrir', onclick: () => abrirPanel(c),
        })),
      );
      return tr;
    }),
  );
  $('sin-capturas').hidden = estado.capturas.length > 0;
  $('t-capturas').hidden = estado.capturas.length === 0;
}

function abrirPanel(c) {
  elegida = c;
  rutaArchivo = '';
  marcadores = [];
  $('panel-captura').hidden = false;
  $('pc-nombre').textContent = c.nombre;
  $('pc-carpeta').textContent = c.carpeta;
  $('tet-inicio-lsl').value = c.inicio_lsl_s ?? '';
  $('tet-fin-lsl').value = c.fin_lsl_s ?? '';
  const dur = c.inicio_lsl_s != null && c.fin_lsl_s != null ? +(c.fin_lsl_s - c.inicio_lsl_s).toFixed(3) : '';
  $('tet-duracion').value = dur;
  $('tet-resolucion').value = dur ? resolucionSugerida(dur) : 1;
  $('tet-descargar').hidden = true;
  $('m-origen').textContent = '';
  $('paso-registro').hidden = true;
  $('paso-registro').textContent = '';
  $('paso-estado').textContent = '';
  listaAvisos($('tet-avisos'), []);
  pintarMarcadores();
  pintarCapturas();
  pintarGrabacion(estado.grabacion);
  $('panel-captura').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/** La misma regla que config_tet.resolucion_sugerida. */
function resolucionSugerida(duracion) {
  if (duracion > 40 * 60) return 10;
  if (duracion > 20 * 60) return 5;
  return 1;
}

$('tet-duracion').addEventListener('change', () => {
  const dur = Number($('tet-duracion').value);
  if (dur > 0) $('tet-resolucion').value = resolucionSugerida(dur);
});

// ---------------------------------------------------------------------------------------------
// 1 · Grabación (SPEC-tet-lab §5.4)

function pintarGrabacion(g) {
  g = g || { hay: false };
  const mia = g.hay && elegida && g.carpeta === elegida.carpeta;
  const viva = !!(g.hay && g.viva);
  $('g-empezar').hidden = viva;
  $('g-empezar').disabled = viva || !elegida;
  $('g-parar').hidden = !(viva && mia);
  $('g-reloj').textContent = mia && g.duracion_s != null ? reloj(g.duracion_s) : '';
  $('g-tamano').textContent = mia && g.tamano ? pesos(g.tamano) : '';
  const lineas = $('g-lineas');
  if (mia && (g.lineas || []).length) {
    lineas.textContent = g.lineas.join('\n');
    lineas.hidden = false;
  }
  if (viva && !mia) {
    $('g-nota').textContent = 'Hay otra captura grabando ahora mismo; párala antes de empezar esta.';
  }
  sondearGrabacion(viva);
}

function sondearGrabacion(encender) {
  if (tGrabacion) clearInterval(tGrabacion);
  tGrabacion = null;
  if (!encender) return;
  tGrabacion = setInterval(async () => {
    try {
      const g = await api('/api/grabacion');
      estado.grabacion = g;
      pintarGrabacion(g);
      if (!g.viva) {
        clearInterval(tGrabacion);
        tGrabacion = null;
        await cargar();
      }
    } catch {
      /* el servidor se cerró: no hay nada que pintar */
    }
  }, 1000);
}

$('g-empezar').addEventListener('click', async () => {
  if (!elegida) return;
  // Si falta algún stream, se avisa y se deja seguir (SPEC-tet-lab §6).
  const faltan = (ultimosStreams && ultimosStreams.faltan) || [];
  if (faltan.length && !confirm(`No se ve: ${faltan.join(', ')}.\n\n¿Empezar la grabación igual?`)) return;
  try {
    const g = await api('/api/captura/grabar', { carpeta: elegida.carpeta });
    estado.grabacion = g;
    pintarGrabacion(g);
    decir('Grabando.', 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

$('g-parar').addEventListener('click', async () => {
  try {
    const g = await api('/api/captura/parar', {});
    estado.grabacion = g;
    decir(`Grabación terminada: ${reloj(g.duracion_s)}.`, 'ok');
    await cargar();
    // La captura recién parada trae ya los tiempos de LSL.
    const nueva = estado.capturas.find((c) => c.carpeta === (elegida && elegida.carpeta));
    if (nueva) abrirPanel(nueva);
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// 2 · Marcadores del eje (SPEC-tet-lab §7)

function pintarMarcadores() {
  const tbody = $('t-marcadores').querySelector('tbody');
  tbody.replaceChildren(
    ...marcadores.map((m, i) => {
      const tr = crear('tr');
      const t = crear('input', { type: 'number', step: '0.1', value: m.t ?? 0 });
      t.addEventListener('input', () => { marcadores[i].t = Number(t.value); });
      const etiqueta = crear('input', { type: 'text', value: m.etiqueta || '' });
      etiqueta.addEventListener('input', () => { marcadores[i].etiqueta = etiqueta.value; });
      const icono = crear('input', { type: 'text', value: m.icono || '' });
      icono.addEventListener('input', () => { marcadores[i].icono = icono.value; });
      for (const campo of [t, etiqueta, icono]) tr.append(crear('td', {}, campo));
      tr.append(crear('td', {
        className: 'pista',
        textContent: m.original ? `${m.original}${m.juntos > 1 ? ` (+${m.juntos - 1})` : ''}` : 'a mano',
      }));
      tr.append(
        crear('td', {}, crear('button', {
          type: 'button', className: 'btn chico', textContent: 'Quitar',
          onclick: () => { marcadores.splice(i, 1); pintarMarcadores(); },
        })),
      );
      return tr;
    }),
  );
}

$('m-agregar').addEventListener('click', () => {
  marcadores.push({ t: 0, etiqueta: '', icono: '🚩' });
  pintarMarcadores();
});

$('m-proponer').addEventListener('click', async () => {
  if (!elegida) return;
  decir('Leyendo la grabación…');
  try {
    const r = await api('/api/captura/marcadores', {
      carpeta: elegida.carpeta,
      inicio_lsl_s: $('tet-inicio-lsl').value,
      duracion_s: $('tet-duracion').value,
      maximo: $('m-maximo').value,
    });
    marcadores = r.marcadores || [];
    pintarMarcadores();
    const tramo = r.tramo ? ` · el juego va del segundo ${r.tramo.desde} al ${r.tramo.hasta}` : '';
    $('m-origen').textContent = r.origen ? `De ${r.origen}: ${r.eventos} eventos${tramo}.` : '';
    listaAvisos($('tet-avisos'), r.avisos || []);
    decir(`${marcadores.length} marcadores propuestos.`, 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// 3 · Archivo para la tablet

$('tet-escribir').addEventListener('click', async () => {
  if (!elegida) return;
  try {
    const r = await api('/api/captura/config', {
      carpeta: elegida.carpeta,
      duracion_s: $('tet-duracion').value,
      resolucion_s: $('tet-resolucion').value,
      inicio_lsl_s: $('tet-inicio-lsl').value,
      fin_lsl_s: $('tet-fin-lsl').value,
      marcadores,
    });
    const errores = (r.errores || []).map((m) => `⛔ ${m}`);
    listaAvisos($('tet-avisos'), [...errores, ...(r.avisos || [])]);
    if (!r.ruta) {
      decir('No se escribió el archivo.', 'error');
      return;
    }
    rutaArchivo = r.ruta;
    const a = $('tet-descargar');
    a.href = `/api/archivo?ruta=${encodeURIComponent(r.ruta)}`;
    a.download = r.ruta.split(/[\\/]/).pop();
    a.hidden = false;
    decir(`Archivo escrito: ${r.ruta}`, 'ok');
    await cargar();
  } catch (e) {
    decir(e.message, 'error');
  }
});

$('tet-tablet').addEventListener('click', async () => {
  if (!rutaArchivo) {
    decir('Primero escribe el archivo.', 'error');
    return;
  }
  decir('Buscando la tablet…');
  try {
    const r = await api('/api/captura/tablet', { ruta: rutaArchivo });
    decir(r.mensaje, 'ok');
  } catch (e) {
    decir(e.message, 'error');
  }
});

// ---------------------------------------------------------------------------------------------
// 4 y 5 · Video del aparato e integridad (SPEC-tet-lab §5.5)

async function correrPaso(tipo, boton) {
  if (!elegida) return;
  const registro = $('paso-registro');
  registro.textContent = '';
  registro.hidden = false;
  boton.disabled = true;
  $('paso-estado').textContent = 'Andando…';
  try {
    const t = await api('/api/captura/tarea', { carpeta: elegida.carpeta, tipo });
    await seguirTarea(t.id, registro);
  } catch (e) {
    decir(e.message, 'error');
    $('paso-estado').textContent = '';
  } finally {
    boton.disabled = false;
  }
}

function seguirTarea(id, registro) {
  return new Promise((listo) => {
    const tic = setInterval(async () => {
      let t;
      try {
        t = await api(`/api/tarea?id=${encodeURIComponent(id)}`);
      } catch (e) {
        clearInterval(tic);
        decir(e.message, 'error');
        listo();
        return;
      }
      registro.textContent = (t.lineas || []).join('\n');
      registro.scrollTop = registro.scrollHeight;
      if (t.viva) return;
      clearInterval(tic);
      $('paso-estado').textContent = '';
      if (t.error) decir(t.error, 'error');
      else {
        const r = t.resultado || {};
        decir(r.errores !== undefined
          ? `Integridad: ${r.errores} errores, ${r.avisos} avisos.`
          : 'Paso terminado.', r.errores ? 'error' : 'ok');
      }
      await cargar();
      listo();
    }, 800);
  });
}

$('paso-video').addEventListener('click', (e) => correrPaso('video', e.target));
$('paso-integridad').addEventListener('click', (e) => correrPaso('integridad', e.target));

// ---------------------------------------------------------------------------------------------

cargar()
  .then(() => sondearStreams(true))
  .catch((e) => decir(e.message, 'error'));
