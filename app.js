// Mailemu Bodega · app web (pantalla de Bodega + consulta y corrección)
// JS sin compilación. Toda escritura va por las funciones de Postgres (bodega/sql/03 y 07);
// la app solo lee tablas y vistas. La clave de abajo es la pública (anon): puede estar en el código.
'use strict';

const SUPABASE_URL = 'https://xaemkkygdmqhslwtsbgm.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhhZW1ra3lnZG1xaHNsd3RzYmdtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTQ1MDk4MjksImV4cCI6MjExMDA4NTgyOX0.LXhd2hJeI9VTWqbL6Kini1RuT1ErkD0LX5ZEq5USCs8';
const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'mailemu-bodega' },
});

const VARIEDADES = { ulmo: 'Ulmo', bosque_nativo: 'Bosque Nativo', quillay: 'Quillay' };
const CADENAS = { jumbo: 'Jumbo', santa_isabel: 'Santa Isabel', lider: 'Líder', tottus: 'Tottus' };
const CDS = { el_penon: 'El Peñón', lo_aguirre: 'Lo Aguirre' };
const DESTINOS = { mercado_libre: 'Mercado Libre', creado_en_chile: 'Creado en Chile', berni: 'Berni (web y otros)', cliente: 'Cliente', supermercado: 'Supermercado' };
const TIPOS_OP = { envasar: 'Envasado', encajar: 'Encajado', desarmar: 'Caja desarmada', armar_pack: 'Pack armado', preparar: 'Pistoleado en pedido', retiro: 'Retiro', ajuste: 'Conteo o ajuste', anulacion: 'Deshecho', mezcla: 'Mezcla de tambores', restos: 'Restos de tambor', liquida: 'Miel líquida envasada', devolucion: 'Devolución' };
// Lote = miel + n.º de tambor + día de envasado de ese tambor + mes y año de cosecha (ej.: 0152012026). Vence 2 años después del envasado.
const DIGITO_MIEL = { ulmo: '0', bosque_nativo: '1', quillay: '2' };
const MES_CORTO = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
// La app sugiere; quien sube la factura decide (Jumbo y Santa Isabel comparten RUT).
const RUT_CADENA = {
  '76042014-K': { sugerida: 'lider', texto: 'RUT de Walmart: sugerencia Líder. Marca también el CD.' },
  '81201000-K': { sugerida: null, texto: 'RUT de Cencosud: Jumbo y Santa Isabel comparten RUT. Márcala tú.' },
};
const TITULOS = { inicio: 'Bodega', envasar: 'Envasar', encajar: 'Encajar', pack: 'Encajar', pedidos: 'Pedidos', preparar: 'Preparar pedido',
  factura: 'Subir factura', pedido: 'Nuevo pedido', stock: 'Stock', tambores: 'Tambores', historial: 'Historial', conteo: 'Conteo de inventario',
  codigo: 'Registrar código', ayuda: 'Ayuda', config: 'Configuración', retiro: 'Retiro manual' };

// Sin tope práctico de cantidad (pedido de Berni, 04-12-2026: la Pipa envasa más de 500 de una vez). 6 dígitos o más es un código de barras.
const MAX_CANT = 99999;
const E = {
  usuaria: null, nombre: '', nombres: new Map(), productos: new Map(), codigos: new Map(), tambores: [],
  log: [], logId: 0, pantalla: null, ctx: {}, volverA: null, factura: null, avisosVistos: new Set(), ultimoEncajable: null,
};

const app = document.getElementById('app');
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (n) => Number(n ?? 0).toLocaleString('es-CL', { maximumFractionDigits: 1 });
const leer = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };
const fecha = (iso) => (iso ? new Date(iso).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
const fechaCorta = (d) => (d ? new Date(d + (String(d).length === 10 ? 'T12:00:00' : '')).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: '2-digit' }) : '');
const quien = (email) => E.nombres.get(email) || email || '';
const plural = (n, uno, varios) => `${num(n)} ${Math.abs(n) === 1 ? uno : varios}`;

// ───────── Utilidades ─────────

let audio;
function pitido(ok) {
  try {
    audio = audio || new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(); const g = audio.createGain();
    o.type = ok ? 'sine' : 'square'; o.frequency.value = ok ? 880 : 220; g.gain.value = 0.15;
    o.connect(g); g.connect(audio.destination); o.start(); o.stop(audio.currentTime + (ok ? 0.08 : 0.35));
  } catch { /* sin sonido */ }
}

// Aviso flotante. Con `accion` muestra un botón (ej. "Deshacer").
function aviso(texto, tipo = 'info', accion = null) {
  const d = document.createElement('div');
  d.className = 'aviso ' + tipo;
  d.innerHTML = `<span>${enlazar(esc(texto))}</span>${accion ? `<button type="button">${esc(accion.texto)}</button>` : ''}<button type="button" class="cerrar" aria-label="Cerrar">×</button>`;
  d.querySelector('.cerrar').onclick = () => d.remove();
  if (accion) d.querySelector('button').onclick = () => { d.remove(); accion.fn(); };
  $('#avisos').appendChild(d);
  setTimeout(() => d.remove(), accion ? 12000 : tipo === 'error' || tipo === 'alerta' ? 8000 : 4500);
}
const avisosDe = (r) => (r?.avisos || []).forEach((a) => aviso(a, 'alerta'));

// Ventana de confirmación propia: admite una casilla ("no volver a mostrar") y campos (alAceptar lee sus valores).
// No pone el foco en "Aceptar", para que un Enter de la pistola no la confirme sin querer.
function dialogo({ titulo, html, aceptar = 'Aceptar', cancelar = 'Cancelar', casilla = null, alAceptar = null, alAbrir = null }) {
  return new Promise((resolver) => {
    const fondo = document.createElement('div'); fondo.className = 'dialogo-fondo';
    fondo.innerHTML = `<div class="dialogo" role="dialog" aria-modal="true"><h3>${esc(titulo)}</h3><div class="cuerpo">${html}</div>
      ${casilla ? `<label class="check"><input type="checkbox" class="dlg-casilla"> ${esc(casilla)}</label>` : ''}
      <div class="fila-botones"><button type="button" class="dlg-ok">${esc(aceptar)}</button>${cancelar ? `<button type="button" class="sec dlg-no">${esc(cancelar)}</button>` : ''}</div></div>`;
    document.body.appendChild(fondo); if (alAbrir) alAbrir(fondo);
    const cerrar = (ok) => {
      const r = { ok, casilla: !!fondo.querySelector('.dlg-casilla')?.checked, valor: ok && alAceptar ? alAceptar(fondo) : null };
      fondo.remove(); resolver(r);
    };
    fondo.querySelector('.dlg-ok').onclick = () => cerrar(true);
    const no = fondo.querySelector('.dlg-no'); if (no) no.onclick = () => cerrar(false);
  });
}

// Pregunta Sí/No dentro de la app (en vez de la ventana del navegador)
async function confirmar(texto, { titulo = '¿Seguro?', aceptar = 'Sí', cancelar = 'Cancelar' } = {}) {
  const r = await dialogo({ titulo, html: `<p>${esc(texto).replace(/\n/g, '<br>')}</p>`, aceptar, cancelar });
  return r.ok;
}

// Clave para corregir stock y tambores (pedido de Berni, 01-12-2026). La base guarda solo su huella (sha256);
// la app la lee con señal y la recuerda en el aparato, así la ventanita también funciona sin señal. La cambia contacto@ en Configuración.
async function huellaClave(texto) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`mailemu-bodega:${texto}`));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
const leerHuellaClave = () => consulta(sb.from('config').select('valor').eq('clave', 'clave_correcciones').maybeSingle()).then((c) => (c && c.valor) || null);
async function pedirClave(que) {
  let huella = null; try { huella = await leerHuellaClave(); } catch { /* sin señal y nunca leída */ }
  if (!huella) throw new Error('No se pudo revisar la clave: abre la app una vez con señal.');
  const pr = dialogo({ titulo: '🔒 Clave para corregir', aceptar: 'Continuar',
    html: `<p>${esc(que)} necesita la clave de correcciones.</p><input class="dlg-clave" type="password" autocomplete="off" aria-label="Clave">`,
    alAceptar: (d) => d.querySelector('.dlg-clave').value });
  const caja = [...document.querySelectorAll('.dialogo')].pop(); const i = caja.querySelector('.dlg-clave');
  i.focus(); i.onkeydown = (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); caja.querySelector('.dlg-ok').click(); } };
  const r = await pr; if (!r.ok) return false;
  if ((await huellaClave(r.valor || '')) !== huella) { pitido(false); throw new Error('Clave incorrecta. No se corrigió nada.'); }
  return true;
}

// Aviso que se muestra hasta que la usuaria marque "No volver a mostrar" (se recuerda por usuaria en este aparato)
async function avisoPrimeraVez(clave, titulo, html) {
  const k = `no_mostrar_${clave}_${E.usuaria}`;
  if (leer(k) === '1') return true;
  const r = await dialogo({ titulo, html, aceptar: 'Sí, continuar', casilla: 'No volver a mostrar este mensaje' });
  if (r.ok && r.casilla) guardar(k, '1');
  return r.ok;
}

// Vuelve a poner el foco en el recuadro de la pistola
const enfocarScan = () => { const s = $('#scan'); if (s) s.focus({ preventScroll: true }); };

function mensaje(e) {
  const m = e?.message || String(e);
  if (/failed to fetch|networkerror|load failed|network request/i.test(m)) return 'Sin conexión: no se grabó. Revisa internet y vuelve a intentarlo.';
  if (/jwt expired|invalid jwt/i.test(m)) return 'La sesión venció. Sal y vuelve a entrar.';
  return m;
}

// ───────── Sin conexión ─────────
// La app queda guardada en el aparato (sw.js). Lo que se lee con señal se guarda y se usa cuando no hay señal.
// Envasar, Encajar, Tambores, Conteo y Retiro manual se guardan en una cola en el aparato y se suben solos al volver la señal.
// Lo demás (pedidos, facturas, armar pedidos) necesita internet.
const SIN_RED_OK = new Set(['op_envasar', 'op_encajar', 'op_armar_pack', 'tambor_alta', 'tambor_abrir', 'tambor_cerrar', 'tambor_reabrir',
  'tambor_corregir', 'tambor_anular', 'op_conteo', 'op_retiro_manual', 'op_anular', 'op_desarmar', 'op_mezcla', 'tambor_terminar', 'op_envasar_liquida', 'op_devolucion', 'op_ajuste_lotes', 'tambor_desabrir']);
const TEXTO_FN = { op_envasar: 'envasado', op_encajar: 'encajado', op_armar_pack: 'pack armado', tambor_alta: 'tambor registrado', tambor_abrir: 'tambor abierto',
  tambor_cerrar: 'tambor marcado como usado', tambor_terminar: 'tambor terminado', op_envasar_liquida: 'miel líquida envasada', tambor_reabrir: 'tambor reabierto', tambor_corregir: 'tambor corregido', tambor_anular: 'tambor anulado',
  op_conteo: 'conteo', op_retiro_manual: 'retiro manual', op_anular: 'deshacer', op_desarmar: 'caja desarmada', op_mezcla: 'mezcla de tambores', op_devolucion: 'devolución', op_ajuste_lotes: 'corrección por lote', tambor_desabrir: 'apertura de tambor deshecha' };
const esDeRed = (e) => /failed to fetch|networkerror|load failed|network request|fetch failed|err_internet/i.test((e && e.message) || String(e));
const leerJSON = (k, def) => { try { const v = leer(k); return v ? JSON.parse(v) : def; } catch { return def; } };
const Cola = {
  leer: () => leerJSON(`cola_${E.usuaria}`, []),
  escribir: (c) => { guardar(`cola_${E.usuaria}`, JSON.stringify(c)); pintarEstadoRed(); },
  errores: () => leerJSON(`cola_err_${E.usuaria}`, []),
  escribirErrores: (c) => { guardar(`cola_err_${E.usuaria}`, JSON.stringify(c)); pintarEstadoRed(); },
};
// Lo creado sin señal lleva un número provisorio (negativo); al subir se cambia por el real
const nuevoIdLocal = () => { const n = Number(leer('id_local') || 0) - 1; guardar('id_local', String(n)); return n; };
const mapaIds = () => leerJSON('mapa_ids', {});

// "Guardando…": mientras la app espera al servidor se ve una franja arriba, para que nadie piense que no se grabó
let enVuelo = 0; let timerOcupado = null;
function pintarOcupado() {
  let d = $('#ocupado');
  if (!d) { d = document.createElement('div'); d.id = 'ocupado'; d.className = 'ocupado oculto'; d.textContent = '⏳ Guardando…'; document.body.appendChild(d); }
  clearTimeout(timerOcupado);
  if (enVuelo > 0) timerOcupado = setTimeout(() => d.classList.remove('oculto'), 150); else d.classList.add('oculto');
}
async function rpcRed(fn, args) {
  enVuelo++; pintarOcupado();
  try {
    const { data, error } = await sb.rpc(fn, args);
    if (error) { const e = new Error(error.message || 'Error'); e.codigo = error.hint; throw e; }
    return data;
  } finally { enVuelo--; pintarOcupado(); }
}
async function rpc(fn, args = {}) {
  if (fn === 'op_anular' && args.p_operacion < 0) { // deshacer algo guardado sin señal
    if (E.subiendo === args.p_operacion) throw new Error('Se está subiendo justo ahora: intenta deshacer en un momento.');
    const c = Cola.leer(); const i = c.findIndex((x) => x.op === args.p_operacion);
    if (i >= 0) { c.splice(i, 1); Cola.escribir(c); return { operacion: nuevoIdLocal(), avisos: [] }; }
    const real = mapaIds()[args.p_operacion];
    if (!real) throw new Error('No se encontró ese registro.');
    args = { ...args, p_operacion: real };
  }
  // Si ya hay cosas esperando, lo nuevo va detrás para que se suba en orden
  if (SIN_RED_OK.has(fn) && (Cola.leer().length || !navigator.onLine)) return encolarSinRed(fn, args);
  try { return await rpcRed(fn, args); } catch (e) {
    if (esDeRed(e) && SIN_RED_OK.has(fn)) return encolarSinRed(fn, args);
    if (esDeRed(e)) throw new Error('Sin conexión: esto necesita internet. Sin señal se puede envasar, encajar, manejar tambores, hacer retiros manuales y el conteo.');
    throw e;
  }
}
// Guarda el registro en la cola y devuelve una respuesta provisoria para que la pantalla siga igual
function encolarSinRed(fn, args) {
  const it = { fn, args, op: nuevoIdLocal(), fecha: new Date().toISOString() };
  const r = { operacion: it.op, avisos: [], stock: {} };
  if (fn === 'tambor_alta') { it.tamborLocal = nuevoIdLocal(); r.tambor = tamborNuevoLocal(it); }
  if (fn === 'op_conteo') r.cambios = (args.p_items || []).length;
  const c = Cola.leer(); c.push(it); Cola.escribir(c);
  if (fn === 'op_envasar') { const t = tamboresConCola(E.todosTambores || []).find((x) => x.id === args.p_tambor); if (t) r.tambor = t; }
  if (fn === 'op_mezcla') { const ts = tamboresConCola(E.todosTambores || []); r.destino = ts.find((x) => x.id === args.p_destino); r.origen = ts.find((x) => x.id === args.p_origen); }
  if (fn === 'op_retiro_manual') r.desarmes = [];
  if (navigator.onLine) setTimeout(sincronizar, 800);
  return r;
}
const tamborNuevoLocal = (it) => ({ id: it.tamborLocal, variedad: it.args.p_variedad, identificacion: it.args.p_identificacion || null,
  numero: it.args.p_numero ?? null, cosecha_mes: it.args.p_cosecha_mes ?? null, cosecha_anio: it.args.p_cosecha_anio ?? null, dias_envasado: [], kg_mezcla: 0,
  kg_iniciales: Number(it.args.p_kg), kg_restantes: Number(it.args.p_kg), kg_envasados: 0, merma_kg: null,
  estado: it.args.p_abrir ? 'abierto' : 'sin_abrir', abierto_en: it.args.p_abrir ? it.fecha : null, cerrado_en: null, ingresado_en: it.fecha, local: true });
// Tambores como los dejaría la cola: lo último leído con señal + lo que falta subir
function tamboresConCola(lista) {
  const ts = lista.map((t) => ({ ...t }));
  const de = (id) => ts.find((t) => t.id === id);
  Cola.leer().forEach((it) => {
    const a = it.args; const t = de(a.p_tambor ?? a.p_id);
    if (it.fn === 'tambor_alta') ts.push(tamborNuevoLocal(it));
    else if (it.fn === 'tambor_abrir' && t) Object.assign(t, { estado: 'abierto', abierto_en: it.fecha, local: true });
    else if (it.fn === 'tambor_desabrir' && t) Object.assign(t, { estado: 'sin_abrir', abierto_en: null, local: true });
    else if (it.fn === 'tambor_cerrar' && t && a.p_kg_calentar != null) {
      // SQL 32: traspaso con kilos al otro tambor; este queda en 0 y al pozo va lo que dijo la Pipa
      const d = a.p_destino ? de(a.p_destino) : null; const kgT = d ? Number(a.p_kg_traspaso) : 0;
      if (d) Object.assign(d, { kg_restantes: Number(d.kg_restantes) + kgT, kg_mezcla: Number(d.kg_mezcla || 0) + kgT, local: true });
      if (!t.cerrado_en) Object.assign(t, { cerrado_en: it.fecha, kg_mezcla: Number(t.kg_mezcla || 0) - kgT,
        kg_restos: Number(t.kg_restos || 0) + Number(t.kg_restantes) - kgT, kg_restantes: 0, kg_calentar: Number(a.p_kg_calentar), merma_kg: 0 });
      Object.assign(t, { estado: 'cerrado', local: true });
    } else if ((it.fn === 'tambor_cerrar' || it.fn === 'tambor_terminar') && t) {
      if (!t.cerrado_en) Object.assign(t, { cerrado_en: it.fecha, kg_restos: Number(t.kg_restos || 0) + Math.max(0, Number(t.kg_restantes)), kg_restantes: Math.min(0, Number(t.kg_restantes)), merma_kg: 0 });
      Object.assign(t, { estado: it.fn === 'tambor_terminar' ? 'terminado' : 'cerrado', local: true });
    } else if (it.fn === 'tambor_reabrir' && t) Object.assign(t, { estado: 'abierto', cerrado_en: null, merma_kg: null, kg_restantes: Number(t.kg_restantes) + Number(t.kg_restos || 0), kg_restos: 0, kg_calentar: null, local: true });
    else if (it.fn === 'tambor_corregir' && t) Object.assign(t, { kg_iniciales: Number(a.p_kg), kg_restantes: Number(a.p_kg) - Number(t.kg_envasados) + Number(t.kg_mezcla || 0),
      variedad: a.p_variedad || t.variedad, identificacion: a.p_identificacion || t.identificacion, numero: a.p_numero ?? t.numero, cosecha_mes: a.p_cosecha_mes ?? t.cosecha_mes, cosecha_anio: a.p_cosecha_anio ?? t.cosecha_anio, local: true });
    else if (it.fn === 'tambor_anular' && t) ts.splice(ts.indexOf(t), 1);
    else if (it.fn === 'op_envasar' && t) {
      const p = E.productos.get(a.p_producto); const kg = p ? (Number(a.p_sueltas) + Number(a.p_cajas) * (p.uds_por_caja || 0)) * p.gramos / 1000 : 0;
      t.kg_envasados = Number(t.kg_envasados) + kg; t.kg_restantes = Number(t.kg_restantes) - kg;
      const hoy = claveDia(new Date(it.fecha)); t.dias_envasado = [...new Set([...(t.dias_envasado || []), hoy])].sort();
    } else if (it.fn === 'op_mezcla') {
      const d = de(a.p_destino); const o = de(a.p_origen); const kg = Number(a.p_kg);
      if (d) Object.assign(d, { kg_restantes: Number(d.kg_restantes) + kg, kg_mezcla: Number(d.kg_mezcla || 0) + kg, local: true });
      if (o) Object.assign(o, { kg_restantes: Number(o.kg_restantes) - kg, kg_mezcla: Number(o.kg_mezcla || 0) - kg, estado: o.estado === 'sin_abrir' ? 'abierto' : o.estado,
        abierto_en: o.abierto_en || it.fecha, local: true });
    }
  });
  return ts;
}

// Sube la cola en orden. Si sigue sin señal, para y reintenta después. Si la base rechaza un registro, queda en "no se pudo subir".
let sincronizando = false;
async function sincronizar() {
  if (sincronizando || !E.usuaria || !Cola.leer().length) return;
  sincronizando = true; pintarEstadoRed();
  let subidos = 0;
  try {
    await sb.auth.getSession(); // renueva la sesión si venció mientras no había señal
    const mapa = mapaIds();
    for (let it = Cola.leer()[0]; it; it = Cola.leer()[0]) {
      const args = { ...it.args };
      if ((it.fn === 'op_envasar' || it.fn === 'op_envasar_liquida') && !args.p_fecha) args.p_fecha = it.fecha; // la hora real del envasado, para que el lote cuadre
      ['p_tambor', 'p_id', 'p_operacion', 'p_destino', 'p_origen'].forEach((k) => { if (args[k] < 0 && mapa[args[k]]) args[k] = mapa[args[k]]; });
      E.subiendo = it.op;
      try {
        const r = await rpcRed(it.fn, args);
        if (it.fn === 'tambor_alta' && r && r.tambor) {
          mapa[it.tamborLocal] = r.tambor.id;
          Object.keys(VARIEDADES).forEach((v) => { if (Number(leer('tambor_' + v)) === it.tamborLocal) guardar('tambor_' + v, r.tambor.id); });
        }
        if (r && r.operacion) mapa[it.op] = r.operacion;
        if (r && r.desarmes && r.desarmes.length) mapa['des' + it.op] = r.desarmes; // cajas abiertas en un retiro manual: se deshacen con él
        guardar('mapa_ids', JSON.stringify(mapa)); subidos++;
      } catch (e) {
        if (esDeRed(e) || /jwt/i.test(e.message)) break; // sin señal todavía
        Cola.escribirErrores([...Cola.errores(), { ...it, error: e.message }]);
        aviso(`No se pudo subir un ${TEXTO_FN[it.fn] || 'registro'}: ${e.message}`, 'error');
      } finally { E.subiendo = null; }
      Cola.escribir(Cola.leer().filter((x) => x.op !== it.op));
    }
  } finally {
    sincronizando = false; pintarEstadoRed();
  }
  if (subidos) {
    aviso(`Se subieron ${plural(subidos, 'registro guardado', 'registros guardados')} sin conexión.`, 'ok');
    try { await cargarTambores(); if (typeof pintarUsos === 'function') pintarUsos(); } catch { /* se verá al volver a la pantalla */ }
  }
}
window.addEventListener('online', () => { pintarEstadoRed(); sincronizar(); });
window.addEventListener('offline', pintarEstadoRed);
setInterval(sincronizar, 30000);

// Franja bajo el título: sin conexión, registros por subir o que no se pudieron subir
function pintarEstadoRed() {
  if (!E.usuaria) return;
  let d = $('#red');
  if (!d) { d = document.createElement('div'); d.id = 'red'; $('#cab').after(d); }
  const n = Cola.leer().length; const err = Cola.errores().length; const off = !navigator.onLine || E.sinRed;
  const partes = [];
  if (off) partes.push('📴 Sin conexión: lo que registres se guarda en este aparato');
  if (n) partes.push(sincronizando ? `⏳ Subiendo ${plural(n, 'registro', 'registros')}…` : `${plural(n, 'registro', 'registros')} por subir`);
  if (err) partes.push(`<button type="button" class="enlace" id="verErrRed">⚠ ${plural(err, 'registro no se pudo subir', 'registros no se pudieron subir')}</button>`);
  d.className = partes.length ? (err ? 'red mal' : off ? 'red off' : 'red') : 'oculto';
  d.innerHTML = partes.join(' · ');
  const b = $('#verErrRed'); if (b) b.onclick = verErroresRed;
}
async function verErroresRed() {
  const errs = Cola.errores();
  const r = await dialogo({ titulo: 'Registros que no se pudieron subir', aceptar: 'Descartarlos', cancelar: 'Cerrar',
    html: `<p class="chico">La base los rechazó (por ejemplo, un tambor que ya estaba terminado). Revisa y vuelve a registrarlos si corresponde.</p>
      <ul>${errs.map((x) => `<li><b>${esc(TEXTO_FN[x.fn] || x.fn)}</b> (${fecha(x.fecha)}): ${esc(x.error)}</li>`).join('')}</ul>` });
  if (r.ok) Cola.escribirErrores([]);
}

// Lecturas: con señal se guardan; sin señal se usa lo último guardado
async function consulta(q) {
  const clave = q && q.url ? `cache:${String(q.url)}${q.headers && q.headers.Accept ? '|' + q.headers.Accept : ''}` : null;
  let res; try { res = await q; } catch (e) { res = { error: e }; }
  const { data, error } = res;
  if (!error) {
    if (clave) guardarCache(clave, data);
    if (E.sinRed) { E.sinRed = false; pintarEstadoRed(); sincronizar(); }
    return data;
  }
  if (esDeRed(error)) {
    E.sinRed = true; pintarEstadoRed();
    const c = clave ? leerJSON(clave, undefined) : undefined;
    if (c !== undefined) return c;
    throw new Error('Sin conexión, y esta pantalla nunca se abrió con señal en este aparato.');
  }
  throw new Error(error.message);
}
function guardarCache(clave, data) {
  const txt = JSON.stringify(data);
  if (txt.length > 400000) return; // lo muy grande no se guarda
  try { localStorage.setItem(clave, txt); } catch {
    try { Object.keys(localStorage).filter((k) => k.startsWith('cache:')).forEach((k) => localStorage.removeItem(k)); localStorage.setItem(clave, txt); } catch { /* sin espacio */ }
  }
}

function resumenCant(cj, u) {
  return [cj ? plural(cj, 'caja', 'cajas') : '', u ? plural(u, 'unidad', 'unidades') : ''].filter(Boolean).join(' + ') || 'sin productos';
}
// "37 cajas + 4 sueltas" o "12 unidades" según el producto
function textoStock(p, sueltas, cajas) {
  if (p.caja_controlada) {
    return [cajas ? plural(cajas, 'caja', 'cajas') : '', sueltas ? plural(sueltas, 'suelta', 'sueltas') : ''].filter(Boolean).join(' + ') || '0';
  }
  if (p.id === 'pack') return plural(sueltas, 'pack', 'packs');
  if (p.liquida) return plural(sueltas, 'frasco', 'frascos');
  if (!p.uds_por_caja) return plural(sueltas, 'balde', 'baldes');
  return plural(sueltas, 'unidad', 'unidades');
}
const cosechaTxt = (t) => (t.cosecha_mes && t.cosecha_anio ? `${MES_CORTO[t.cosecha_mes - 1]} ${t.cosecha_anio}` : '');
const nombreTambor = (t) => (t.numero ? `N.º ${t.numero}${cosechaTxt(t) ? ` · ${cosechaTxt(t)}` : ''}`
  : t.identificacion ? t.identificacion : t.id < 0 ? 'Nuevo (por subir)' : `N.º ${t.id} (sin número)`);
const tamborPorId = (id) => (E.todosTambores || []).find((t) => t.id === id) || (E.tambores || []).find((t) => t.id === id);
// Lote del envasado de un tambor en un día ('AAAA-MM-DD'): el día N.º se cuenta entre los días en que se envasó de ese tambor
function loteDe(t, dia) {
  if (!t || !t.numero || !t.cosecha_mes || !t.cosecha_anio) return null;
  const dias = [...new Set([...(t.dias_envasado || []), dia])].sort();
  return `${DIGITO_MIEL[t.variedad]}${t.numero}${dias.indexOf(dia) + 1}${String(t.cosecha_mes).padStart(2, '0')}${t.cosecha_anio}`;
}
const loteHoy = (t) => loteDe(t, claveDia(new Date()));
const htmlLote = (lote) => `<span class="lote-num">${esc(lote)}</span>`;

// ───────── Lotes en el stock (desde el 03-12-2026) ─────────
// Cada frasco y caja tiene su lote. E.lotes: todos los lotes. E.stockLotes: cuánto hay de cada producto en cada lote
// (lote null = "sin lote": lo que había antes de los lotes). La miel líquida y el pack no llevan lote.
// A las funciones se manda p_lote: '#<id>' (el número interno del lote, desde el 07-12-2026: dos lotes pueden tener el mismo
// código de etiqueta), 'sin' (sin lote) o nada (automático: el más antiguo). La base acepta también el código, por lo que quede en la cola.
const conLote = (p) => !!(p && p.variedad && !p.liquida);
async function cargarLotes() {
  const [l, s] = await Promise.all([
    consulta(sb.from('v_lotes').select('id,lote,variedad,tambor_id,dia,vence,manual,nota,detalle,stock_unidades,con_movimientos').order('dia', { ascending: false }).limit(3000)),
    consulta(sb.from('v_stock_lotes').select('*')),
  ]);
  E.lotes = l || []; E.stockLotes = s || [];
}
const cargarLotesSilencio = () => cargarLotes().catch(() => null);
const fechaLote = (d) => (d ? new Date(String(d).slice(0, 10) + 'T12:00:00').toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '');
// Lo que hay de un producto en cada lote, en frascos sueltos ('unidad') o cajas ('caja'): "sin lote" primero, después del más antiguo al más nuevo
function lotesDisponibles(p, unidad, disp = true) {
  return (E.stockLotes || []).filter((x) => x.producto_id === p.id)
    .map((x) => ({ lote: x.lote, lote_id: x.lote_id, dia: x.dia, vence: x.vence, n: unidad === 'caja' ? (disp ? x.disp_cajas : x.cajas) : (disp ? x.disp_sueltas : x.sueltas) }))
    .filter((x) => x.n > 0)
    .sort((a, b) => (a.lote ? 1 : 0) - (b.lote ? 1 : 0) || String(a.dia).localeCompare(String(b.dia)));
}
const valorLote = (x) => (x.lote_id ? '#' + x.lote_id : 'sin');
// Si dos lotes tienen el mismo código de etiqueta, se distinguen por la fecha de envasado
const nombreLoteOpcion = (l, ls) => (!l.lote ? 'Sin lote' : ls.filter((y) => y.lote === l.lote).length > 1 ? `${l.lote} (envasado ${fechaLote(l.dia)})` : l.lote);
const cuantoLote = (p, unidad, n) => (unidad === 'caja' ? plural(n, 'caja', 'cajas') : p.caja_controlada ? plural(n, 'suelto', 'sueltos') : plural(n, ...unidadDe(p)));
// El lote que se sugiere: el más antiguo con stock (para encajar, el primero que alcanza para una caja entera)
function loteSugerido(p, unidad, minimo = 1) {
  const ls = lotesDisponibles(p, unidad);
  const x = ls.find((l) => l.n >= minimo) || ls[0];
  return x ? valorLote(x) : '';
}
// Cajita con flechita para elegir el lote, con lo que queda de cada uno: "043022026 · 18 sueltos".
// unidad: lo que se va a sacar. Si de eso no hay en ningún lote, muestra los lotes de la otra unidad (se encaja o desarma al momento).
function opcionesLote(p, unidad, elegido, minimo = 1, otraUnidad = true) {
  let u = unidad; let ls = lotesDisponibles(p, u);
  // Sin cajas: la caja se arma al momento con sueltos, así que se sugiere un lote que alcance para una caja entera
  if (!ls.length && p.caja_controlada && otraUnidad) { u = unidad === 'caja' ? 'unidad' : 'caja'; ls = lotesDisponibles(p, u); if (u === 'unidad') minimo = Math.max(minimo, p.uds_por_caja || 1); }
  if (!ls.length) return { html: '<option value="">Sin stock por lote</option>', valor: '' };
  const valores = ls.map(valorLote);
  const valor = valores.includes(elegido) ? elegido : (ls.find((l) => l.n >= minimo) ? valorLote(ls.find((l) => l.n >= minimo)) : valores[0]);
  return { valor, html: ls.map((l) => `<option value="${esc(valorLote(l))}" ${valorLote(l) === valor ? 'selected' : ''}>${esc(nombreLoteOpcion(l, ls))} · ${cuantoLote(p, u, l.n)}</option>`).join('') };
}
// Para devoluciones y correcciones: todos los lotes de esa miel (el más nuevo primero) y "Sin lote"
function opcionesTodosLotes(p, elegido) {
  const ls = (E.lotes || []).filter((l) => l.variedad === p.variedad).sort((a, b) => String(b.dia).localeCompare(String(a.dia)));
  const conProd = ls.find((l) => (l.detalle || []).some((d) => d.producto === p.id));
  const valor = elegido !== undefined && elegido !== null ? elegido : conProd ? '#' + conProd.id : 'sin';
  return { valor, html: ls.map((l) => `<option value="#${l.id}" ${'#' + l.id === valor ? 'selected' : ''}>${esc(l.lote)} · envasado ${fechaLote(l.dia)}</option>`).join('')
    + `<option value="sin" ${valor === 'sin' ? 'selected' : ''}>Sin lote</option>` };
}
const codigoLote = (v) => (String(v).startsWith('#') ? ((E.lotes || []).find((l) => '#' + l.id === v) || {}).lote || 'elegido' : v);
const textoLoteElegido = (v) => (!v ? '' : v === 'sin' ? 'sin lote' : `lote ${codigoLote(v)}`);
// Lote en automático (el más antiguo; en la bodega se saca siempre lo de adelante): la cajita queda plegada y se abre
// con "cambiar" solo si se saca a sabiendas de otro lote. Si ya se eligió otro, queda abierta a la vista. (Berni, 07-12-2026)
function plegarLote(o, sugerido, select, extra = '') {
  if (!o.valor) return '';
  const otro = o.valor !== sugerido; const t = textoLoteElegido(o.valor);
  return `<details class="lote-plegado"${otro ? ' open' : ''}><summary class="chico">${t[0].toUpperCase()}${t.slice(1)}${otro ? '' : ' (el más antiguo)'} · <span class="enlace">cambiar</span></summary>
    <div class="lote-linea">${select}${extra}</div></details>`;
}
const pLote = (v) => (v ? v : null); // '' = automático
// Palabra para las unidades sueltas de cada producto
const unidadDe = (p) => (p.caja_controlada ? ['suelta', 'sueltas'] : p.id === 'pack' ? ['pack', 'packs'] : p.liquida ? ['frasco', 'frascos'] : !p.uds_por_caja ? ['balde', 'baldes'] : ['unidad', 'unidades']);

// Guía plegable "Cómo se hace" (se recuerda si la usuaria la cerró)
function guia(clave, pasos) {
  const cerrada = leer('guia_' + clave) === '1';
  return `<details class="guia" data-guia="${clave}" ${cerrada ? '' : 'open'}><summary>Cómo se hace</summary><ol>${pasos.map((p) => `<li>${enlazar(p)}</li>`).join('')}</ol></details>`;
}

// Accesos directos: el nombre de una sección en un texto lleva a esa sección con un toque.
// En textos con formato, "<b>Tambores</b>"; en avisos y lecturas, el nombre escrito tal cual.
const ATAJOS = [['Retiro manual', 'retiro'], ['Conteo de inventario', 'conteo'], ['Registrar código', 'codigo'], ['Encajar y packs', 'encajar'], ['Nuevo pedido', 'pedido'],
  ['Subir factura', 'factura'], ['Pedidos', 'pedidos'], ['Configuración', 'config'], ['Tambores', 'tambores'], ['Historial', 'historial'],
  ['Envasar', 'envasar'], ['Encajar', 'encajar'], ['Armar pack', 'encajar'], ['Stock', 'stock'], ['Ayuda', 'ayuda']];
const ATAJOS_TEXTO = ['Retiro manual', 'Conteo de inventario', 'Registrar código', 'Encajar', 'Nuevo pedido', 'Subir factura', 'Pedidos', 'Configuración', 'Tambores', 'Historial'];
function enlazar(html) {
  const link = (t) => { const a = ATAJOS.find(([n]) => n === t); return a ? `<a href="#" class="atajo" data-ir="${a[1]}">${t}</a>` : null; };
  let s = String(html).replace(/<b>([^<]+)<\/b>/g, (m, t) => link(t) || m);
  if (!s.includes('<')) { // solo en texto plano (avisos y lecturas): nunca dentro de etiquetas
    const re = new RegExp(`(^|[^\\wáéíóúñ])(${ATAJOS_TEXTO.join('|')})(?=$|[^\\wáéíóúñ])`, 'g');
    s = s.replace(re, (m, pre, t) => pre + link(t));
  }
  return s;
}
function activarGuias() {
  document.querySelectorAll('details.guia').forEach((d) => d.addEventListener('toggle', () => guardar('guia_' + d.dataset.guia, d.open ? '0' : '1')));
}

// Cola: cada acción se graba en orden, una tras otra.
let cola = Promise.resolve();
function encolar(fn) {
  cola = cola.then(fn).catch((e) => {
    if ($('#log')) registrar(false, mensaje(e)); else { pitido(false); aviso(mensaje(e), 'error'); }
    if (e.desconocido) pintarDesconocido(e.desconocido);
  });
  return cola;
}

// ───────── Pistola y registro de lecturas (con Deshacer) ─────────

// extra: va dentro del recuadro, sobre el campo (ej.: ×10). debajo: va fuera del recuadro, justo bajo él.
function htmlPistola(texto, extra = '', debajo = '') {
  return `<div class="pistola">
    <label for="scan">${esc(texto)}</label>${extra}
    <div class="fila">
      <input id="scan" inputmode="none" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Esperando la pistola…">
      <button type="button" class="sec mini" id="manual" aria-expanded="false">Búsqueda manual</button>
    </div>
    <ul class="sugerencias" id="sugerencias"></ul>
    <div class="estado" id="estadoScan"></div>
  </div>${debajo}
  <div id="desc"></div>
  <ul id="log" class="log"></ul>`;
}

// Búsqueda de productos por nombre mientras se escribe ("balde", "ulmo 1kg", "bn 300"...), sin acentos ni mayúsculas
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/(\d)\s*(kg|g)\b/g, '$1$2');
// Orden de las sugerencias: por variedad (Ulmo, Bosque Nativo, Quillay), luego de menor a mayor gramaje; el pack al final
const ORDEN_VARIEDAD = { ulmo: 0, bosque_nativo: 1, quillay: 2 };
// La miel líquida va después de toda la batida
const ordenProductos = (a, b) => ((a.liquida ? 1 : 0) - (b.liquida ? 1 : 0)) || ((ORDEN_VARIEDAD[a.variedad] ?? 9) - (ORDEN_VARIEDAD[b.variedad] ?? 9)) || (a.gramos - b.gramos);
function buscarProductos(q, filtro = null) {
  const toks = norm(q).split(/\s+/).filter(Boolean);
  if (!toks.length) return [];
  return [...E.productos.values()].filter((p) => p.activo && (!filtro || filtro(p))).filter((p) => {
    const texto = `${norm(p.nombre)} ${p.variedad === 'bosque_nativo' ? 'bn' : ''} ${p.id === 'pack' ? 'pack variedades' : ''} ${p.liquida ? 'liquida' : ''}`;
    const palabras = texto.split(/[\s,()×]+/);
    return toks.every((t) => palabras.some((w) => w.startsWith(t)) || (t.length >= 3 && texto.includes(t)));
  }).sort(ordenProductos).slice(0, 8);
}
// Todos los productos activos, en el orden de siempre (para el listado de Búsqueda manual)
const todosLosProductos = (filtro = null) => [...E.productos.values()].filter((p) => p.activo && (!filtro || filtro(p))).sort(ordenProductos);
// Nombre para las listas donde se eligen cajas (Encajar y Desarmar): "Ulmo 300 g – caja de 12"
const nombreConCaja = (p) => (p.id === 'pack' ? `${p.nombre} (cajita de regalo)` : p.caja_controlada ? `${p.nombre} – caja de ${p.uds_por_caja}` : p.nombre);
// Pinta una lista de productos para tocar (sugerencias al escribir o, con todos = true, el listado completo con barra de desplazamiento)
function listaProductos(ul, ps, alElegir, vacio, todos = false, etiqueta = null) {
  ul.classList.toggle('todos', todos);
  ul.innerHTML = ps.length ? ps.map((p) => `<li><button type="button" data-sug="${p.id}"><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i>${esc(etiqueta ? etiqueta(p) : p.nombre)}</button></li>`).join('')
    : `<li class="chico">${esc(vacio)}</li>`;
  ul.querySelectorAll('[data-sug]').forEach((b) => { b.onmousedown = (ev) => ev.preventDefault(); b.onclick = () => alElegir(E.productos.get(b.dataset.sug)); });
}

// alLeer(código): lo que hace la pantalla con un código. alElegir(producto): con un producto elegido por nombre (opcional).
// filtro(producto): limita las sugerencias (ej.: solo lo que lleva el pedido). etiqueta(producto): cómo se nombra en la lista.
// Una sola sección de pistola en toda la app: «Búsqueda manual ▾» despliega el listado de productos y deja escribir el nombre o el código.
function activarPistola(alLeer, alElegir = null, filtro = null, etiqueta = null) {
  const inp = $('#scan'); if (!inp) return;
  const btn = $('#manual');
  if (alElegir) btn.textContent = 'Búsqueda manual ▾';
  let manual = false;
  const estado = () => {
    const s = $('#estadoScan'); if (!s) return;
    s.textContent = manual ? (alElegir ? 'Elige el producto en la lista, o toca el recuadro y escribe el nombre o el código.' : 'Escribe el código y aprieta Enter.')
      : document.activeElement !== inp ? 'Toca el recuadro para volver a pistolear.' : '';
  };
  const sug = $('#sugerencias');
  const limpiarSug = () => { if (sug) { sug.innerHTML = ''; sug.classList.remove('todos'); } };
  const salirManual = () => { manual = false; inp.setAttribute('inputmode', 'none'); inp.placeholder = 'Esperando la pistola…'; btn.setAttribute('aria-expanded', 'false'); btn.classList.remove('abierto'); limpiarSug(); estado(); };
  const elegir = (p) => { inp.value = ''; salirManual(); encolar(() => alElegir(p)); inp.blur(); };
  const vacio = filtro ? 'Ningún producto de aquí con ese nombre.' : 'Ningún producto con ese nombre.';
  const pintarSug = () => {
    if (!sug || !alElegir) return;
    const q = inp.value.trim();
    if (/[a-zñ]/i.test(q)) listaProductos(sug, buscarProductos(q, filtro), elegir, vacio, false, etiqueta);
    else if (manual && !q) listaProductos(sug, todosLosProductos(filtro), elegir, 'No hay productos para elegir aquí.', true, etiqueta);
    else limpiarSug(); // la pistola solo manda números: así no parpadea
  };
  const enfocar = () => {
    if ($('#scan') !== inp) return; // ya se cambió de pantalla
    const a = document.activeElement;
    if (a && a !== inp && a.matches('input, select, textarea')) { estado(); return; } // no robar el foco a otro campo
    inp.focus({ preventScroll: true }); estado();
  };
  inp.addEventListener('input', pintarSug);
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') { inp.value = ''; salirManual(); return; }
    if (ev.key !== 'Enter' && ev.key !== 'Tab') return;
    ev.preventDefault();
    const v = inp.value.trim();
    if (alElegir && /[a-zñ]/i.test(v)) { const ps = buscarProductos(v, filtro); if (ps.length) elegir(ps[0]); return; } // Enter con texto = primera sugerencia
    inp.value = '';
    if (v) encolar(() => alLeer(v));
    if (manual) { salirManual(); inp.blur(); }
  });
  inp.addEventListener('focus', estado);
  // En Búsqueda manual, tocar el recuadro abre el teclado para escribir (el listado se ve sin teclado)
  inp.addEventListener('click', () => {
    if (!manual || inp.getAttribute('inputmode') === 'text') return;
    inp.setAttribute('inputmode', 'text'); inp.blur(); setTimeout(() => inp.focus(), 30);
  });
  inp.addEventListener('blur', () => setTimeout(() => {
    // Si dejó "Búsqueda manual" sin terminar, vuelve al modo pistola (si no, el teclado reaparece cada vez)
    if (manual && document.activeElement !== inp) salirManual();
    enfocar();
  }, 150));
  btn.onmousedown = (ev) => ev.preventDefault();
  btn.onclick = () => {
    if (manual) { inp.value = ''; salirManual(); enfocar(); return; } // segundo toque: cierra el listado
    manual = true; btn.setAttribute('aria-expanded', 'true'); btn.classList.add('abierto');
    inp.placeholder = alElegir ? 'Toca aquí para escribir, o elige abajo' : 'Escribe el código';
    if (!alElegir) inp.setAttribute('inputmode', 'text');
    inp.value = ''; inp.blur(); setTimeout(() => { inp.focus(); pintarSug(); estado(); }, 30);
  };
  enfocar(); pintarLog();
}

// extra.op = id de la operación (permite "Deshacer"); extra.otras = operaciones que se deshacen junto con ella
// (ej.: la caja que se abrió en un retiro manual); extra.alDeshacer = qué refrescar después
function registrar(ok, texto, extra = {}) {
  E.log.unshift({ id: ++E.logId, ok, texto, op: extra.op || null, otras: extra.otras || [], alDeshacer: extra.alDeshacer || null, deshecho: false,
    hora: new Date().toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' }) });
  E.log = E.log.slice(0, 10);
  pitido(ok); pintarLog();
}
function pintarLog() {
  const ul = $('#log'); if (!ul) return;
  // Vacío hasta la primera lectura. Lo deshecho queda tachado, chico y sin hora.
  ul.innerHTML = E.log.map((l) => (l.deshecho
    ? `<li class="deshecho"><div class="txt">${esc(l.texto)}</div></li>`
    : `<li class="${l.ok ? 'ok' : 'mal'}"><div class="txt"><span class="hora">${esc(l.hora)}</span>${enlazar(esc(l.texto))}</div>
      ${l.op ? `<button type="button" class="mini sec" data-deshacer="${l.id}">Deshacer</button>` : ''}</li>`)).join('');
}
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-deshacer]'); if (!b) return;
  const l = E.log.find((x) => x.id === Number(b.dataset.deshacer)); if (!l || l.deshecho) return;
  encolar(async () => {
    if (!(await confirmar(l.texto, { titulo: '¿Deshacer esto?', aceptar: 'Sí, deshacer' }))) return;
    await rpc('op_anular', { p_operacion: l.op, p_motivo: `Deshecho al momento por ${E.nombre}` });
    const otras = l.otras.length || !(l.op < 0) ? l.otras : mapaIds()['des' + l.op] || []; // guardado sin señal y ya subido
    // La base ya deshace junto lo de la misma acción en un pedido: si alguna ya quedó deshecha, se sigue
    for (const o of otras) await rpc('op_anular', { p_operacion: o, p_motivo: `Deshecho al momento por ${E.nombre}` }).catch((e) => { if (e.codigo !== 'YA_ANULADA') throw e; });
    l.deshecho = true; pintarLog(); pitido(true); aviso('Listo, se deshizo.', 'ok');
    setTimeout(() => { E.log = E.log.filter((x) => x !== l); pintarLog(); }, 4000); // lo deshecho se ve un momento y se va
    if (l.alDeshacer) await l.alDeshacer();
  });
});

// Si la pistola "escribe" cuando el recuadro no tiene el foco (por ejemplo, tras una pregunta), los números se mandan igual al recuadro
document.addEventListener('keydown', (ev) => {
  const inp = $('#scan'); const a = document.activeElement;
  if (!inp || a === inp || (a && a.matches('input, select, textarea'))) return;
  if (/^[0-9]$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
    ev.preventDefault(); inp.value += ev.key; inp.focus({ preventScroll: true });
  }
});

function pintarDesconocido(cod) {
  const d = $('#desc'); if (!d) return;
  E.volverA = { p: E.pantalla, id: E.ctx.id };
  d.innerHTML = `<button type="button" class="sec ancho" data-ir="codigo" data-codigo="${esc(cod)}">La app no conoce el código ${esc(cod)}: registrarlo</button>`;
}

// Si la pistola escribió en una casilla que ya tenía un número (ej.: la cantidad "10"), el código queda pegado detrás: se separa
function codigoDesde(v) {
  v = String(v || '').trim();
  if (E.codigos.has(v)) return v;
  for (const n of [14, 13, 12, 8]) { const s = v.slice(-n); if (s.length === n && E.codigos.has(s)) return s; }
  return v;
}
// Cajita de cantidad: lo que se escribe a mano se aplica tras una pausa, para que la pistola (que escribe muy rápido) no la cambie
function cantidadConPausa(i, fijar) {
  let t = null;
  i.oninput = () => {
    clearTimeout(t);
    t = setTimeout(() => { const v = i.value.trim(); const n = parseInt(v, 10); if (/^\d{1,5}$/.test(v) && n >= 1 && n <= MAX_CANT) fijar(n); }, 350);
  };
  return () => clearTimeout(t);
}

function buscarCodigo(cod) {
  cod = codigoDesde(cod);
  const c = E.codigos.get(cod);
  if (!c) { const e = new Error(`Código desconocido: ${cod}`); e.desconocido = cod; throw e; }
  return { tipo: c.tipo, p: E.productos.get(c.producto_id) };
}

// ───────── Datos base ─────────

async function cargarBase() {
  const [p, c, u] = await Promise.all([
    consulta(sb.from('productos').select('*').order('orden')),
    consulta(sb.from('codigos').select('*')),
    consulta(sb.from('usuarias').select('*')),
  ]);
  E.productos = new Map(p.map((x) => [x.id, x]));
  E.codigos = new Map(c.map((x) => [x.codigo, x]));
  E.nombres = new Map(u.map((x) => [x.email, x.nombre]));
  leerHuellaClave().catch(() => null); // queda guardada para pedir la clave sin señal
  await cargarTambores();
}
async function cargarTambores() {
  // Todos los tambores de una vez (se guardan para usar sin señal) + lo que falta subir
  E.todosTambores = await consulta(sb.from('v_tambores').select('*').neq('estado', 'anulado').order('id', { ascending: true }).limit(1000));
  const ts = tamboresConCola(E.todosTambores);
  E.tambores = ts.filter((t) => t.estado === 'abierto').sort((x, y) => String(y.abierto_en).localeCompare(String(x.abierto_en)));
  E.cerrados = ts.filter((t) => t.estado === 'sin_abrir'); // cerrados = sin usar, disponibles en bodega
}
function tamborDe(variedad) {
  const abiertos = E.tambores.filter((t) => t.variedad === variedad);
  if (!abiertos.length) return null;
  const elegido = Number(leer('tambor_' + variedad));
  return abiertos.find((t) => t.id === elegido) || abiertos[0]; // por defecto, el abierto más reciente
}

// ───────── Navegación (con flecha y con el botón "atrás" del celular) ─────────

const PANTALLAS = {};
// reemplazar: tras retirar, anular o cargar, la pantalla anterior ya no sirve; "atrás" no debe volver a ella
function ir(p, ctx = {}, opts = {}) {
  const { historial = true, reemplazar = false, forzar = false, desdeAtras = false } = opts;
  // Si hay algo sin guardar, pregunta antes de salir
  if (!forzar && E.sinGuardar && E.sinGuardar()) {
    confirmar('Se perderá lo que no guardaste.', { titulo: '¿Seguro que quieres salir?', aceptar: 'Salir', cancelar: E.continuar || 'Seguir aquí' })
      .then((ok) => {
        if (ok) ir(p, ctx, { ...opts, forzar: true });
        else if (desdeAtras && E.estado) history.pushState(E.estado, '', '#' + E.pantalla); // el "atrás" del celular ya se movió: volver
      });
    return;
  }
  E.sinGuardar = null; E.continuar = null;
  if (p === 'codigo' && !ctx.codigo) E.volverA = null; // entrada desde el menú: no volver a otra pantalla
  const desde = E.pantalla;
  E.pantalla = p; E.ctx = { ...ctx }; E.log = []; E.avisosVistos = new Set();
  if (reemplazar) history.replaceState({ p, ctx, desde: history.state && history.state.desde }, '', '#' + p);
  else if (historial) history.pushState({ p, ctx, desde }, '', '#' + p);
  E.estado = history.state;
  window.scrollTo(0, 0); pintarCabecera();
  Promise.resolve(PANTALLAS[p](E.ctx)).then(activarGuias).catch((e) => aviso(mensaje(e), 'error'));
}
window.addEventListener('popstate', (ev) => {
  if (!E.usuaria) return;
  if (E.asisHist) { E.asisHist = false; ocultarAsis(); return; } // el «atrás» del celular cierra el asistente
  const s = ev.state || { p: 'inicio', ctx: {} };
  ir(PANTALLAS[s.p] ? s.p : 'inicio', s.ctx || {}, { historial: false, desdeAtras: true });
});
// Cerrar o recargar la página con algo sin guardar: el navegador pregunta
window.addEventListener('beforeunload', (ev) => { if (E.sinGuardar && E.sinGuardar()) { ev.preventDefault(); ev.returnValue = ''; } });
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-ir]'); if (!b || !E.usuaria) return;
  ev.preventDefault();
  ir(b.dataset.ir, { id: b.dataset.id ? Number(b.dataset.id) : undefined, codigo: b.dataset.codigo });
});

function pintarCabecera() {
  const enInicio = !E.usuaria || E.pantalla === 'inicio';
  // La flecha vuelve literalmente un paso atrás (la pantalla anterior), igual que el botón "atrás" del celular
  const anterior = history.state && history.state.desde;
  $('#cab').innerHTML = `
    ${enInicio ? '' : `<button type="button" class="volver" id="btnVolver">← ${!anterior || anterior === 'inicio' ? 'Menú' : TITULOS[anterior] || 'Atrás'}</button>`}
    <div class="titulo">${enInicio ? 'Mailemu <span>Bodega</span>' : esc(TITULOS[E.pantalla] || '')}</div>
    ${E.usuaria ? `<div class="quien"><span>${esc(E.nombre)}</span><button class="enlace" id="salir">Salir</button></div>` : ''}`;
  const s = $('#salir');
  if (s) s.onclick = async () => { if (await confirmar('Tendrás que volver a entrar con tu correo.', { titulo: '¿Cerrar sesión en este aparato?', aceptar: 'Cerrar sesión' })) await sb.auth.signOut(); };
  montarAsis();
  const v = $('#btnVolver');
  if (v) v.onclick = () => { if (anterior) history.back(); else ir('inicio'); };
}

// ───────── Sesión ─────────

async function iniciar() {
  let session = null; let errSes = null;
  try { const r = await sb.auth.getSession(); session = r.data.session; errSes = r.error; } catch (e) { errSes = e; }
  if (!session) { // sin señal la sesión no se puede renovar: se usa la que quedó guardada en el aparato
    const g = leerJSON('mailemu-bodega', null);
    if (g && g.user && g.user.email && (!navigator.onLine || (errSes && esDeRed(errSes)))) session = { user: g.user };
  }
  if (!session) return pantallaLogin();
  E.usuaria = session.user.email.toLowerCase();
  try {
    let autorizada;
    try { autorizada = await rpcRed('es_usuaria', {}); guardar('autorizada_' + E.usuaria, autorizada ? '1' : '0'); } catch (e) {
      if (!esDeRed(e)) throw e;
      autorizada = leer('autorizada_' + E.usuaria) === '1'; E.sinRed = true;
      if (!autorizada) throw new Error('Sin conexión: la primera vez hay que abrir la app con señal.');
    }
    if (!autorizada) {
      pintarCabecera();
      app.innerHTML = `<div class="tarjeta"><p class="error">La cuenta ${esc(E.usuaria)} no está autorizada para la bodega.</p><p class="nota">Pídele a Berni que la agregue.</p></div>`;
      return;
    }
    await cargarBase();
    E.nombre = E.nombres.get(E.usuaria) || E.usuaria;
    history.replaceState({ p: 'inicio', ctx: {} }, '', '#inicio');
    ir('inicio', {}, { historial: false });
    pintarEstadoRed(); sincronizar();
  } catch (e) {
    pintarCabecera();
    app.innerHTML = `<div class="tarjeta"><p class="error">${esc(mensaje(e))}</p><button onclick="location.reload()">Reintentar</button></div>`;
  }
}
// Deja la app guardada en el aparato para que abra sin señal (sw.js)
function guardarAppEnAparato() {
  if (!('serviceWorker' in navigator) || !(location.protocol === 'https:' || location.hostname === 'localhost')) return;
  navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then((reg) => {
    const urls = [location.href.split('#')[0], ...performance.getEntriesByType('resource').map((r) => r.name)].filter((u) => !u.includes('supabase.co'));
    if (reg.active) reg.active.postMessage({ cachear: [...new Set(urls)] });
  }).catch(() => { /* sin guardado: la app sigue funcionando con señal */ });
}
sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') pantallaLogin(); });

function pantallaLogin() {
  E.usuaria = null; E.pantalla = null; pintarCabecera();
  app.innerHTML = `<form class="tarjeta login" id="fLogin">
    <h1>Bodega Mailemu</h1>
    <p class="nota">Entra con tu correo de Mailemu y tu contraseña. Queda guardado en este aparato.</p>
    <label>Correo<input type="email" name="email" autocomplete="username" required value="${esc(leer('ultimo_correo') || '')}"></label>
    <label>Contraseña<input type="password" name="clave" autocomplete="current-password" required></label>
    <button type="submit">Entrar</button>
    <p class="error" id="errLogin"></p>
  </form>`;
  $('#fLogin').onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target); const b = ev.target.querySelector('button');
    const email = String(f.get('email')).trim().toLowerCase();
    b.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email, password: String(f.get('clave')) });
    b.disabled = false;
    if (error) { $('#errLogin').textContent = /invalid/i.test(error.message) ? 'Correo o contraseña incorrectos.' : mensaje(error); return; }
    guardar('ultimo_correo', email);
    iniciar();
  };
}

// ───────── Menú ─────────

PANTALLAS.inicio = async () => {
  app.innerHTML = `<p class="saludo">Hola, ${esc(E.nombre)}. ¿Qué vas a hacer?</p>
  <div id="primerPaso"></div>
  <div class="grupo">En la bodega</div>
  <div class="menu">
    <button class="grande" data-ir="envasar"><b>Envasar</b><span>Registra frascos y cajas que salen del tambor</span></button>
    <button class="grande" data-ir="encajar"><b>Encajar</b><span>Cajas de 12 y de 10, Pack 3 × 300 g, y desarmar cajas</span></button>
    <button class="grande" data-ir="pedidos"><b>Pedidos <span class="contador oculto" id="nPend"></span></b><span id="subPedidos">Armar los pendientes y marcar retirados</span></button>
    <button class="grande" data-ir="retiro"><b>Retiro manual</b><span>Alguien se llevó algo: se rebaja al tiro del stock</span></button>
  </div>
  <div class="grupo">Cargar pedidos</div>
  <div class="menu">
    <button class="grande claro" data-ir="factura"><b>Subir factura</b><span>Carga un pedido de supermercado desde el XML (no lo arma)</span></button>
    <button class="grande claro" data-ir="pedido"><b>Nuevo pedido</b><span>Carga a mano: Mercado Libre, clientes, Berni y otros</span></button>
  </div>
  <div class="grupo">Ver y corregir</div>
  <div class="menu">
    <button class="grande claro" data-ir="stock"><b>Stock</b><span>Cuánto hay de cada producto</span></button>
    <button class="grande claro" data-ir="tambores"><b>Tambores</b><span id="subTambores">Cerrados, abiertos y usados; registrar y abrir</span></button>
    <button class="grande claro" data-ir="historial"><b>Historial</b><span>Todo lo registrado; deshacer errores</span></button>
    <button class="grande claro" data-ir="conteo"><b>Conteo de inventario</b><span>Inventario inicial o corregir lo contado</span></button>
    <button class="grande claro" data-ir="config"><b>Configuración</b><span>Nombres, códigos de barra y avisos</span></button>
    <button class="grande claro" data-ir="ayuda"><b>Ayuda</b><span>Cómo funciona, la pistola, primer día</span></button>
  </div>`;
  const [peds, ops] = await Promise.all([
    sb.from('v_pedidos').select('completo').eq('estado', 'por_retirar'),
    sb.from('operaciones').select('id', { count: 'exact', head: true }),
    cargarTambores(),
  ]);
  // Respuestas de Berni o Claude a lo que quedó en el buzón del asistente, sin ver todavía: número en la burbuja
  sb.from('asistente_buzon').select('id', { count: 'exact', head: true }).eq('usuaria', E.usuaria).neq('estado', 'pendiente').not('respuesta', 'is', null).is('visto_en', null)
    .then(({ count }) => { const n = $('#nAsis'); if (n && !asisAbierto()) { n.textContent = count || ''; n.classList.toggle('oculto', !count); $('#asisFab').setAttribute('aria-label', count ? `Abrir el asistente: ${plural(count, 'respuesta nueva', 'respuestas nuevas')}` : 'Abrir el asistente'); } }, () => null);
  const lista = peds.data || [];
  const nPend = lista.filter((x) => !x.completo).length; const nListos = lista.length - nPend;
  const n = $('#nPend'); if (n && nPend) { n.textContent = nPend; n.classList.remove('oculto'); }
  const sp = $('#subPedidos');
  if (sp && lista.length) sp.textContent = `${plural(nPend, 'pendiente por armar', 'pendientes por armar')} · ${plural(nListos, 'listo para retirar', 'listos para retirar')}`;
  const st = $('#subTambores'); const cer = E.cerrados || [];
  if (st) st.textContent = plural(cer.length, 'tambor disponible', 'tambores disponibles')
    + (cer.length ? `: ${Object.entries(VARIEDADES).map(([v, n]) => `${cer.filter((x) => x.variedad === v).length} ${n}`).join(' · ')}` : '');
  const pp = $('#primerPaso');
  if (pp && ops.count === 0) {
    pp.innerHTML = enlazar(`<div class="aviso-inicio"><strong>Primer paso: crea el inventario.</strong><br>
      1) En <b>Tambores</b>, registra cada tambor con sus kilos. 2) En <b>Conteo de inventario</b>, escribe cuántos frascos y cajas hay.
      <div class="fila-botones"><button class="mini" data-ir="tambores">Ir a Tambores</button><button class="mini sec" data-ir="conteo">Ir al Conteo</button></div></div>`);
  }
};

// ───────── Envasar ─────────

PANTALLAS.envasar = () => {
  E.ctx.borrador = []; E.ctx.activa = null;
  app.innerHTML = guia('envasar_v7', [
    'Revisa en <b>Tambores en uso</b> (abajo) que cada miel tenga su tambor abierto. Ahí está el <b>lote de hoy</b> para la etiqueta.',
    'Pistolea los frascos (cambia la cantidad con <b>−</b> y <b>+</b>) y las cajas (cada lectura es una caja). Lo que no tiene código: <b>Búsqueda manual ▾</b>.',
    'Toca <b>Guardar</b> el mismo día que envasas: ahí se descuenta del tambor y se suma al stock.',
    'Si pasas miel de un tambor a otro y los dos siguen en uso, toca <b>Eché miel de otro tambor</b>.',
    '<b>Miel líquida</b>: toca <b>Envasar miel líquida</b>. Sale de los restos para calentar de esa miel.',
  ]) + `
  ${htmlPistola('Pistolea el frasco o la caja', '', htmlBorrador())}
  <h3>Tambores en uso</h3>
  <div class="usos" id="usos"></div>
  <div class="fila-botones"><button type="button" class="sec mini" id="btnMezcla">🔀 Eché miel de otro tambor</button>
    <button type="button" class="sec mini" id="btnLiquida">🍯 Envasar miel líquida</button></div>`;
  $('#btnMezcla').onclick = () => encolar(mezclarTambores);
  $('#btnLiquida').onclick = () => encolar(envasarLiquida);
  pintarUsos();
  prepararBorrador({ continuar: 'Continuar envasando', guardar: guardarEnvasado, conPanel: true, revisar: revisarEnvasado });
  activarPistola(leerEnvasar, async (p) => agregarEnvasado(p, 'suelta'), (p) => !!p.variedad && !p.liquida);
};

// Miel líquida: la Pipa calienta los restos de los tambores usados y los envasa. Sale de los restos de esa miel (sin tambor ni lote).
const FORMATOS_LIQUIDA = [[300, '300 g'], [500, '500 g'], [550, '550 g'], [1000, '1 kg']];
async function envasarLiquida() {
  const restos = await consulta(sb.from('v_restos').select('*')).catch(() => []);
  const disp = (v) => { const r = restos.find((x) => x.variedad === v); return r ? Number(r.kg_disponibles) : null; };
  const pr = dialogo({ titulo: '🍯 Envasar miel líquida', aceptar: 'Guardar',
    html: `<label>Miel<select class="lq-var">${Object.entries(VARIEDADES).map(([v, n]) => `<option value="${v}">${n}${disp(v) !== null ? ` · restos: ~${num(disp(v))} kg` : ''}</option>`).join('')}</select></label>
      <div class="dos-col"><label>Frasco<select class="lq-g">${FORMATOS_LIQUIDA.map(([g, t]) => `<option value="${g}">${t}</option>`).join('')}</select></label>
        <label>¿Cuántos frascos?<input class="lq-n" type="number" min="1" max="2000" inputmode="numeric"></label></div>
      <p class="chico lq-nota"></p>`,
    alAceptar: (d) => ({ v: d.querySelector('.lq-var').value, g: Number(d.querySelector('.lq-g').value), n: parseInt(d.querySelector('.lq-n').value, 10) }) });
  const caja = [...document.querySelectorAll('.dialogo')].pop();
  const nota = () => {
    const v = caja.querySelector('.lq-var').value; const g = Number(caja.querySelector('.lq-g').value); const n = parseInt(caja.querySelector('.lq-n').value, 10) || 0;
    caja.querySelector('.lq-nota').textContent = `${n ? `Son ${num(n * g / 1000)} kg. ` : ''}Se descuenta de los restos para calentar de ${VARIEDADES[v]}${disp(v) !== null ? ` (la app tiene ~${num(disp(v))} kg)` : ''}.`;
  };
  caja.querySelectorAll('select, input').forEach((x) => { x.oninput = nota; x.onchange = nota; }); nota();
  const r = await pr; if (!r.ok) { enfocarScan(); return; }
  const { v, g, n } = r.valor;
  if (!(n >= 1 && n <= 2000)) throw new Error('Escribe cuántos frascos envasaste.');
  const res = await rpc('op_envasar_liquida', { p_variedad: v, p_gramos: g, p_cantidad: n });
  avisosDe(res); pitido(true);
  if (!res.operacion || res.operacion > 0) cargarBase().catch(() => null); // el producto se crea la primera vez que se usa ese frasco
  const fmt = FORMATOS_LIQUIDA.find(([x]) => x === g)[1];
  registrar(true, `${VARIEDADES[v]} líquida ${fmt} +${plural(n, 'frasco', 'frascos')}`, { op: res.operacion });
  if (!$('#log')) aviso(`Miel líquida guardada: ${n} × ${VARIEDADES[v]} ${fmt}.`, 'ok');
  enfocarScan();
}

// ───────── Lista sin guardar (Envasar y Encajar) ─────────
// Lo pistoleado queda en una lista; recién al tocar Guardar se graba. Si se sale sin guardar, la app avisa.
const htmlBorrador = () => '<div id="pend"></div><div id="barGuardar"></div><ul id="borr" class="log borrador"></ul>';
function prepararBorrador({ continuar, guardar, conPanel = false, revisar = null }) {
  E.ctx.opBorr = { guardar, conPanel, revisar };
  E.sinGuardar = () => (E.ctx.borrador || []).length; E.continuar = continuar;
  pintarBorrador();
}
const nombreUnidad = (l, n = l.n) => (l.unidad === 'caja' ? (n === 1 ? 'caja' : 'cajas') : l.unidad === 'pack' ? (n === 1 ? 'pack' : 'packs')
  : l.unidad === 'desarmar' ? (n === 1 ? 'caja a desarmar' : 'cajas a desarmar')
  : l.p.uds_por_caja ? (n === 1 ? 'frasco' : 'frascos') : (n === 1 ? 'balde' : 'baldes'));
function pintarBorrador() {
  const b = E.ctx.borrador || []; const op = E.ctx.opBorr || {};
  const ul = $('#borr'); const bar = $('#barGuardar'); if (!ul || !bar) return;
  bar.innerHTML = b.length ? `<div class="guardar-bar"><span class="chico">${plural(b.length, 'línea sin guardar', 'líneas sin guardar')}</span>
    <button type="button" class="mini" id="btnGuardar">💾 Guardar</button></div>` : '';
  ul.innerHTML = b.map((l) => {
    // Encajar: la Pipa elige el lote de cada caja (una caja, un lote; Berni, 07-12-2026). Desarmar: el más antiguo, plegado.
    // "+ otro lote" abre otra línea del mismo producto
    let lote = '';
    if ('lote' in l) {
      const otroBtn = `<button type="button" class="enlace chico" data-otro-lote="${l.id}">+ otro lote</button>`;
      const sel = (html) => `<span class="chico">Lote</span><select class="sel-lote" data-lote-b="${l.id}" aria-label="Lote de ${esc(l.p.nombre)}">${html}</select>`;
      if (l.unidad === 'desarmar') {
        const o = opcionesLote(l.p, 'caja', l.lote, 1, false); l.lote = o.valor;
        lote = plegarLote(o, opcionesLote(l.p, 'caja', undefined, 1, false).valor, sel(o.html), otroBtn);
      } else {
        const o = opcionesLote(l.p, 'unidad', l.lote || undefined, l.p.uds_por_caja, false);
        if (l.lote) l.lote = o.valor;
        const html = !o.valor ? o.html : l.lote ? o.html : `<option value="" selected>Elige el lote…</option>${o.html.replace(/" selected>/, '">')}`;
        lote = `<div class="lote-linea ${o.valor && !l.lote ? 'falta-lote' : ''}">${sel(html)}${otroBtn}</div>`;
      }
    }
    return `<li class="${CLASE_VARIEDAD[l.p.variedad] || ''} ${E.ctx.activa === l.id ? 'activa' : ''} ${lote ? 'con-lote' : ''}">
    <div class="txt"><i class="punto"></i>${esc(l.p.nombre)}</div>
    <div class="cant-mini"><button type="button" class="mini sec" data-menos="${l.id}" aria-label="Uno menos">−</button><b>${l.n}</b><button type="button" class="mini sec" data-mas="${l.id}" aria-label="Uno más">+</button>
      <span class="chico">${nombreUnidad(l)}</span><button type="button" class="cruz" data-quitar-b="${l.id}" aria-label="Quitar">×</button></div>${lote}</li>`;
  }).join('');
  const linea = (id) => b.find((x) => x.id === Number(id));
  ul.querySelectorAll('[data-lote-b]').forEach((s) => { s.onchange = () => { linea(s.dataset.loteB).lote = s.value; s.closest('.lote-linea')?.classList.remove('falta-lote'); enfocarScan(); }; });
  ul.querySelectorAll('[data-otro-lote]').forEach((x) => {
    x.onclick = () => {
      const l = linea(x.dataset.otroLote); const usados = b.filter((y) => y.p.id === l.p.id && y.unidad === l.unidad).map((y) => y.lote);
      const ls = lotesDisponibles(l.p, l.unidad === 'desarmar' ? 'caja' : 'unidad').map(valorLote);
      const nuevo = { id: ++E.logId, p: l.p, unidad: l.unidad, n: 1, lote: l.unidad === 'caja' ? '' : ls.find((v) => !usados.includes(v)) || ls[0] || '' };
      b.splice(b.indexOf(l), 0, nuevo); pintarBorrador(); enfocarScan();
    };
  });
  ul.querySelectorAll('[data-menos]').forEach((x) => { x.onclick = () => { const l = linea(x.dataset.menos); if (l.n > 1) l.n -= 1; pintarBorrador(); enfocarScan(); }; });
  ul.querySelectorAll('[data-mas]').forEach((x) => { x.onclick = () => { const l = linea(x.dataset.mas); if (l.n < MAX_CANT) l.n += 1; pintarBorrador(); enfocarScan(); }; });
  ul.querySelectorAll('[data-quitar-b]').forEach((x) => { x.onclick = () => quitarDelBorrador(Number(x.dataset.quitarB)); });
  const g = $('#btnGuardar'); if (g) g.onclick = () => encolar(guardarBorrador);
  if (op.conPanel) pintarPanelCantidad();
}
function quitarDelBorrador(id) {
  E.ctx.borrador = E.ctx.borrador.filter((x) => x.id !== id);
  if (E.ctx.activa === id) E.ctx.activa = null;
  pintarBorrador(); enfocarScan();
}
// Suma a la lista: los frascos van en una línea nueva (con su cantidad); cajas y packs se juntan por producto
function agregarAlBorrador(p, unidad, { juntar = true, activar = false } = {}) {
  const b = E.ctx.borrador;
  let l = juntar ? b.find((x) => x.p.id === p.id && x.unidad === unidad) : null;
  if (l) l.n += 1; else {
    l = { id: ++E.logId, p, unidad, n: 1 }; b.unshift(l);
    if (E.pantalla === 'encajar' && (unidad === 'caja' || unidad === 'desarmar') && conLote(p)) l.lote = ''; // encajar: lo elige la Pipa en la lista; desarmar: el más antiguo
  }
  E.ctx.activa = activar ? l.id : null;
  pitido(true); pintarBorrador(); enfocarScan();
}
async function guardarBorrador() {
  const op = E.ctx.opBorr; const b = [...E.ctx.borrador].reverse(); if (!b.length) return; // en el orden en que se pistoleó
  const sinLote = b.filter((l) => l.unidad === 'caja' && 'lote' in l && !l.lote && lotesDisponibles(l.p, 'unidad').length);
  if (sinLote.length) throw new Error(`Elige el lote de ${[...new Set(sinLote.map((l) => l.p.nombre))].join(', ')}: es el de los frascos que pusiste en la caja.`);
  if (op.revisar && !(await op.revisar(b))) { enfocarScan(); return; } // la Pipa prefirió revisar la lista antes de guardar
  E.ctx.activa = null;
  const g = $('#btnGuardar'); if (g) { g.disabled = true; g.textContent = '⏳ Guardando…'; }
  // Todas las líneas a la vez (una sola espera); las que fallen quedan en la lista para reintentar
  const res = await Promise.allSettled(b.map((l) => op.guardar(l)));
  const fallas = res.map((r, k) => ({ r, l: b[k] })).filter((x) => x.r.status === 'rejected');
  E.ctx.borrador = E.ctx.borrador.filter((l) => fallas.some((x) => x.l === l));
  pintarBorrador();
  if (fallas.length) throw new Error(`${plural(fallas.length, 'línea no se guardó', 'líneas no se guardaron')} (siguen en la lista): ${mensaje(fallas[0].r.reason)}`);
  aviso(Cola.leer().length ? `Guardado en este aparato (${plural(b.length, 'línea', 'líneas')}): se sube solo cuando vuelva la señal.` : `Guardado: ${plural(b.length, 'línea', 'líneas')}.`, 'ok');
  if (E.pantalla === 'envasar') cargarTambores().then(pintarUsos).catch(() => null); // kilos al día, sin hacer esperar
  cargarLotesSilencio(); // lo que queda en cada lote, al día para la próxima lista
}

// Panel de cantidad de Envasar: el último frasco pistoleado, con − y + (se guarda solo al pistolear el siguiente)
function pintarPanelCantidad() {
  const c = $('#pend'); if (!c) return;
  const l = (E.ctx.borrador || []).find((x) => x.id === E.ctx.activa);
  if (!l) { c.innerHTML = ''; return; }
  c.innerHTML = `<div class="pendiente-cant ${CLASE_VARIEDAD[l.p.variedad] || ''}">
    <div class="que"><b>${esc(l.p.nombre)}</b></div>
    <div class="cant-caja"><span class="etq">Cantidad</span>
      <div class="fila"><button type="button" class="sec paso" id="cMenos" aria-label="Uno menos">−</button>
        <input id="cantPend" type="text" inputmode="numeric" autocomplete="off" value="${l.n}" aria-label="Cantidad">
        <button type="button" class="sec paso" id="cMas" aria-label="Uno más">+</button>
        <button type="button" id="okPend">Listo</button><button type="button" class="cruz" id="noPend" aria-label="Quitar">×</button></div></div></div>`;
  const i = $('#cantPend');
  const fijar = (n) => { if (Number.isInteger(n) && n >= 1 && n <= MAX_CANT) { l.n = n; i.value = n; const v = $(`#borr [data-mas="${l.id}"]`); if (v) v.previousElementSibling.textContent = n; } };
  $('#cMenos').onclick = () => fijar(l.n - 1);
  $('#cMas').onclick = () => fijar(l.n + 1);
  const pararPausa = cantidadConPausa(i, fijar);
  i.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault(); const v = i.value.trim();
    if (v.length >= 6) { pararPausa(); i.value = l.n; encolar(() => leerEnvasar(v)); return; } // la pistola escribió aquí: es otro producto
    const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > MAX_CANT) { aviso('Escribe una cantidad de 1 o más.', 'error'); return; }
    fijar(n); E.ctx.activa = null; pintarBorrador(); enfocarScan();
  };
  $('#okPend').onclick = () => { const n = parseInt(i.value, 10); if (n >= 1 && n <= MAX_CANT) fijar(n); E.ctx.activa = null; pintarBorrador(); enfocarScan(); };
  $('#noPend').onclick = () => quitarDelBorrador(l.id);
}

// Envasar: el frasco entra con cantidad 1; las cajas suman una por lectura. En el computador, un número + Enter en el recuadro cambia la cantidad.
async function leerEnvasar(cod) {
  const activa = (E.ctx.borrador || []).find((x) => x.id === E.ctx.activa);
  if (activa && /^\d{1,5}$/.test(cod)) {
    const n = Number(cod); if (n < 1 || n > MAX_CANT) throw new Error('Escribe una cantidad de 1 o más.');
    activa.n = n; E.ctx.activa = null; pintarBorrador(); return;
  }
  const { p, tipo } = buscarCodigo(cod);
  agregarEnvasado(p, tipo === 'caja' ? 'caja' : 'suelta');
}
function agregarEnvasado(p, unidad) {
  if (!p.variedad) throw new Error('El pack se arma en Encajar.');
  if (p.liquida) throw new Error('La miel líquida se registra con «Envasar miel líquida» (abajo).');
  if (!tamborDe(p.variedad)) throw new Error(`No hay tambor abierto de ${VARIEDADES[p.variedad]}: ábrelo en Tambores antes de envasar.`);
  if (unidad === 'caja') agregarAlBorrador(p, 'caja');
  else agregarAlBorrador(p, 'suelta', { juntar: false, activar: true });
}
const guardarEnvasado = (l) => envasar(l.p, l.unidad === 'caja' ? 0 : l.n, l.unidad === 'caja' ? l.n : 0);

// Antes de guardar lo envasado: si algún tambor quedaría con menos de 0 kg, se avisa (16-12-2026).
// El Ulmo n.º 3 llegó a −24,6 kg sin que nadie lo notara: una cantidad mal escrita o miel de otro tambor sin anotar.
const kgLinea = (l) => (l.unidad === 'caja' ? l.n * (l.p.uds_por_caja || 0) : l.n) * Number(l.p.gramos || 0) / 1000;
async function revisarEnvasado(lineas) {
  const porTambor = new Map();
  for (const l of lineas) {
    const t = tamborDe(l.p.variedad); if (!t) continue;
    porTambor.set(t, (porTambor.get(t) || 0) + kgLinea(l));
  }
  const pasados = [...porTambor].map(([t, kg]) => ({ t, kg, queda: Number(t.kg_restantes) - kg })).filter((x) => x.queda < -0.05);
  if (!pasados.length) return true;
  const r = await dialogo({ titulo: pasados.length === 1 ? 'El tambor quedaría en negativo' : 'Hay tambores que quedarían en negativo', aceptar: 'Guardar igual', cancelar: 'Revisar la cantidad',
    html: pasados.map((x) => `<p><b>${VARIEDADES[x.t.variedad]} ${esc(nombreTambor(x.t))}</b>: según la app le quedan ${num(Math.max(0, Number(x.t.kg_restantes)))} kg y en la lista van ${num(x.kg)} kg. Quedaría en <b class="neg">${num(x.queda)} kg</b>.</p>`).join('')
      + `<p class="chico">Revisa que la cantidad esté bien escrita y que estés envasando del tambor correcto (arriba, en los tambores en uso).
        Si echaste miel de otro tambor, anótalo primero: si ese tambor se terminó, márcalo como usado (te pregunta cuántos kilos traspasaste); si sigue en uso, toca <b>«Eché miel de otro tambor»</b>. Después guarda.</p>` });
  return r.ok;
}

const CLASE_VARIEDAD = { ulmo: 'v-ulmo', bosque_nativo: 'v-bn', quillay: 'v-quillay' };
// Mini barra con lo que queda del tambor, en el color de la variedad
const miniBarra = (t) => `<span class="minibarra" title="Queda ${num((Number(t.kg_restantes) / Number(t.kg_iniciales)) * 100)} %"><i style="width:${Math.max(0, Math.min(100, (Number(t.kg_restantes) / Number(t.kg_iniciales)) * 100))}%"></i></span>`;

function pintarUsos() {
  const s = $('#usos'); if (!s) return;
  s.innerHTML = Object.entries(VARIEDADES).map(([v, nombre]) => {
    const abiertos = E.tambores.filter((t) => t.variedad === v);
    const t = tamborDe(v);
    if (!t) return `<div class="uso falta ${CLASE_VARIEDAD[v]}"><b>${nombre}</b><span class="texto">Sin tambor abierto · ${plural((E.cerrados || []).filter((x) => x.variedad === v).length, 'cerrado disponible', 'cerrados disponibles')}</span><button type="button" class="cambiar" data-ir="tambores">abrir uno</button></div>`;
    // Misma fila para todos (las barras quedan alineadas); si hay más de un tambor abierto, "cambiar" abre la lista
    const lote = loteHoy(t);
    return `<div class="uso ${CLASE_VARIEDAD[v]}"><b>${nombre}</b><span class="texto">${esc(nombreTambor(t))} · <span class="kgbarra">quedan <strong>${num(t.kg_restantes)} kg</strong>${miniBarra(t)}</span></span>
      ${abiertos.length > 1 ? `<button type="button" class="cambiar" data-cambiar="${v}">cambiar</button>` : ''}
      <span class="lote-hoy">${lote ? `Lote de hoy ${htmlLote(lote)}` : `<span class="falta">Sin lote: falta el número o la cosecha del tambor.</span> <a href="#" class="atajo" data-ir="tambores">Corregir en Tambores</a>`}</span></div>`;
  }).join('');
  s.querySelectorAll('[data-cambiar]').forEach((b) => { b.onclick = () => elegirTambor(b.dataset.cambiar); });
}

// Elegir de qué tambor abierto se envasa una variedad (cuando hay más de uno)
async function elegirTambor(v) {
  const abiertos = E.tambores.filter((t) => t.variedad === v); const actual = tamborDe(v);
  const r = await dialogo({ titulo: `Envasar ${VARIEDADES[v]} desde…`, aceptar: 'Usar este',
    html: abiertos.map((a) => `<label class="radio"><input type="radio" name="dlgTambor" value="${a.id}" ${a.id === actual.id ? 'checked' : ''}> ${esc(nombreTambor(a))} · quedan ${num(a.kg_restantes)} kg</label>`).join(''),
    alAceptar: (f) => f.querySelector('input[name="dlgTambor"]:checked')?.value });
  if (r.ok && r.valor) { guardar('tambor_' + v, r.valor); pintarUsos(); }
  enfocarScan();
}

// Mezcla: se echa miel de otro tambor (de la misma miel) al que se está envasando. Como en la sala no se pesa,
// los kilos son una estimación (por defecto, la mitad de lo que le queda al otro). El lote sigue siendo el del tambor que se envasa.
async function mezclarTambores() {
  await cargarTambores();
  const abiertos = E.tambores; const todos = [...E.tambores, ...(E.cerrados || [])];
  if (!abiertos.length) throw new Error('No hay tambores abiertos: abre en Tambores el que estás envasando.');
  const etq = (t) => `${VARIEDADES[t.variedad]} ${nombreTambor(t)} · quedan ${num(t.kg_restantes)} kg${t.estado === 'sin_abrir' ? ' (cerrado)' : ''}`;
  const pr = dialogo({ titulo: 'Eché miel de otro tambor', aceptar: 'Registrar mezcla',
    html: `<label>Tambor que estás envasando (recibe la miel)<select class="mz-dest">${abiertos.map((t) => `<option value="${t.id}">${esc(etq(t))}</option>`).join('')}</select></label>
      <label>Tambor del que sacaste la miel<select class="mz-orig"></select></label>
      <label>Kilos que echaste (aproximados)<input class="mz-kg" type="text" inputmode="decimal" autocomplete="off"></label>
      <p class="chico mz-nota"></p>`,
    alAceptar: (d) => ({ destino: Number(d.querySelector('.mz-dest').value), origen: d.querySelector('.mz-orig').value, kg: d.querySelector('.mz-kg').value }) });
  const caja = [...document.querySelectorAll('.dialogo')].pop();
  const sDest = caja.querySelector('.mz-dest'); const sOrig = caja.querySelector('.mz-orig'); const iKg = caja.querySelector('.mz-kg'); const nota = caja.querySelector('.mz-nota');
  let kgEditado = false; iKg.oninput = () => { kgEditado = true; };
  // Origen: otro tambor con miel, los restos para calentar (raspados de tambores ya usados) o miel que nunca estuvo en la app
  const ponerKg = () => {
    const sinId = sOrig.value === 'sin_id'; const deRestos = sOrig.value === 'restos'; const o = todos.find((t) => t.id === Number(sOrig.value));
    nota.textContent = deRestos ? 'Lo que raspaste de un tambor ya usado: los kilos salen de los restos para calentar de esta miel y se suman al tambor que estás envasando.'
      : sinId ? 'Solo para miel que nunca estuvo en la app: se suman los kilos al tambor que estás envasando y no se descuentan de ningún lado.'
      : 'Si no sabes cuánto fue, deja la mitad. El lote sigue siendo el del tambor que estás envasando. La diferencia se verá en lo que el otro tambor deje a los restos para calentar cuando se marque como usado.';
    if (kgEditado) return;
    iKg.value = sinId || deRestos ? '' : o ? String(Math.round(Number(o.kg_restantes) / 2 * 10) / 10).replace('.', ',') : '';
  };
  const pintarOrigen = () => {
    const d = abiertos.find((t) => t.id === Number(sDest.value));
    const ops = todos.filter((t) => t.id !== d.id && t.variedad === d.variedad && Number(t.kg_restantes) > 0);
    sOrig.innerHTML = ops.map((t) => `<option value="${t.id}">${esc(etq(t))}</option>`).join('') + '<option value="restos">De los restos para calentar (tambores ya usados)</option><option value="sin_id">Miel que nunca estuvo en la app</option>';
    kgEditado = false; ponerKg();
  };
  sDest.onchange = pintarOrigen; sOrig.onchange = () => { kgEditado = false; ponerKg(); };
  const v0 = tamborDe(abiertos[0].variedad); if (v0) sDest.value = String(v0.id);
  pintarOrigen();
  const r = await pr;
  if (!r.ok) { enfocarScan(); return; }
  const kg = Number(String(r.valor.kg).replace(',', '.'));
  const deRestos = r.valor.origen === 'restos'; const origen = r.valor.origen === 'sin_id' || deRestos ? null : Number(r.valor.origen);
  if (!(kg > 0)) throw new Error('Escribe los kilos aproximados (ej.: 5).');
  const res = await rpc('op_mezcla', { p_destino: r.valor.destino, p_origen: origen, p_kg: kg, p_de_restos: deRestos });
  await cargarTambores(); pintarUsos();
  const d = tamborPorId(r.valor.destino) || res.destino || {}; const o = origen ? tamborPorId(origen) || res.origen || {} : null;
  const texto = o ? `~${num(kg)} kg del tambor ${nombreTambor(o)} al ${nombreTambor(d)}` : deRestos ? `~${num(kg)} kg de los restos para calentar al tambor ${nombreTambor(d)}` : `~${num(kg)} kg de miel que no estaba en la app al tambor ${nombreTambor(d)}`;
  registrar(true, `Mezcla: ${texto}`, { op: res.operacion, alDeshacer: async () => { await cargarTambores(); pintarUsos(); } });
  if (!$('#log')) { pitido(true); aviso(`Mezcla registrada: ${texto}.`, 'ok'); }
}

async function envasar(p, sueltas, cajas) {
  if (!p.variedad) throw new Error('El pack se arma en Encajar.');
  const t = tamborDe(p.variedad);
  if (!t) throw new Error(`No hay tambor abierto de ${VARIEDADES[p.variedad]}: ábrelo en Tambores antes de envasar.`);
  const r = await rpc('op_envasar', { p_producto: p.id, p_tambor: t.id, p_sueltas: sueltas, p_cajas: cajas });
  const i = E.tambores.findIndex((x) => x.id === r.tambor.id); if (i >= 0) E.tambores[i] = r.tambor;
  pintarUsos(); avisosDe(r);
  const que = cajas ? `+${plural(cajas, 'caja', 'cajas')}` : !p.uds_por_caja ? `+${plural(sueltas, 'balde', 'baldes')}` : sueltas === 1 ? '+1 frasco' : `+${sueltas} frascos`;
  registrar(true, `${p.nombre} ${que}`,
    { op: r.operacion, alDeshacer: async () => { await cargarTambores(); pintarUsos(); } });
}

// ───────── Encajar (cajas de 12, cajas de 10 y packs) ─────────

// Se pistolea la caja de 12 o la cajita del pack; las cajas de 10 (500 g y 1 kg) y cualquier caja sin etiqueta se eligen en Búsqueda manual.
PANTALLAS.encajar = () => {
  const encajables = [...E.productos.values()].filter((p) => p.activo && (p.caja_controlada || p.id === 'pack'));
  const conCaja = encajables.filter((p) => p.caja_controlada);
  app.innerHTML = `<div class="opciones modo" id="modoEnc"><button type="button" data-modo="encajar" class="elegida">📦 Encajar</button><button type="button" data-modo="desarmar">🔓 Desarmar caja</button></div>
  <p class="nota oculto" id="notaDesarmar">Para sacar frascos de una caja ya armada (un encargo o un pack regalo): pistolea la caja (o elígela en <b>Búsqueda manual</b>) y toca <b>Guardar</b>. La caja se descuenta y sus frascos pasan a sueltos; después regístralos donde vayan (pedido, retiro manual o pack).</p>` + guia('encajar_v7', [
    'Junta los frascos en su caja y pistolea el <b>código de la caja</b>, no el del frasco. Packs 3 × 300 g: pistolea la cajita.',
    'En cada caja elige su <b>lote</b>: el de los frascos que pusiste (una caja, un lote).',
    'Cajas sin código (500 g y 1 kg): <b>Búsqueda manual ▾</b>. Cada vez que la eliges suma una caja.',
    'Toca <b>Guardar</b>: suma las cajas y descuenta sus frascos sueltos.',
    'Para sacar frascos de una caja armada, elige <b>Desarmar caja</b> arriba.',
  ]) + htmlPistola('Pistolea la caja o la cajita del pack', '', htmlBorrador());
  E.ctx.borrador = []; E.ctx.activa = null; E.ctx.modo = 'encajar';
  prepararBorrador({ continuar: 'Continuar encajando', guardar: guardarEncajado });
  cargarLotesSilencio().then(() => { if (E.pantalla === 'encajar') pintarBorrador(); });
  // Encajar o desarmar: cambia lo que hace la pistola. Lo que ya está en la lista se guarda tal cual.
  $('#modoEnc').querySelectorAll('[data-modo]').forEach((b) => {
    b.onclick = () => {
      E.ctx.modo = b.dataset.modo; const des = E.ctx.modo === 'desarmar';
      $('#modoEnc').querySelectorAll('[data-modo]').forEach((x) => x.classList.toggle('elegida', x === b));
      $('#notaDesarmar').classList.toggle('oculto', !des);
      $('label[for="scan"]').textContent = des ? 'Pistolea la caja que vas a abrir' : 'Pistolea la caja o la cajita del pack';
      enfocarScan();
    };
  });
  const porProducto = async (p) => {
    if (E.ctx.modo === 'desarmar') {
      if (!p.caja_controlada) throw new Error(`${p.nombre} no tiene caja para desarmar.`);
      return agregarAlBorrador(p, 'desarmar');
    }
    if (p.id === 'pack') return armarPack();
    if (p.caja_controlada) return encajar(p);
    throw new Error(`${p.nombre} no se encaja.`);
  };
  // Pistola o Búsqueda manual (el listado nombra cada caja: "Ulmo 500 g – caja de 10"); cada elección agrega una caja
  activarPistola(async (cod) => {
    const { p, tipo } = buscarCodigo(cod);
    if (p.id === 'pack' || tipo === 'caja') return porProducto(p);
    if (p.caja_controlada) throw new Error(`${p.nombre}: ese es el código del frasco. Pistolea el de la caja${p.uds_por_caja === 10 ? ', o elígela en Búsqueda manual' : ''}.`);
    throw new Error(`${p.nombre} no se encaja.`);
  }, porProducto, (p) => (E.ctx.modo === 'desarmar' ? p.caja_controlada : p.caja_controlada || p.id === 'pack'), nombreConCaja);
};
PANTALLAS.pack = () => PANTALLAS.encajar(); // enlaces antiguos

// El aviso se muestra la primera vez que se encaja cada producto en esta visita a la pantalla (salvo "No volver a mostrar")
async function avisoEncajar(clave, titulo, html) {
  if (E.avisosVistos.has(clave)) return true;
  const ok = await avisoPrimeraVez(clave === 'pack' ? 'pack' : 'encajar', titulo, html);
  if (ok) E.avisosVistos.add(clave);
  return ok;
}

// Pistolear o "Añadir caja" suma a la lista; se graba al tocar Guardar
async function encajar(p) {
  const ok = await avisoEncajar('enc_' + p.id, 'Encajar',
    `Vas a encajar <b>${esc(p.nombre)}</b> en una caja de ${p.uds_por_caja}.<br>Al guardar se suma 1 caja y se descuentan <b>${p.uds_por_caja} frascos sueltos</b> del inventario.`);
  if (ok) agregarAlBorrador(p, 'caja');
}
async function armarPack() {
  const ok = await avisoEncajar('pack', 'Armar pack',
    'Vas a armar <b>1 Pack Variedades 3 × 300 g</b>.<br>Al guardar se suma 1 pack y se descuenta <b>1 frasco suelto</b> de Ulmo, de Bosque Nativo y de Quillay 300 g.');
  if (ok) agregarAlBorrador(E.productos.get('pack'), 'pack');
}
async function guardarEncajado(l) {
  if (l.unidad === 'desarmar') {
    const r = await rpc('op_desarmar', { p_producto: l.p.id, p_cajas: l.n, p_lote: pLote(l.lote) });
    avisosDe(r); registrar(true, `${l.p.nombre}: ${plural(l.n, 'caja desarmada', 'cajas desarmadas')} (+${l.n * l.p.uds_por_caja} frascos sueltos)${l.lote ? ' · ' + textoLoteElegido(l.lote) : ''}`, { op: r.operacion });
    return;
  }
  const r = l.unidad === 'pack' ? await rpc('op_armar_pack', { p_cantidad: l.n }) : await rpc('op_encajar', { p_producto: l.p.id, p_cajas: l.n, p_lote: pLote(l.lote) });
  avisosDe(r); registrar(true, `${l.p.nombre} +${plural(l.n, nombreUnidad(l, 1), nombreUnidad(l, 2))}${l.lote ? ' · ' + textoLoteElegido(l.lote) : ''}`, { op: r.operacion });
}

// ───────── Pedidos ─────────

// Un pedido pasa por tres estados: PENDIENTE (cargado, por armar) → POR RETIRAR (armado y embalado) → RETIRADO (salió del stock)
PANTALLAS.pedidos = async () => {
  app.innerHTML = guia('pedidos_v6', [
    '<b>Nuevo pedido</b> o <b>Subir factura</b> cargan el pedido: queda en <b>Pendientes por armar</b>.',
    '<b>Armar pedido</b>: pistoleas lo que vas juntando y queda apartado.',
    '<b>Retirado</b>, con el pedido completo, lo descuenta del stock. Lo que sale sin pedido va por <b>Retiro manual</b>.',
  ]) + `<div class="fila-botones"><button class="sec" data-ir="pedido">+ Nuevo pedido</button><button class="sec" data-ir="factura">+ Subir factura</button></div>
  <div id="lista"><p class="nota">Cargando…</p></div>`;
  const data = await consulta(sb.from('v_pedidos').select('*').eq('estado', 'por_retirar').order('creado_en'));
  // Solo los archivos de los pedidos por retirar (la lista completa crece sin fin y la base corta en 1000 filas)
  const archs = data.length ? await consulta(sb.from('pedido_archivos').select('pedido_id').is('quitado_en', null).in('pedido_id', data.map((p) => p.id))).catch(() => []) : [];
  const l = $('#lista'); if (!l) return;
  const nArch = (id) => archs.filter((a) => a.pedido_id === id).length;
  const ficha = (p) => {
    const total = p.cajas + p.unidades; const prep = p.cajas_prep + p.unidades_prep;
    return `<div class="pedido ${p.completo ? 'listo' : ''}">
      <button type="button" class="pedido-cabeza" data-ir="preparar" data-id="${p.id}">
      <b>${esc(p.etiqueta)}${nArch(p.id) ? ` <span class="chico">📎 ${plural(nArch(p.id), 'archivo', 'archivos')}</span>` : ''}</b>
      <span>${resumenCant(p.cajas, p.unidades)}</span>
      ${p.nota ? `<span class="chico">📝 ${esc(p.nota)}</span>` : ''}
      <span class="progreso">${p.completo ? 'Armado: listo para retirar' : `Armado ${prep} de ${total}`}</span></button>
      <div class="fila-botones pedido-acciones"><button type="button" class="${p.completo ? 'sec' : ''}" data-ir="preparar" data-id="${p.id}">📦 Armar pedido</button>
        <button type="button" class="${p.completo ? '' : 'sec'}" data-retirar="${p.id}" ${p.completo ? '' : 'disabled title="Primero hay que armarlo"'}>🚚 Retirado</button></div></div>`;
  };
  const pend = data.filter((p) => !p.completo); const listos = data.filter((p) => p.completo);
  l.innerHTML = `<div class="grupo ${pend.length ? 'alerta' : ''}">${pend.length ? '⏰ ' : ''}Pendientes por armar · ${pend.length}</div>
    <div class="lista">${pend.map(ficha).join('') || '<p class="nota">No hay pedidos por armar.</p>'}</div>
    <div class="grupo">📦 Por retirar (armados y embalados) · ${listos.length}</div>
    <div class="lista">${listos.map(ficha).join('') || '<p class="nota">No hay pedidos esperando retiro.</p>'}</div>`;
  l.querySelectorAll('[data-retirar]').forEach((b) => {
    b.onclick = () => encolar(() => retirar(Number(b.dataset.retirar), data.find((p) => p.id === Number(b.dataset.retirar))));
  });
};

PANTALLAS.preparar = async ({ id }) => {
  E.ctx.loteLinea = {};
  E.ctx.pend = null;
  app.innerHTML = `<h2 id="titPed">Cargando…</h2><p id="resPed" class="nota"></p>
  <section class="tarjeta archivos oculto" id="archPed"></section>` + guia('preparar_v8', [
    'Pistolea cada frasco (cambia la cantidad con <b>−</b> y <b>+</b>) o caja (cada lectura es una caja) a medida que lo juntas. Lo que no tiene código: <b>Búsqueda manual ▾</b>.',
    'Si necesitas frascos de una caja cerrada, toca <b>Desarmar una caja</b>.',
    'Con todo armado, toca <b>Retirado</b> cuando salga de la bodega.',
  ]) + `${htmlPistola('Armar pedido: pistolea cada frasco o caja', '', '<div id="pend"></div><p class="chico-accion"><button type="button" class="enlace chico" id="btnDesarmarPed">🔓 Desarmar una caja</button></p>')}
  <section class="tarjeta"><h3>Lo que lleva el pedido</h3><p class="chico" id="notaPed"></p><div id="packsPed"></div><table class="tabla" id="lineas"></table></section>
  <div class="separador-retiro"><button type="button" class="grande ancho" id="btnRetirar"><b>🚚 Retirado</b><span>Salió de la bodega: se descuenta del stock</span></button></div>
  <div class="fila-botones"><button type="button" class="sec mini oculto" id="btnEditarPed">Editar pedido</button><button type="button" class="sec mini oculto" id="btnCadena">Corregir cadena</button>
    <button type="button" class="peligro mini" id="btnAnularPed">Anular este pedido</button></div>`;
  E.sinGuardar = () => !!E.ctx.pend; E.continuar = 'Seguir armando';
  activarPistola((cod) => leerPreparar(id, cod),
    async (p) => { // elegido en Búsqueda manual: se usa la línea del pedido; si pide cajas y frascos de lo mismo, se pregunta cuál
      const ls = (E.ctx.lineas || []).filter((l) => l.producto_id === p.id);
      if (!ls.length) throw new Error(`${p.nombre} no está en este pedido`);
      const faltan = ls.filter((l) => l.faltan > 0); const opciones = faltan.length ? faltan : ls;
      let unidad = (opciones.find((x) => x.unidad === 'unidad') || opciones[0]).unidad;
      if (opciones.length > 1) {
        const r = await dialogo({ titulo: p.nombre, html: '<p>Este pedido lleva cajas y frascos sueltos de este producto. ¿Qué vas a sumar?</p>', aceptar: 'Una caja', cancelar: 'Un frasco' });
        unidad = r.ok ? 'caja' : 'unidad';
      }
      await sumarAlPedido(id, p, unidad);
    }, (p) => (E.ctx.lineas || []).some((l) => l.producto_id === p.id));
  $('#btnRetirar').onclick = () => encolar(async () => { await grabarPend(id); await retirar(id); });
  $('#btnDesarmarPed').onclick = () => encolar(async () => { await grabarPend(id); await desarmarEnPedido(); });
  $('#btnAnularPed').onclick = () => encolar(() => anularPedido(id));
  $('#btnEditarPed').onclick = () => ir('pedido', { id });
  $('#btnCadena').onclick = () => encolar(() => corregirCadena(id));
  await cargarPedido(id); await pintarArchivosPedido(id);
};

// Igual que en Envasar: el frasco queda esperando su cantidad (− +, Listo) y se graba al tocar Listo o al pistolear otro.
// Las cajas se graban al tiro, una por lectura. En el computador, un número + Enter en el recuadro fija la cantidad.
async function leerPreparar(id, cod) {
  if (E.ctx.pend && /^\d{1,5}$/.test(cod)) {
    const n = Number(cod); if (n < 1 || n > MAX_CANT) throw new Error('Escribe una cantidad de 1 o más.');
    E.ctx.pend.n = n; await grabarPend(id); return;
  }
  const { p, tipo } = buscarCodigo(cod);
  await sumarAlPedido(id, p, tipo === 'caja' ? 'caja' : 'unidad');
}
async function sumarAlPedido(id, p, unidad) {
  const pend = E.ctx.pend;
  const tieneLinea = (E.ctx.lineas || []).some((l) => l.producto_id === p.id && l.unidad === 'unidad');
  // Una caja cerrada en un pedido que pide frascos: no se abre sola (no siempre se usan todos sus frascos)
  if (unidad === 'caja' && tieneLinea && !(E.ctx.lineas || []).some((l) => l.producto_id === p.id && l.unidad === 'caja')) {
    await grabarPend(id);
    throw new Error(`Pistoleaste una caja de ${p.nombre}, pero este pedido lleva frascos sueltos. Si vas a sacar frascos de esa caja, toca «Desarmar una caja» y después pistolea los frascos.`);
  }
  if (unidad === 'unidad' && tieneLinea) {
    if (pend && pend.p.id === p.id) { pend.n = Math.min(MAX_CANT, pend.n + 1); pitido(true); pintarPend(id); return; }
    await grabarPend(id);
    E.ctx.pend = { p, unidad, n: 1 }; pitido(true); pintarPend(id); return;
  }
  await grabarPend(id);
  await preparar(id, p, unidad, false, 1);
}
// "Desarmar una caja" desde el pedido, sin volver al menú: la caja pasa a frascos sueltos (no entra sola al pedido);
// después se pistolean solo los frascos que lleva. Primero salen los productos que el pedido pide en frascos.
async function desarmarEnPedido() {
  const lineas = E.ctx.lineas || [];
  const conCaja = [...E.productos.values()].filter((p) => p.activo && p.caja_controlada).sort(ordenProductos);
  const enPedido = conCaja.filter((p) => lineas.some((l) => l.producto_id === p.id && l.unidad === 'unidad' && l.faltan > 0));
  const lista = [...enPedido, ...conCaja.filter((p) => !enPedido.includes(p))];
  const r = await dialogo({ titulo: '🔓 Desarmar una caja', aceptar: 'Desarmar',
    html: `<label>Producto<select class="dz-prod">${lista.map((p) => `<option value="${p.id}">${esc(p.nombre)} · caja de ${p.uds_por_caja}</option>`).join('')}</select></label>
      <details class="dz-lote-et lote-plegado"><summary class="chico">Lote de la caja: el más antiguo · <span class="enlace">cambiar</span></summary><select class="dz-lote sel-lote" aria-label="Lote de la caja"></select></details>
      <label>¿Cuántas cajas?<input class="dz-n" type="number" min="1" max="50" value="1" inputmode="numeric"></label>
      <p class="chico">La caja se descuenta del stock y sus frascos pasan a sueltos de ese lote. Después pistolea los frascos que lleva el pedido; los demás quedan sueltos en la bodega.</p>`,
    alAbrir: (d) => {
      const pintar = () => {
        const p = E.productos.get(d.querySelector('.dz-prod').value); const o = opcionesLote(p, 'caja', undefined, 1, false);
        d.querySelector('.dz-lote').innerHTML = o.html; d.querySelector('.dz-lote-et').classList.toggle('oculto', !conLote(p));
      };
      d.querySelector('.dz-prod').onchange = pintar; pintar();
    },
    alAceptar: (d) => ({ id: d.querySelector('.dz-prod').value, n: parseInt(d.querySelector('.dz-n').value, 10), lote: d.querySelector('.dz-lote').value }) });
  if (!r.ok) { enfocarScan(); return; }
  const p = E.productos.get(r.valor.id); const n = r.valor.n; const lote = conLote(p) ? r.valor.lote : '';
  if (!(n >= 1 && n <= 50)) throw new Error('Escribe cuántas cajas (de 1 a 50).');
  const res = await rpc('op_desarmar', { p_producto: p.id, p_cajas: n, p_lote: pLote(lote) });
  avisosDe(res); pitido(true);
  // Los frascos que se pistoleen ahora salen de ese lote
  const linea = lineas.find((l) => l.producto_id === p.id && l.unidad === 'unidad');
  if (linea && lote) E.ctx.loteLinea = { ...(E.ctx.loteLinea || {}), [linea.id]: lote };
  registrar(true, `${p.nombre}: ${plural(n, 'caja desarmada', 'cajas desarmadas')} (+${n * p.uds_por_caja} frascos sueltos${lote ? ', ' + textoLoteElegido(lote) : ''}). Pistolea los que lleva el pedido.`, { op: res.operacion });
  await cargarLotesSilencio(); if (E.pantalla === 'preparar') pintarPedido();
  enfocarScan();
}
async function grabarPend(id) {
  const pend = E.ctx.pend; if (!pend) return;
  E.ctx.pend = null; pintarPend(id);
  try { await preparar(id, pend.p, pend.unidad, false, pend.n); } catch (e) {
    if (!E.ctx.pend) { E.ctx.pend = pend; pintarPend(id); } // no se pierde la cantidad escrita: se corrige y se vuelve a grabar
    throw e;
  }
}
function pintarPend(id) {
  const c = $('#pend'); if (!c) return;
  const l = E.ctx.pend;
  if (!l) { c.innerHTML = ''; return; }
  const linea = (E.ctx.lineas || []).find((x) => x.producto_id === l.p.id && x.unidad === 'unidad');
  c.innerHTML = `<div class="pendiente-cant ${CLASE_VARIEDAD[l.p.variedad] || ''}">
    <div class="que"><b>${esc(l.p.nombre)}</b>${linea ? `<span class="chico">Faltan ${linea.faltan} en el pedido</span>` : ''}${linea ? htmlLoteLinea(linea) : ''}</div>
    <div class="cant-caja"><span class="etq">Cantidad</span>
      <div class="fila"><button type="button" class="sec paso" id="pMenos" aria-label="Uno menos">−</button>
        <input id="cantPedPend" type="text" inputmode="numeric" autocomplete="off" value="${l.n}" aria-label="Cantidad">
        <button type="button" class="sec paso" id="pMas" aria-label="Uno más">+</button>
        <button type="button" id="okPedPend">Listo</button><button type="button" class="cruz" id="noPedPend" aria-label="Quitar">×</button></div></div></div>`;
  activarLotesLinea(c);
  const i = $('#cantPedPend');
  const fijar = (n) => { if (Number.isInteger(n) && n >= 1 && n <= MAX_CANT) { l.n = n; i.value = n; } };
  $('#pMenos').onclick = () => fijar(l.n - 1);
  $('#pMas').onclick = () => fijar(l.n + 1);
  const pararPausa = cantidadConPausa(i, fijar);
  i.onkeydown = (ev) => {
    if (ev.key !== 'Enter') return;
    ev.preventDefault(); const v = i.value.trim();
    if (v.length >= 6) { pararPausa(); i.value = l.n; encolar(() => leerPreparar(id, v)); return; } // la pistola escribió aquí: es otro producto
    const n = Number(v); if (!Number.isInteger(n) || n < 1 || n > MAX_CANT) { aviso('Escribe una cantidad de 1 o más.', 'error'); return; }
    fijar(n); encolar(() => grabarPend(id)); enfocarScan();
  };
  $('#okPedPend').onclick = () => { const n = parseInt(i.value, 10); if (n >= 1 && n <= MAX_CANT) fijar(n); encolar(() => grabarPend(id)); enfocarScan(); };
  $('#noPedPend').onclick = () => { E.ctx.pend = null; pintarPend(id); enfocarScan(); };
}

// ───────── Archivos del pedido (inbound, etiquetas, Excel…) ─────────
// Se guardan en un espacio privado de la base: solo los abre quien entra con su cuenta de la bodega.
const nombreSeguro = (n) => String(n || 'archivo').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').slice(-80);
// archivos: [{ f: File, grupo }]
async function subirArchivosPedido(pedidoId, archivos) {
  let n = 0;
  for (const { f, grupo } of archivos) {
    if (f.size > 25 * 1024 * 1024) throw new Error(`${f.name} pesa más de 25 MB.`);
    const ruta = `${pedidoId}/${Date.now()}-${n}-${nombreSeguro(f.name)}`;
    const { error } = await sb.storage.from('pedidos').upload(ruta, f, { contentType: f.type || 'application/octet-stream', upsert: false });
    if (error) throw new Error(`No se pudo subir ${f.name}: ${mensaje(error)}`);
    await rpc('pedido_archivo_agregar', { p_pedido: pedidoId, p_nombre: f.name, p_ruta: ruta, p_tipo: f.type || null, p_tamano: f.size, p_grupo: grupo || 'otro' });
    n++;
  }
  return n;
}
const pesoTxt = (b) => (!b ? '' : b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${num(b / 1024 / 1024)} MB`);
async function descargarArchivo(a) {
  const { data, error } = await sb.storage.from('pedidos').createSignedUrl(a.ruta, 300, { download: a.nombre });
  if (error) throw new Error(mensaje(error));
  const link = document.createElement('a'); link.href = data.signedUrl; link.download = a.nombre; link.rel = 'noopener';
  document.body.appendChild(link); link.click(); link.remove();
}
async function pintarArchivosPedido(id) {
  const c = $('#archPed'); if (!c) return;
  let lista = [];
  try { lista = await consulta(sb.from('pedido_archivos').select('*').eq('pedido_id', id).is('quitado_en', null).order('subido_en')); } catch (e) { c.innerHTML = `<p class="nota">${esc(mensaje(e))}</p>`; return; }
  if (E.pantalla !== 'preparar' || E.ctx.id !== id) return;
  // Solo para descargar, separados por grupo (en Mercado Libre: listado de productos, bultos, códigos y frágil).
  // Se agregan o quitan en "Editar pedido", en la misma sección donde se subieron.
  c.classList.toggle('oculto', !lista.length);
  c.innerHTML = lista.length ? `<h3>📎 Archivos para descargar</h3>${htmlGruposArchivos(lista, (a) => `<li><button type="button" class="enlace" data-bajar="${a.id}">⬇ ${esc(a.nombre)}</button>
      <span class="chico">${esc(pesoTxt(a.tamano))}</span></li>`)}` : '';
  c.querySelectorAll('[data-bajar]').forEach((b) => { b.onclick = () => encolar(() => descargarArchivo(lista.find((a) => a.id === Number(b.dataset.bajar)))); });
}
// Grupos de archivos: así la Pipa no ve todo junto
const GRUPOS_ARCHIVO = [['inbound', '📋 Listado de productos (inbound)'], ['bultos', '📦 Etiquetas de bultos'], ['fragil', '🏷️ Códigos y frágil'], ['otro', '📄 Archivos']];
function htmlGruposArchivos(lista, filaHtml) {
  const de = (g) => lista.filter((a) => (a.grupo || 'otro') === g);
  const usados = GRUPOS_ARCHIVO.filter(([g]) => de(g).length);
  return usados.map(([g, titulo]) => `<div class="grupo-archivos">${usados.length > 1 || g !== 'otro' ? `<h4>${titulo}</h4>` : ''}<ul class="lista-archivos">${de(g).map(filaHtml).join('')}</ul></div>`).join('');
}

// Facturas: se corrige solo la cadena (y el CD en Líder); el resto viene del XML
async function corregirCadena(id) {
  const p = E.ctx.pedido; if (!p) return;
  const r = await dialogo({ titulo: `Corregir cadena · ${p.etiqueta}`, aceptar: 'Guardar',
    html: `<label>Cadena<select class="dlg-cadena">${Object.entries(CADENAS).map(([k, n]) => `<option value="${k}" ${p.cadena === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
      <label>CD (solo Líder)<select class="dlg-cd"><option value="">—</option>${Object.entries(CDS).map(([k, n]) => `<option value="${k}" ${p.cd === k ? 'selected' : ''}>${n}</option>`).join('')}</select></label>`,
    alAceptar: (f) => ({ cadena: f.querySelector('.dlg-cadena').value, cd: f.querySelector('.dlg-cd').value || null }) });
  if (!r.ok) return;
  if (r.valor.cadena === 'lider' && !r.valor.cd) throw new Error('En Líder hay que elegir el CD.');
  await rpc('corregir_cadena', { p_pedido: id, p_cadena: r.valor.cadena, p_cd: r.valor.cadena === 'lider' ? r.valor.cd : null });
  pitido(true); aviso('Cadena corregida.', 'ok');
  await cargarPedido(id);
}

async function cargarPedido(id) {
  const [p, l] = await Promise.all([
    consulta(sb.from('v_pedidos').select('*').eq('id', id).single()),
    consulta(sb.from('v_pedido_lineas').select('*').eq('pedido_id', id).order('orden')),
    cargarLotesSilencio(),
  ]);
  if (E.pantalla !== 'preparar' || E.ctx.id !== id) return;
  E.ctx.pedido = p; E.ctx.lineas = l;
  pintarPedido();
}

// Lote con que se arma cada línea del pedido: lo elegido en su cajita, o el sugerido (el más antiguo con stock)
function loteDeLinea(l, p) {
  if (!l || !conLote(p)) return '';
  return opcionesLote(p, l.unidad === 'caja' ? 'caja' : 'unidad', (E.ctx.loteLinea || {})[l.id]).valor;
}
function htmlLoteLinea(l) {
  const p = E.productos.get(l.producto_id);
  if (!conLote(p) || l.faltan <= 0 || E.ctx.pedido?.estado !== 'por_retirar') return '';
  const u = l.unidad === 'caja' ? 'caja' : 'unidad';
  const o = opcionesLote(p, u, (E.ctx.loteLinea || {})[l.id]);
  return plegarLote(o, opcionesLote(p, u).valor, `<span class="chico">Lote</span><select class="sel-lote" data-lote-l="${l.id}" aria-label="Lote de ${esc(l.producto)}">${o.html}</select>`);
}
function activarLotesLinea(c) {
  c.querySelectorAll('[data-lote-l]').forEach((s) => {
    s.onchange = () => {
      E.ctx.loteLinea = { ...(E.ctx.loteLinea || {}), [s.dataset.loteL]: s.value };
      document.querySelectorAll(`[data-lote-l="${s.dataset.loteL}"]`).forEach((x) => { x.value = s.value; });
      enfocarScan();
    };
  });
}

const tieneCodigo = (prod, unidad) => [...E.codigos.values()].some((c) => c.producto_id === prod && c.tipo === unidad);

function pintarPedido() {
  const p = E.ctx.pedido; const ls = E.ctx.lineas; if (!p || !$('#lineas')) return;
  const total = p.cajas + p.unidades; const prep = p.cajas_prep + p.unidades_prep;
  $('#titPed').textContent = p.etiqueta;
  const estado = p.estado === 'retirado' ? 'RETIRADO' : p.estado === 'anulado' ? 'ANULADO' : p.completo ? 'Armado: por retirar' : 'Pendiente: por armar';
  $('#resPed').textContent = `${resumenCant(p.cajas, p.unidades)} · armado ${prep} de ${total} · ${estado}`;
  const abierto = p.estado === 'por_retirar';
  $('#btnRetirar').classList.toggle('oculto', !abierto);
  $('#btnDesarmarPed').closest('p').classList.toggle('oculto', !abierto);
  $('#btnRetirar').disabled = !p.completo;
  $('#btnRetirar').querySelector('span').textContent = p.completo ? 'Salió de la bodega: se descuenta del stock' : `Se activa cuando el pedido esté armado (van ${prep} de ${total})`;
  $('#btnAnularPed').classList.toggle('oculto', !abierto);
  $('#btnEditarPed').classList.toggle('oculto', !abierto || p.tipo !== 'pedido');
  $('#btnCadena').classList.toggle('oculto', !abierto || p.destino !== 'supermercado');
  $('#btnAnularPed').textContent = p.tipo === 'factura' ? 'Anular esta factura' : 'Anular este pedido';
  // Packs pedidos: ya están sumados en la tabla; esto dice cómo juntarlos al embalar
  $('#packsPed').innerHTML = (p.destino === 'creado_en_chile' ? `<p class="recordatorio">📌 ${esc(RECORDATORIO_CECH)}</p>` : '')
    + ((p.packs || []).length ? `<p class="packs-pedido">🎁 <b>Packs:</b> ${esc(textoPacks(p.packs))}<br><span class="chico">Ya están sumados abajo, frasco por frasco. Júntalos así al embalar.</span></p>` : '')
    + ((p.reparto || []).length ? `<h4>Cuánto va a cada tienda</h4>${htmlReparto(p.reparto)}<p class="chico">La tabla de abajo es el total. Sepáralo así al embalar${p.reparto.some((t) => esPortal(t.tienda)) ? '; lo marcado con ⚠ lleva la etiqueta de Falabella' : ''}.</p>` : '');
  $('#notaPed').innerHTML = p.nota ? `📝 ${esc(p.nota)}` : '';
  $('#lineas').innerHTML = '<tr><th>Producto</th><th class="num">Pide</th><th class="num">Listo</th></tr>' + ls.map((l) =>
    `<tr class="${l.faltan === 0 ? 'ok' : ''}"><td>${esc(l.producto)}${htmlLoteLinea(l)}</td><td class="num">${plural(l.cantidad, l.unidad === 'caja' ? 'caja' : 'unidad', l.unidad === 'caja' ? 'cajas' : 'unidades')}</td><td class="num">${l.preparado}</td></tr>`).join('');
  activarLotesLinea($('#lineas'));
}

async function preparar(id, p, unidad, desarmar = false, cantidad = 1) {
  let r;
  const lote = loteDeLinea((E.ctx.lineas || []).find((x) => x.producto_id === p.id && x.unidad === unidad), p);
  try {
    r = await rpc('op_preparar', { p_pedido: id, p_producto: p.id, p_unidad: unidad, p_cantidad: cantidad, p_desarmar: desarmar, p_encajar: false, p_lote: pLote(lote) });
  } catch (e) {
    if (e.codigo === 'FALTAN_SUELTAS' && !desarmar) {
      pitido(false);
      if (await confirmar(e.message, { titulo: 'Faltan frascos sueltos', aceptar: 'Sí, desarmar' })) return preparar(id, p, unidad, true, cantidad);
      throw new Error(`${p.nombre}: no se pistoleó (no se desarmó la caja)`);
    }
    throw e;
  }
  avisosDe(r);
  if (E.pantalla === 'preparar' && E.ctx.id === id && E.ctx.lineas) {
    const i = E.ctx.lineas.findIndex((x) => x.id === r.linea.id); if (i >= 0) E.ctx.lineas[i] = r.linea;
    E.ctx.pedido = r.pedido; pintarPedido();
  }
  registrar(true, `${p.nombre} +${cantidad} ${unidad === 'caja' ? (cantidad > 1 ? 'cajas' : 'caja') : (cantidad > 1 ? 'unidades' : 'unidad')}${lote ? ' · ' + textoLoteElegido(lote) : ''}${r.linea.faltan ? ` · faltan ${r.linea.faltan}` : ' · completo'}`,
    { op: r.operacion, alDeshacer: () => cargarPedido(id) });
  cargarLotesSilencio().then(() => { if (E.pantalla === 'preparar' && E.ctx.id === id) pintarPedido(); }); // lo que queda en cada lote
  if (r.pedido.completo) aviso('Pedido armado: pasa a «Por retirar».', 'ok');
}

// "Retirado": solo con el pedido armado completo (lo que sale sin pedido va por Retiro manual)
async function retirar(id, p = E.ctx.pedido) {
  if (!p) return;
  const total = p.cajas + p.unidades; const prep = p.cajas_prep + p.unidades_prep;
  if (!p.completo) throw new Error(`${p.etiqueta}: primero hay que armarlo (van ${prep} de ${total}). Toca «Armar pedido» y pistolea lo que lleva.`);
  if (!(await confirmar(`${p.etiqueta} salió de la bodega. Se descuenta del stock.`, { titulo: '¿Confirmas el retiro?', aceptar: 'Sí, salió' }))) return;
  const r = await rpc('op_retirar', { p_pedido: id });
  avisosDe(r); pitido(true);
  aviso(`${p.etiqueta}: retirado`, 'ok', { texto: 'Deshacer', fn: () => encolar(async () => {
    if (!(await confirmar(`${p.etiqueta} vuelve a quedar pendiente en Pedidos.`, { titulo: '¿Deshacer el retiro?', aceptar: 'Sí, deshacer' }))) return;
    await rpc('op_anular', { p_operacion: r.operacion, p_motivo: `Retiro deshecho al momento por ${E.nombre}` });
    aviso('Retiro deshecho: el pedido vuelve a quedar pendiente en Pedidos.', 'ok');
    if (E.pantalla === 'pedidos') ir('pedidos', {}, { historial: false });
  }) });
  if (E.pantalla === 'pedidos') ir('pedidos', {}, { historial: false }); else volverAPantalla('pedidos');
}

// Vuelve a la pantalla de arriba sin dejar en el historial la que ya no sirve (pedido retirado o anulado)
function volverAPantalla(p, ctx = {}) {
  if (history.state && history.state.desde === p) history.back(); else ir(p, ctx, { reemplazar: true });
}

async function anularPedido(id) {
  const p = E.ctx.pedido; if (!p) return;
  if (!(await confirmar(`${p.etiqueta} se anula y su stock queda libre.`, { titulo: '¿Anular este pedido?', aceptar: 'Sí, anular' }))) return;
  await rpc('anular_pedido', { p_pedido: id, p_motivo: `Anulado por ${E.nombre}` });
  pitido(true); aviso(`${p.etiqueta}: anulado. Su stock queda libre.`, 'ok');
  volverAPantalla('pedidos');
}

// ───────── Packs ─────────
// Todos los packs que se venden: los de la web (mailemu.cl) y los de las publicaciones de Mercado Libre, sin extras
// (revisado el 19-11-2026). Al cargar el pedido se desarman en frascos y se suman (regla del 10-11-2026); el pedido guarda
// además qué packs lleva, para que la Pipa los junte al embalar. La cajita Sabores 3 × 300 g es un producto propio (con código).
const PRODUCTO_DE = {
  ulmo: { 300: 'u300', 500: 'u500', 550: 'u550', 1000: 'u1000', 5600: 'balde_u' },
  bosque_nativo: { 300: 'bn300', 500: 'bn500', 550: 'bn550', 1000: 'bn1000', 5600: 'balde_bn' },
  quillay: { 300: 'q300', 500: 'q500', 550: 'q550', 1000: 'q1000', 5600: 'balde_q' },
};
const CORTO = { ulmo: 'Ulmo', bosque_nativo: 'Bosque Nativo', quillay: 'Quillay' };
const FORMATOS_PACK = [[300, '300 g'], [500, '500 g'], [550, '550 g'], [1000, '1 kg']];
// Mezclas [Ulmo, Bosque Nativo, Quillay]. Web: 8 por formato en 300 g (la 1-1-1 es la cajita), 550 g y 1 kg. Meli: Mix 4 Un. 500 g.
const MEZCLAS = { 300: [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 2, 0], [2, 1, 0], [2, 2, 0], [2, 2, 2]],
  500: [[2, 2, 0]],
  550: [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 2, 0], [2, 1, 0], [2, 2, 0], [1, 1, 1], [2, 2, 2]],
  1000: [[1, 1, 0], [1, 0, 1], [0, 1, 1], [1, 2, 0], [2, 1, 0], [2, 2, 0], [1, 1, 1], [2, 2, 2]] };
// Packs de una variedad (solo Mercado Libre): cuántos frascos por pack
const UNA_VARIEDAD = { ulmo: { 500: [3, 4, 10], 550: [3, 5, 12], 1000: [3, 5, 10] },
  bosque_nativo: { 500: [3, 4, 10], 550: [3, 5, 12], 1000: [3, 5, 10] }, quillay: { 1000: [3] } };
const PACKS = [{ id: 'cajita', gramos: 300, nombre: 'Pack Sabores 3 × 300 g (cajita de regalo)', corto: 'Cajita Sabores (1 Ulmo + 1 Bosque Nativo + 1 Quillay)', items: [{ producto: 'pack', cantidad: 1 }] }];
FORMATOS_PACK.forEach(([g, etiqueta]) => {
  MEZCLAS[g].forEach(([u, b, q]) => {
    const corto = [u && `${u} Ulmo`, b && `${b} Bosque Nativo`, q && `${q} Quillay`].filter(Boolean).join(' + ');
    PACKS.push({ id: `${g}-${u}-${b}-${q}`, gramos: g, corto, nombre: `${corto} · ${etiqueta}`, mezcla: true,
      items: [['ulmo', u], ['bosque_nativo', b], ['quillay', q]].filter(([, n]) => n).map(([v, n]) => ({ producto: PRODUCTO_DE[v][g], cantidad: n })) });
  });
  Object.entries(UNA_VARIEDAD).forEach(([v, porG]) => (porG[g] || []).forEach((n) => {
    PACKS.push({ id: `${g}-x${n}-${v}`, gramos: g, corto: `${n} ${CORTO[v]}`, nombre: `Pack ${n} ${CORTO[v]} · ${etiqueta}`, items: [{ producto: PRODUCTO_DE[v][g], cantidad: n }] });
  }));
});
const packPorId = (id) => PACKS.find((p) => p.id === id);
const textoPacks = (packs) => (packs || []).map((x) => `${x.cantidad} × ${x.nombre}`).join(' · ');

// ───────── Reconocer productos por su nombre (Mercado Libre, Creado en Chile) ─────────
// Devuelve { pack, cantidad } o { producto, cantidad } por cada unidad pedida, o { motivo } si no se entiende.
function reconocerNombre(texto) {
  const n = norm(texto);
  let g = null;
  if (/balde|5[,.]6\s?kg/.test(n)) g = 5600;
  else if (/\b1kg\b|\b1000\s?g/.test(n)) g = 1000;
  else { const m = n.match(/\b(300|500|550)\s?(g|gr|grs)\b/); if (m) g = Number(m[1]); }
  if (/sabores|regalo/.test(n) && (g === 300 || !g)) return { pack: 'cajita' };
  if (!g) return { motivo: 'No se reconoce el formato (300 g, 500 g, 550 g, 1 kg o balde).' };
  let N = 1;
  const mN = n.match(/pack\s*(?:mix\s*)?(\d+)\s*u/) || n.match(/pack\s*x\s*(\d+)/);
  if (mN) N = Number(mN[1]);
  const VARS = [['ulmo', /ulmo/], ['bosque_nativo', /bosque nativo/], ['quillay', /quillay/]];
  let vars = VARS.filter(([, re]) => re.test(n)).map(([v]) => v);
  if (!vars.length && /multifloral/.test(n)) vars = ['bosque_nativo']; // "Miel Multifloral" = Bosque Nativo
  const comp = {};
  [['ulmo', /(\d+)\s*(?:de\s*)?ulmo/], ['bosque_nativo', /(\d+)\s*(?:de\s*)?bosque nativo/], ['quillay', /(\d+)\s*(?:de\s*)?quillay/]]
    .forEach(([v, re]) => { const m = n.match(re); if (m) comp[v] = Number(m[1]); });
  let porVar = {};
  if (Object.keys(comp).length) porVar = comp;
  else if (!vars.length && /mix/.test(n)) porVar = { ulmo: N / 2, bosque_nativo: N / 2 };
  else if (vars.length === 1) porVar = { [vars[0]]: N };
  else if (vars.length > 1) {
    if (N % vars.length) return { motivo: `No se puede repartir ${N} frascos entre ${vars.length} variedades.` };
    vars.forEach((v) => { porVar[v] = N / vars.length; });
  } else return { motivo: 'No dice la variedad.' };
  const u = porVar.ulmo || 0; const b = porVar.bosque_nativo || 0; const q = porVar.quillay || 0;
  if (g === 300 && u === 1 && b === 1 && q === 1) return { pack: 'cajita' };
  const ent = Object.entries(porVar);
  if (ent.length > 1) return packPorId(`${g}-${u}-${b}-${q}`) ? { pack: `${g}-${u}-${b}-${q}` } : { motivo: 'Esa mezcla no es uno de los packs.' };
  const [v, c] = ent[0];
  if (c === 1) return PRODUCTO_DE[v][g] && E.productos.has(PRODUCTO_DE[v][g]) ? { producto: PRODUCTO_DE[v][g] } : { motivo: `No existe ${CORTO[v]} en ese formato.` };
  return packPorId(`${g}-x${c}-${v}`) ? { pack: `${g}-x${c}-${v}` } : { motivo: `No hay pack de ${c} ${CORTO[v]} en ese formato.` };
}

// ───────── Inbound de Mercado Libre (PDF del envío a Full) ─────────
// Cada producto trae un Código ML fijo; se reconoce por ese código y, si es nuevo, por el título de la publicación.
const CODIGOS_ML = {
  VZQG50881: { producto: 'u1000' }, DSNL51685: { producto: 'u550' }, CYGP89145: { producto: 'u500' },
  PKQI52303: { producto: 'bn1000' }, SHSQ53752: { producto: 'bn550' }, ZEAO88331: { producto: 'bn500' },
  FTNE71476: { producto: 'q1000' }, DTCY24730: { producto: 'q550' },
  FKXI51659: { producto: 'balde_u' }, NIFA43456: { producto: 'balde_bn' }, GFLW51072: { producto: 'balde_bn' }, BYWR76367: { producto: 'balde_q' },
  WIPD86402: { pack: 'cajita' },
  FCOM51188: { pack: '1000-x3-ulmo' }, DEID52728: { pack: '1000-x3-bosque_nativo' }, NWVE17540: { pack: '1000-x3-quillay' },
  ZUFA42755: { pack: '1000-1-1-0' }, CHBW08978: { pack: '1000-1-1-0' }, REAB98614: { pack: '1000-0-1-1' },
  TVKG17160: { pack: '1000-1-1-1' }, QRSG64564: { pack: '1000-2-2-0' },
  RHLZ96255: { pack: '550-1-1-0' }, PDSG24753: { pack: '550-1-1-1' },
};
const cargarScript = (src) => new Promise((ok, mal) => {
  if (document.querySelector(`script[src="${src}"]`)) { ok(); return; }
  const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => mal(new Error('No se pudo cargar el lector. Revisa la conexión.')); document.head.appendChild(s);
});
async function leerInboundML(archivo) {
  const base = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  await cargarScript(base + 'pdf.min.js');
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.js';
  const pdf = await window.pdfjsLib.getDocument({ data: await archivo.arrayBuffer() }).promise;
  const items = []; let envio = null;
  for (let p = 1; p <= pdf.numPages; p++) {
    const tc = await (await pdf.getPage(p)).getTextContent();
    const tx = tc.items.filter((i) => i.str.trim()).map((i) => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
    const m = tx.map((t) => t.s).join(' ').match(/Env[ií]o\s*#\s*(\d+)/); if (m) envio = m[1];
    const cab = tx.find((t) => /^UNIDADES$/i.test(t.s)); if (!cab) continue;
    const nums = tx.filter((t) => /^\d+$/.test(t.s) && Math.abs(t.x - cab.x) < 45 && t.y < cab.y);
    const codigos = tx.filter((t) => /C[oó]digo ML:/i.test(t.s)).sort((a, b) => b.y - a.y);
    codigos.forEach((c, k) => {
      const cod = (c.s.match(/C[oó]digo ML:\s*([A-Z0-9]+)/i) || [])[1] || (tx.find((t) => t.y === c.y && t.x > c.x && /^[A-Z]{4}\d{5}$/.test(t.s)) || {}).s;
      const abajo = codigos[k + 1] ? codigos[k + 1].y : -1;
      const titulo = tx.filter((t) => t.y < c.y && t.y > abajo && t.x < cab.x - 10 && !/^(SKU|SUPERMERCADO|C[oó]digo|N\/A|-)/i.test(t.s) && !/^[A-Z0-9-]{4,}$/.test(t.s))
        .sort((a, b) => b.y - a.y || a.x - b.x).map((t) => t.s).join(' ').replace(/\b\d{8,}\b|SKU:\s*\S+/g, '').replace(/\s+-\s*$/, '').replace(/\s+/g, ' ').trim();
      const num = nums.filter((t) => t.y <= c.y + 6 && t.y > abajo).sort((a, b) => Math.abs(a.y - c.y) - Math.abs(b.y - c.y))[0];
      items.push({ codigo: cod, titulo, unidades: num ? Number(num.s) : 0 });
    });
  }
  return { envio, items: items.map((it) => ({ ...it, ...(CODIGOS_ML[it.codigo] || reconocerNombre(it.titulo)), porCodigo: !!CODIGOS_ML[it.codigo] })) };
}

// ───────── Excel de Creado en Chile ─────────
// Sirven dos formatos: la tabla de reposición (productos en filas, tiendas en columnas) y el reporte por orden
// (columnas Producto, Localidad o Sucursal, Cantidad).
const RECORDATORIO_CECH = 'Los pedidos de Creado en Chile deben ir con palito y separadores. Y las que van a «Portal LD» tienen que ir con la etiqueta de Falabella tapando el código de barras de Mailemu.';
const esPortal = (tienda) => /portal/i.test(tienda);
async function leerExcelCech(archivo) {
  await cargarScript('https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js');
  const wb = window.XLSX.read(await archivo.arrayBuffer(), { type: 'array' });
  const filas = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })
    .map((f) => f.map((c) => String(c).trim())).filter((f) => f.some((c) => c));
  const celdas = []; // [nombre del producto, tienda, cantidad]
  const iCab = filas.findIndex((f) => f.some((c) => /^producto$/i.test(c)) && f.some((c) => /^cantidad$/i.test(c)));
  if (iCab >= 0) {
    const cab = filas[iCab].map((c) => norm(c));
    const cP = cab.indexOf('producto'); const cC = cab.indexOf('cantidad');
    const cL = cab.indexOf('localidad'); const cS = cab.indexOf('sucursal');
    filas.slice(iCab + 1).forEach((f) => celdas.push([f[cP], (cL >= 0 && f[cL]) || (cS >= 0 && f[cS]) || 'Creado en Chile', Number(String(f[cC]).replace(',', '.'))]));
  } else {
    // Tabla: la fila de tiendas es la primera que tiene varias celdas de texto después de la primera columna
    const iT = filas.findIndex((f) => f.slice(1).filter((c) => c && isNaN(Number(c))).length >= 1);
    if (iT < 0) throw new Error('No encontré las tiendas en el Excel.');
    const tiendas = filas[iT];
    filas.slice(iT + 1).forEach((f) => tiendas.forEach((t, j) => {
      if (j === 0 || !t || /^total/i.test(t) || /^total/i.test(f[0])) return;
      celdas.push([f[0], t, Number(String(f[j]).replace(',', '.'))]);
    }));
  }
  const reparto = new Map(); const malos = new Map();
  celdas.forEach(([nombre, tienda, cant]) => {
    if (!nombre || !(cant > 0) || /devoluci/i.test(tienda)) return;
    const r = reconocerNombre(nombre);
    if (r.motivo) { malos.set(nombre, r.motivo); return; }
    const producto = r.pack ? packPorId(r.pack).items[0].producto : r.producto;
    const veces = r.pack ? packPorId(r.pack).items[0].cantidad : 1;
    if (r.pack && packPorId(r.pack).items.length > 1) { malos.set(nombre, 'Es un pack mezclado: agrégalo en Packs.'); return; }
    const t = tienda.replace(/^\d+\.\s*/, '').trim();
    if (!reparto.has(t)) reparto.set(t, new Map());
    const m = reparto.get(t); m.set(producto, (m.get(producto) || 0) + cant * veces);
  });
  return { reparto: [...reparto.entries()].map(([tienda, m]) => ({ tienda, lineas: [...m.entries()].map(([producto, cantidad]) => ({ producto, cantidad })) })),
    malos: [...malos.entries()] };
}
// Tabla del reparto por tienda (se usa al cargar y al armar)
function htmlReparto(reparto) {
  const prods = [...new Set(reparto.flatMap((t) => t.lineas.map((l) => l.producto)))].map((id) => E.productos.get(id) || { id, nombre: id }).sort(ordenProductos);
  const cant = (t, id) => (t.lineas.find((l) => l.producto === id) || {}).cantidad || '';
  return `<div class="tabla-scroll"><table class="tabla compacta reparto"><tr><th>Producto</th>${reparto.map((t) => `<th class="num${esPortal(t.tienda) ? ' portal' : ''}">${esc(t.tienda)}${esPortal(t.tienda) ? ' ⚠' : ''}</th>`).join('')}<th class="num">Total</th></tr>
    ${prods.map((p) => `<tr><td><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i>${esc(p.nombre)}</td>${reparto.map((t) => `<td class="num${esPortal(t.tienda) ? ' portal' : ''}">${cant(t, p.id)}</td>`).join('')}
      <td class="num"><b>${reparto.reduce((a, t) => a + (Number(cant(t, p.id)) || 0), 0)}</b></td></tr>`).join('')}</table></div>`;
}

// ───────── Nuevo pedido ─────────

// Nuevo pedido, o edición de uno existente si viene { id }
PANTALLAS.pedido = async ({ id } = {}) => {
  E.ctx.np = { destino: null, cadena: null, cd: null, editar: id || null, reparto: null, archivos: [], existentes: [] };
  const productos = [...E.productos.values()].filter((p) => p.activo && p.id !== 'pack' && !p.liquida).sort(ordenProductos);
  const filaProd = (p) => `<tr><td><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i>${esc(p.nombre)}</td>
      <td class="num">${p.caja_controlada ? `<input type="number" min="0" inputmode="numeric" data-np="${p.id}" data-unidad="caja" placeholder="cajas" aria-label="Cajas de ${esc(p.nombre)}">` : '<span class="chico">—</span>'}</td>
      <td class="num"><input type="number" min="0" inputmode="numeric" data-np="${p.id}" data-unidad="unidad" placeholder="${unidadDe(p)[1]}" aria-label="Unidades de ${esc(p.nombre)}"></td></tr>`;
  const filaPack = (k) => `<tr><td>${esc(k.corto)}</td>
      <td class="num"><input type="number" min="0" inputmode="numeric" data-pack="${k.id}" placeholder="packs" aria-label="Cantidad de ${esc(k.nombre)}"></td></tr>`;
  const bloque = (g, etiqueta) => {
    const mez = PACKS.filter((k) => k.gramos === g && k.mezcla); const una = PACKS.filter((k) => k.gramos === g && !k.mezcla && k.id !== 'cajita');
    return `<div><h4>${etiqueta}</h4><table class="tabla compacta">${g === 300 ? filaPack(PACKS[0]) : ''}${mez.map(filaPack).join('')}
      ${una.length ? `<tr><th colspan="2" class="sub">Una variedad</th></tr>${una.map(filaPack).join('')}` : ''}</table></div>`;
  };
  app.innerHTML = (id ? '<p class="aviso-inicio" id="npEditando">Cargando el pedido…</p>' : '') + guia('pedido_v8', [
    'Elige a quién va.',
    '<b>Mercado Libre</b>: sube el PDF del inbound y sus etiquetas. <b>Creado en Chile</b>: sube su Excel. La app agrega los productos sola.',
    'Los demás: pistolea, elige en <b>Búsqueda manual ▾</b> o escribe las cantidades en <b>Productos</b> y <b>Packs</b>.',
    'Crear el pedido solo lo carga; el stock se aparta al armarlo.',
  ]) + `<section class="tarjeta"><h3>¿A quién va?</h3><div id="npDestino"></div></section>
  <div id="npArchivo"></div>
  <details class="tarjeta desplegable" id="secProd" open><summary><b>Productos</b> <span class="chico" id="sumProd"></span></summary>
    <table class="tabla compacta"><tr><th>Producto</th><th class="num">Cajas</th><th class="num">Unidades</th></tr>${productos.map(filaProd).join('')}</table></details>
  <details class="tarjeta desplegable" id="secPacks"><summary><b>Packs</b> <span class="chico" id="sumPacks"></span></summary>
    <div class="packs-grid">${FORMATOS_PACK.map(([g, e]) => bloque(g, e)).join('')}</div></details>
  <section class="tarjeta"><label>Nota (opcional)<input id="npNota" placeholder="Ej.: n.º de envío a Full"></label></section>
  <section class="tarjeta total-pedido"><h3>Total del pedido</h3><div id="npTotal"></div><p id="npResumen" class="nota"></p></section>
  <button type="button" class="grande ancho" id="npCrear" disabled><b>Crear pedido</b><span>Queda pendiente en Pedidos, por armar</span></button>
  <datalist id="clientes"></datalist>`;
  if (id) {
    // Cargar el pedido: los packs guardados vuelven a su sección y lo demás a Productos
    const [p, ls, archs] = await Promise.all([
      consulta(sb.from('v_pedidos').select('*').eq('id', id).single()),
      consulta(sb.from('v_pedido_lineas').select('*').eq('pedido_id', id)),
      consulta(sb.from('pedido_archivos').select('*').eq('pedido_id', id).is('quitado_en', null).order('subido_en')).catch(() => []),
    ]);
    if (E.pantalla !== 'pedido' || E.ctx.np.editar !== id) return;
    E.ctx.np.existentes = archs;
    if (p.tipo !== 'pedido' || p.estado !== 'por_retirar') { ir('preparar', { id }, { reemplazar: true }); return; }
    Object.assign(E.ctx.np, { destino: p.destino, cadena: p.cadena, cd: p.cd, cliente: p.cliente || '', reparto: p.reparto || null });
    const deLosPacks = new Map();
    (p.packs || []).forEach((x) => {
      const k = packPorId(x.pack); const i = app.querySelector(`[data-pack="${x.pack}"]`); if (!k || !i) return;
      i.value = x.cantidad; k.items.forEach((it) => deLosPacks.set(it.producto, (deLosPacks.get(it.producto) || 0) + it.cantidad * x.cantidad));
    });
    ls.forEach((l) => {
      const resto = l.unidad === 'unidad' ? l.cantidad - (deLosPacks.get(l.producto_id) || 0) : l.cantidad;
      if (resto <= 0) return;
      // La cajita de 300 g se pide desde Packs
      const i = l.producto_id === 'pack' ? app.querySelector('[data-pack="cajita"]') : app.querySelector(`[data-np="${l.producto_id}"][data-unidad="${l.unidad}"]`);
      if (!i) return;
      if (l.producto_id === 'pack') { i.value = (parseInt(i.value, 10) || 0) + resto; $('#secPacks').open = true; } else i.value = resto;
    });
    if ((p.packs || []).length) $('#secPacks').open = true;
    $('#npNota').value = p.nota || '';
    $('#npEditando').innerHTML = `Editando <b>${esc(p.etiqueta)}</b>. Cambia lo que necesites y aprieta Guardar cambios. No se puede bajar una cantidad por debajo de lo ya pistoleado.`;
    $('#npCrear').innerHTML = '<b>Guardar cambios</b><span>El pedido sigue pendiente en Pedidos</span>';
    const t = $('#cab .titulo'); if (t) t.textContent = 'Editar pedido';
  }
  pintarDestino(); pintarArchivo();
  app.querySelectorAll('[data-np], [data-pack]').forEach((i) => {
    i.oninput = () => { actualizarResumenPedido(); pintarPistoleadosNp(); };
    // Si la pistola escribe en una casilla de cantidad (13 números + Enter), es un producto: se devuelve el valor y se suma el pistoleado
    i.onfocus = () => { i.dataset.antes = i.value; };
    i.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || i.value.length < 8 || !$('#scan')) return;
      ev.preventDefault(); const v = i.value.trim(); const cod = codigoDesde(v);
      // Lo que estaba escrito antes del código (ej.: "10" + código) vuelve a la casilla
      i.value = cod !== v && v.endsWith(cod) ? v.slice(0, v.length - cod.length) : i.dataset.antes || ''; actualizarResumenPedido();
      encolar(async () => { const { p, tipo } = buscarCodigo(cod); sumarPistoleadoAlPedido(p, tipo === 'caja' ? 'caja' : 'unidad'); });
    };
  });
  actualizarResumenPedido();
  // Aviso al salir si se escribió algo y no se creó (o guardó) el pedido
  const foto = () => JSON.stringify([lineasPedido(), packsPedido(), ($('#npNota') || {}).value, E.ctx.np.archivos.length]);
  const inicial = foto(); E.sinGuardar = () => !!$('#npCrear') && foto() !== inicial; E.continuar = 'Seguir con el pedido';
  $('#npCrear').onclick = () => encolar(id ? guardarEdicionPedido : crearPedido);
  const cl = await consulta(sb.from('v_clientes').select('*').order('ultimo', { ascending: false }).limit(200)).catch(() => []);
  const dl = $('#clientes'); if (dl) dl.innerHTML = cl.map((c) => `<option value="${esc(c.cliente)}">`).join('');
};

// Un producto pistoleado en Nuevo pedido suma 1 en su casilla (la cajita de 300 g, en Packs).
// Elegido en Búsqueda manual (manual = true) no suma nada: aparece en la lista de arriba con el cursor en su cantidad, para escribirla.
function sumarPistoleadoAlPedido(p, unidad, manual = false) {
  const sel = p.id === 'pack' ? '[data-pack="cajita"]' : `[data-np="${p.id}"][data-unidad="${unidad === 'caja' && p.caja_controlada ? 'caja' : 'unidad'}"]`;
  if (!app.querySelector(sel)) throw new Error(`${p.nombre} no está en la lista de productos.`);
  (E.ctx.np.vistos = E.ctx.np.vistos || new Set()).add(p.id);
  if (!manual) {
    sumarCampo(sel, 1);
    registrar(true, `${p.nombre} +1 ${unidad === 'caja' && p.caja_controlada ? 'caja' : p.id === 'pack' ? 'pack' : 'unidad'}`);
  }
  if (p.id === 'pack') $('#secPacks').open = true; else $('#secProd').open = true;
  actualizarResumenPedido(); pintarPistoleadosNp(manual ? p.id : null);
}

// Lista de lo pistoleado o elegido en Nuevo pedido (Berni y Cliente), justo bajo la pistola: una fila por producto con sus
// cajas y unidades, que se escriben ahí mismo. Es un espejo de las casillas de Productos y Packs (lo que se escribe aquí va allá).
function pintarPistoleadosNp(enfocar = null) {
  const d = $('#npPist'); if (!d) return;
  const np = E.ctx.np; np.vistos = np.vistos || new Set();
  const casilla = (id, u) => (id === 'pack' ? app.querySelector('[data-pack="cajita"]') : app.querySelector(`[data-np="${id}"][data-unidad="${u}"]`));
  app.querySelectorAll('[data-np]').forEach((i) => { if (parseInt(i.value, 10) > 0) np.vistos.add(i.dataset.np); });
  if (parseInt((casilla('pack') || {}).value, 10) > 0) np.vistos.add('pack');
  const ps = [...np.vistos].map((id) => E.productos.get(id)).filter(Boolean).sort(ordenProductos);
  const caja = (p, u, ph) => `<input type="number" min="0" inputmode="numeric" class="cant-carro" data-espejo="${p.id}" data-u="${u}" value="${esc((casilla(p.id, u) || {}).value || '')}" placeholder="${ph}" aria-label="${u === 'caja' ? 'Cajas' : 'Unidades'} de ${esc(p.nombre)}">`;
  d.innerHTML = ps.length ? `<table class="tabla compacta np-pist"><tr><th>Producto</th><th class="num">Cajas</th><th class="num">Unidades</th><th></th></tr>
    ${ps.map((p) => `<tr><td><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i>${esc(p.id === 'pack' ? 'Cajita de regalo 3 × 300 g' : p.nombre)}</td>
      <td class="num">${p.caja_controlada ? caja(p, 'caja', `de ${p.uds_por_caja}`) : '<span class="chico">—</span>'}</td>
      <td class="num">${caja(p, 'unidad', p.id === 'pack' ? 'packs' : '0')}</td>
      <td><button type="button" class="cruz" data-quitar-esp="${p.id}" aria-label="Quitar ${esc(p.nombre)}">×</button></td></tr>`).join('')}</table>` : '';
  d.querySelectorAll('[data-espejo]').forEach((i) => {
    const c = casilla(i.dataset.espejo, i.dataset.u);
    i.oninput = () => { if (c) c.value = i.value; actualizarResumenPedido(); };
    // Si la pistola escribe en la cantidad, el código se separa y se suma como pistoleado
    i.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault(); const v = i.value.trim();
      if (v.length < 8) { enfocarScan(); return; }
      const cod = codigoDesde(v); i.value = cod !== v && v.endsWith(cod) ? v.slice(0, v.length - cod.length) : (c ? c.value : '');
      if (c) c.value = i.value; actualizarResumenPedido();
      encolar(async () => { const { p, tipo } = buscarCodigo(cod); sumarPistoleadoAlPedido(p, tipo === 'caja' ? 'caja' : 'unidad'); });
    };
  });
  d.querySelectorAll('[data-quitar-esp]').forEach((b) => {
    b.onclick = () => {
      const id = b.dataset.quitarEsp; np.vistos.delete(id);
      ['caja', 'unidad'].forEach((u) => { const c = casilla(id, u); if (c) c.value = ''; });
      actualizarResumenPedido(); pintarPistoleadosNp(); enfocarScan();
    };
  });
  if (enfocar) { const i = d.querySelector(`[data-espejo="${enfocar}"][data-u="unidad"]`); if (i) { i.focus(); i.select(); } }
}

// Archivos que se suben al crear o guardar el pedido, cada uno con su grupo (el mismo archivo no se agrega dos veces)
function agregarArchivosNuevos(fs, grupo) {
  const np = E.ctx.np;
  fs.forEach((f) => { if (!np.archivos.some((x) => x.f.name === f.name && x.f.size === f.size && x.grupo === grupo)) np.archivos.push({ f, grupo }); });
  pintarSlots();
}
// Cada "lugar" de archivos (inbound, bultos, códigos y frágil, otros) muestra los que ya tiene el pedido y los nuevos
const htmlSlot = (grupo, titulo, texto = '+ Agregar') => `<div class="slot-archivo" data-slot="${grupo}"><b class="chico">${titulo}</b>
  <ul class="lista-archivos"></ul><label class="caja-archivo chico-archivo">${texto}<input type="file" multiple data-slot-in="${grupo}"></label></div>`;
function pintarSlots() {
  const np = E.ctx.np;
  app.querySelectorAll('[data-slot]').forEach((s) => {
    const g = s.dataset.slot;
    const ya = (np.existentes || []).filter((a) => (a.grupo || 'otro') === g);
    const nuevos = np.archivos.map((x, k) => ({ ...x, k })).filter((x) => x.grupo === g);
    s.querySelector('ul').innerHTML = ya.map((a) => `<li><span>📄 ${esc(a.nombre)}</span><span class="chico">ya en el pedido</span>
        <button type="button" class="cruz" data-quitar-ya="${a.id}" aria-label="Quitar ${esc(a.nombre)}">×</button></li>`).join('')
      + nuevos.map((x) => `<li><span>📄 ${esc(x.f.name)}</span><span class="chico">${esc(pesoTxt(x.f.size))}</span>
        <button type="button" class="cruz" data-quitar-np="${x.k}" aria-label="Quitar ${esc(x.f.name)}">×</button></li>`).join('');
  });
  app.querySelectorAll('[data-slot-in]').forEach((i) => { i.onchange = (ev) => { agregarArchivosNuevos([...ev.target.files], i.dataset.slotIn); ev.target.value = ''; }; });
  app.querySelectorAll('[data-quitar-np]').forEach((b) => { b.onclick = () => { np.archivos.splice(Number(b.dataset.quitarNp), 1); pintarSlots(); }; });
  app.querySelectorAll('[data-quitar-ya]').forEach((b) => {
    b.onclick = () => encolar(async () => {
      const a = np.existentes.find((x) => x.id === Number(b.dataset.quitarYa)); if (!a) return;
      if (!(await confirmar(`${a.nombre} deja de estar en el pedido.`, { titulo: '¿Quitar este archivo?', aceptar: 'Sí, quitar' }))) return;
      await rpc('pedido_archivo_quitar', { p_id: a.id });
      await sb.storage.from('pedidos').remove([a.ruta]).catch(() => null);
      np.existentes = np.existentes.filter((x) => x.id !== a.id); pitido(true); aviso('Archivo quitado.', 'ok'); pintarSlots();
    });
  });
}
// Sube los archivos del pedido recién creado o editado; si falla, el pedido igual queda y se avisa
async function subirArchivosDe(pedidoId) {
  const np = E.ctx.np; const grupos = np.destino === 'mercado_libre' ? ['inbound', 'bultos', 'fragil', 'otro'] : ['otro'];
  const fs = np.archivos.filter((x) => grupos.includes(x.grupo)); if (!fs.length) return;
  try { const n = await subirArchivosPedido(pedidoId, fs); aviso(`${plural(n, 'archivo subido', 'archivos subidos')} al pedido.`, 'ok'); }
  catch (e) { aviso(`El pedido quedó guardado, pero falló la subida de archivos: ${mensaje(e)} Súbelos con «Editar pedido».`, 'error'); }
}

// Suma una cantidad a un campo del pedido
function sumarCampo(sel, n) { const i = app.querySelector(sel); if (i) i.value = (parseInt(i.value, 10) || 0) + n; return !!i; }
function agregarNota(texto) { const nota = $('#npNota'); if (!nota.value.includes(texto)) nota.value = `${nota.value ? nota.value + ' · ' : ''}${texto}`; }

// Caja para subir el archivo según el destino: inbound (PDF) de Mercado Libre o Excel de Creado en Chile
function pintarArchivo() {
  const np = E.ctx.np; const c = $('#npArchivo'); if (!c) return;
  const ml = np.destino === 'mercado_libre'; const cech = np.destino === 'creado_en_chile';
  if (!np.destino) { c.innerHTML = ''; return; }
  // Los archivos para la Pipa van en esta misma sección: en Meli, cada tipo en su lugar; en los demás, uno solo
  const otros = htmlSlot('otro', '📎 Archivos para la Pipa (opcional)');
  if (np.destino === 'berni' || np.destino === 'cliente') { // pedidos que se arman a mano: se pueden pistolear
    c.innerHTML = `<section class="tarjeta">${htmlPistola('Pistolea los productos del pedido, o búscalos', '', '<div id="npPist"></div>')}<div class="adjuntos-np">${otros}</div></section>`;
    activarPistola(async (cod) => { const { p, tipo } = buscarCodigo(cod); sumarPistoleadoAlPedido(p, tipo === 'caja' ? 'caja' : 'unidad'); },
      async (p) => sumarPistoleadoAlPedido(p, 'unidad', true), (p) => !p.liquida);
    pintarSlots(); pintarPistoleadosNp(); return;
  }
  if (!ml && !cech) { c.innerHTML = `<section class="tarjeta">${otros}</section>`; pintarSlots(); return; }
  c.innerHTML = `<section class="tarjeta subir">
    ${cech ? `<p class="recordatorio">📌 ${esc(RECORDATORIO_CECH)}</p>` : ''}
    <label class="caja-archivo">${ml ? '📋 Subir listado de productos (inbound de Mercado Libre, PDF del envío a Full)' : '📊 Subir Excel de Creado en Chile'}
      <input type="file" id="npFile" accept="${ml ? '.pdf,application/pdf' : '.xlsx,.xls,.csv'}"></label>
    <div id="npFileRes">${cech && np.reparto ? `<h4>Reparto por tienda</h4>${htmlReparto(np.reparto)}` : ''}</div>
    <div class="adjuntos-np">${ml ? htmlSlot('inbound', '📋 Listado de productos (inbound)', '+ Agregar otro')
      + htmlSlot('bultos', '📦 Etiquetas de bultos') + htmlSlot('fragil', '🏷️ Códigos y frágil') : otros}</div></section>`;
  $('#npFile').onchange = async (ev) => {
    const archivo = ev.target.files[0]; if (!archivo) return;
    const r = $('#npFileRes'); r.innerHTML = '<p class="nota">Leyendo el archivo…</p>';
    // El archivo leído queda adjunto para que la Pipa lo descargue (el inbound en su grupo; el Excel de CeCh en archivos)
    try { if (ml) await mostrarInbound(archivo, r); else await mostrarExcelCech(archivo, r); agregarArchivosNuevos([archivo], ml ? 'inbound' : 'otro'); }
    catch (e) { r.innerHTML = `<p class="error">${esc(e.message || 'No se pudo leer el archivo.')}</p>`; }
    ev.target.value = '';
  };
  pintarSlots();
}

async function mostrarInbound(archivo, r) {
  const v = await leerInboundML(archivo);
  if (!v.items.length) { r.innerHTML = '<p class="error">No encontré productos en el PDF. ¿Es el PDF de «instrucciones de preparación» del envío a Full?</p>'; return; }
  const nombre = (it) => (it.pack ? packPorId(it.pack).nombre : (E.productos.get(it.producto) || {}).nombre);
  const buenos = v.items.filter((it) => !it.motivo && it.unidades > 0);
  const total = buenos.reduce((a, it) => a + it.unidades * (it.pack ? packPorId(it.pack).items.reduce((s, x) => s + x.cantidad, 0) : 1), 0);
  r.innerHTML = `<p><b>Envío a Full #${esc(v.envio || '—')}</b> · ${plural(v.items.length, 'publicación', 'publicaciones')} · ${plural(buenos.reduce((a, it) => a + it.unidades, 0), 'unidad', 'unidades')} del envío (${num(total)} al desarmar los packs)</p>
    <ul class="ml-items">${v.items.map((it) => `<li class="${it.motivo || !it.unidades ? 'mal' : 'ok'}"><b>${it.unidades} ×</b> ${esc(it.titulo || it.codigo)}<br>
      ${it.motivo ? `✗ ${esc(it.motivo)} Agrégalo a mano.` : !it.unidades ? '✗ No encontré la cantidad. Agrégalo a mano.' : `→ ${esc(nombre(it))}${it.porCodigo ? '' : ' <span class="chico">(por el título)</span>'}`}</li>`).join('')}</ul>
    ${buenos.length ? '<div class="fila-botones"><button type="button" id="npAgregar">Agregar al pedido</button></div>' : ''}`;
  const b = $('#npAgregar');
  if (b) b.onclick = async () => {
    if (v.envio && $('#npNota').value.includes(`Envío Full #${v.envio}`)
      && !(await confirmar(`El envío #${v.envio} ya se agregó a este pedido. Si lo agregas otra vez, las cantidades se suman dos veces.`, { titulo: '¿Agregarlo de nuevo?', aceptar: 'Sí, sumarlo otra vez' }))) return;
    buenos.forEach((it) => {
      if (it.pack) { sumarCampo(`[data-pack="${it.pack}"]`, it.unidades); $('#secPacks').open = true; }
      else sumarCampo(`[data-np="${it.producto}"][data-unidad="unidad"]`, it.unidades);
    });
    if (v.envio) agregarNota(`Envío Full #${v.envio}`);
    r.innerHTML = `<p class="cuadra">Agregado el envío #${esc(v.envio || '')}. Revisa el total abajo.</p>`;
    actualizarResumenPedido();
  };
}

async function mostrarExcelCech(archivo, r) {
  const v = await leerExcelCech(archivo);
  if (!v.reparto.length) { r.innerHTML = '<p class="error">No encontré cantidades en el Excel.</p>'; return; }
  r.innerHTML = `<h4>Reparto por tienda</h4>${htmlReparto(v.reparto)}
    ${v.malos.length ? `<ul class="ml-items">${v.malos.map(([n, m]) => `<li class="mal">${esc(n)}<br>✗ ${esc(m)} Agrégalo a mano.</li>`).join('')}</ul>` : ''}
    <div class="fila-botones"><button type="button" id="npAgregar">Agregar al pedido</button></div>`;
  $('#npAgregar').onclick = async () => {
    const previo = E.ctx.np.reparto || [];
    if (previo.length) {
      if (!(await confirmar('Este pedido ya tiene cargado un Excel de Creado en Chile. Lo de ese Excel se reemplaza por lo de este (no se suma dos veces).', { titulo: '¿Reemplazar el Excel anterior?', aceptar: 'Sí, reemplazar' }))) return;
      const restar = (sel, n) => { const i = app.querySelector(sel); if (i) i.value = Math.max(0, (parseInt(i.value, 10) || 0) - n); };
      previo.forEach((t) => t.lineas.forEach((l) => {
        if (l.producto === 'pack') restar('[data-pack="cajita"]', l.cantidad);
        else restar(`[data-np="${l.producto}"][data-unidad="unidad"]`, l.cantidad);
      }));
    }
    v.reparto.forEach((t) => t.lineas.forEach((l) => {
      if (l.producto === 'pack') { sumarCampo('[data-pack="cajita"]', l.cantidad); $('#secPacks').open = true; }
      else sumarCampo(`[data-np="${l.producto}"][data-unidad="unidad"]`, l.cantidad);
    }));
    E.ctx.np.reparto = v.reparto;
    r.innerHTML = `<p class="cuadra">Agregado. Al armar, el pedido muestra cuánto va a cada tienda.</p><h4>Reparto por tienda</h4>${htmlReparto(v.reparto)}`;
    actualizarResumenPedido();
  };
}

function pintarDestino() {
  const np = E.ctx.np; const c = $('#npDestino'); if (!c) return;
  c.innerHTML = `<div class="opciones">${Object.entries(DESTINOS).map(([k, n]) => `<button type="button" data-destino="${k}" class="${np.destino === k ? 'elegida' : ''}">${n}</button>`).join('')}</div>
    ${np.destino === 'cliente' ? `<label>Nombre del cliente<input id="npCliente" list="clientes" autocomplete="off" value="${esc(np.cliente || '')}"></label>` : ''}
    ${np.destino === 'supermercado' ? `<p class="chico">Para supermercados lo normal es subir la factura. Usa esto solo si no hay factura.</p>
      <div class="opciones">${Object.entries(CADENAS).map(([k, n]) => `<button type="button" data-cadena="${k}" class="${np.cadena === k ? 'elegida' : ''}">${n}</button>`).join('')}</div>
      ${np.cadena === 'lider' ? `<div class="opciones">${Object.entries(CDS).map(([k, n]) => `<button type="button" data-cd="${k}" class="${np.cd === k ? 'elegida' : ''}">${n}</button>`).join('')}</div>` : ''}` : ''}`;
  c.querySelectorAll('[data-destino]').forEach((b) => { b.onclick = () => { const antes = np.destino; np.destino = b.dataset.destino; pintarDestino(); if (antes !== np.destino) pintarArchivo(); actualizarResumenPedido(); }; });
  c.querySelectorAll('[data-cadena]').forEach((b) => { b.onclick = () => { np.cadena = b.dataset.cadena; if (np.cadena !== 'lider') np.cd = null; pintarDestino(); actualizarResumenPedido(); }; });
  c.querySelectorAll('[data-cd]').forEach((b) => { b.onclick = () => { np.cd = b.dataset.cd; pintarDestino(); actualizarResumenPedido(); }; });
  const ic = $('#npCliente'); if (ic) ic.oninput = () => { np.cliente = ic.value; actualizarResumenPedido(); };
}

// Packs pedidos: [{pack, nombre, cantidad}]
function packsPedido() {
  const r = [];
  app.querySelectorAll('[data-pack]').forEach((i) => {
    const n = parseInt(i.value, 10); const k = packPorId(i.dataset.pack);
    if (n > 0 && k) r.push({ pack: k.id, nombre: k.nombre, cantidad: n });
  });
  return r;
}
// Líneas del pedido: productos escritos + packs desarmados, todo sumado
function lineasPedido() {
  const suma = new Map();
  const sumar = (producto, unidad, n) => { const k = `${producto}|${unidad}`; suma.set(k, (suma.get(k) || 0) + n); };
  app.querySelectorAll('[data-np]').forEach((i) => { const n = parseInt(i.value, 10); if (n > 0) sumar(i.dataset.np, i.dataset.unidad, n); });
  packsPedido().forEach((x) => packPorId(x.pack).items.forEach((it) => sumar(it.producto, 'unidad', it.cantidad * x.cantidad)));
  return [...suma.entries()].map(([k, cantidad]) => { const [producto, unidad] = k.split('|'); return { producto, unidad, cantidad }; });
}
function actualizarResumenPedido() {
  const np = E.ctx.np; const ls = lineasPedido(); const pk = packsPedido();
  const cj = ls.filter((l) => l.unidad === 'caja').reduce((a, l) => a + l.cantidad, 0);
  const u = ls.filter((l) => l.unidad === 'unidad').reduce((a, l) => a + l.cantidad, 0);
  const nProd = [...app.querySelectorAll('[data-np]')].filter((i) => parseInt(i.value, 10) > 0).length;
  $('#sumProd').textContent = nProd ? `· ${plural(nProd, 'producto', 'productos')}` : '';
  $('#sumPacks').textContent = pk.length ? `· ${plural(pk.reduce((a, x) => a + x.cantidad, 0), 'pack', 'packs')}` : '';
  const ordenadas = ls.map((l) => ({ ...l, p: E.productos.get(l.producto) })).sort((a, b) => ordenProductos(a.p, b.p) || (a.unidad < b.unidad ? -1 : 1));
  $('#npTotal').innerHTML = ls.length ? `<table class="tabla compacta">${ordenadas.map((l) => `<tr><td><i class="punto ${CLASE_VARIEDAD[l.p.variedad] || ''}"></i>${esc(l.p.nombre)}</td>
      <td class="num"><b>${plural(l.cantidad, ...(l.unidad === 'caja' ? ['caja', 'cajas'] : (l.p.caja_controlada ? ['unidad', 'unidades'] : unidadDe(l.p))))}</b></td></tr>`).join('')}</table>
      ${pk.length ? `<p class="chico">Incluye packs: ${esc(textoPacks(pk))}</p>` : ''}` : '';
  const falta = !np.destino ? 'Elige a quién va.' : np.destino === 'cliente' && !(np.cliente || '').trim() ? 'Escribe el nombre del cliente.'
    : np.destino === 'supermercado' && !np.cadena ? 'Elige la cadena.' : np.cadena === 'lider' && np.destino === 'supermercado' && !np.cd ? 'Elige el CD de Líder.'
    : !ls.length ? 'Escribe al menos una cantidad.' : '';
  $('#npResumen').textContent = falta || `En total: ${resumenCant(cj, u)}.`;
  $('#npCrear').disabled = !!falta;
}
const repartoDe = (np) => (np.destino === 'creado_en_chile' ? np.reparto || [] : []);
async function crearPedido() {
  const np = E.ctx.np; const ls = lineasPedido(); if (!ls.length || !np.destino) return;
  $('#npCrear').disabled = true;
  let r;
  try {
    r = await rpc('crear_pedido', { p_destino: np.destino, p_lineas: ls, p_cliente: np.destino === 'cliente' ? (np.cliente || '').trim() : null,
      p_cadena: np.destino === 'supermercado' ? np.cadena : null, p_cd: np.destino === 'supermercado' && np.cadena === 'lider' ? np.cd : null,
      p_nota: $('#npNota').value.trim() || null });
  } catch (e) { $('#npCrear').disabled = false; throw e; }
  // El pedido ya existe: si algo de lo que sigue falla, no se vuelve a ofrecer "Crear" (quedaría duplicado)
  E.sinGuardar = null;
  try {
    const pk = packsPedido(); if (pk.length) await rpc('pedido_packs', { p_pedido: r.pedido.id, p_packs: pk });
    const rp = repartoDe(np); if (rp.length) await rpc('pedido_reparto', { p_pedido: r.pedido.id, p_reparto: rp });
    pitido(true); aviso(`${r.pedido.etiqueta} creado: ${resumenCant(r.pedido.cajas, r.pedido.unidades)}`, 'ok');
    await subirArchivosDe(r.pedido.id);
  } catch (e) {
    pitido(false); aviso(`${r.pedido.etiqueta} quedó creado, pero faltó guardar los packs, el reparto por tienda o un archivo (${mensaje(e)}). Ábrelo con Editar y complétalo; no lo vuelvas a crear.`, 'error');
  }
  ir('preparar', { id: r.pedido.id }, { reemplazar: true });
}
async function guardarEdicionPedido() {
  const np = E.ctx.np; const ls = lineasPedido(); if (!ls.length || !np.destino) return;
  $('#npCrear').disabled = true;
  try {
    const r = await rpc('editar_pedido', { p_pedido: np.editar, p_destino: np.destino, p_lineas: ls,
      p_cliente: np.destino === 'cliente' ? (np.cliente || '').trim() : null,
      p_cadena: np.destino === 'supermercado' ? np.cadena : null, p_cd: np.destino === 'supermercado' && np.cadena === 'lider' ? np.cd : null,
      p_nota: $('#npNota').value.trim() || null });
    await rpc('pedido_packs', { p_pedido: np.editar, p_packs: packsPedido() });
    await rpc('pedido_reparto', { p_pedido: np.editar, p_reparto: repartoDe(np) });
    pitido(true); aviso(`${r.pedido.etiqueta} guardado: ${resumenCant(r.pedido.cajas, r.pedido.unidades)}`, 'ok');
    await subirArchivosDe(np.editar);
    E.sinGuardar = null; volverAPantalla('preparar', { id: np.editar });
  } catch (e) { $('#npCrear').disabled = false; throw e; }
}

// ───────── Subir factura (XML DTE de Defontana) ─────────

function decodificarXML(buf) {
  const cab = new TextDecoder('latin1').decode(new Uint8Array(buf).slice(0, 200));
  const m = cab.match(/encoding\s*=\s*["']([^"']+)/i);
  const enc = (m ? m[1] : 'iso-8859-1').toLowerCase();
  return new TextDecoder(enc === 'utf-8' || enc === 'utf8' ? 'utf-8' : 'iso-8859-1').decode(buf); // por defecto ISO-8859-1
}

function parsearDTE(texto) {
  const xml = new DOMParser().parseFromString(texto, 'application/xml');
  if (xml.getElementsByTagName('parsererror').length) throw new Error('El archivo no es un XML válido.');
  const T = (el, n) => (el ? el.getElementsByTagNameNS('*', n) : []);
  const t1 = (el, n) => { const x = T(el, n)[0]; return x ? x.textContent.trim() : null; };
  const docs = T(xml, 'Documento');
  if (docs.length !== 1) throw new Error(docs.length ? 'El XML trae más de una factura: sube una por una.' : 'No se encontró la factura dentro del XML (¿es el XML del DTE?).');
  const d = docs[0];
  const enc = T(d, 'Encabezado')[0];
  const idDoc = T(enc, 'IdDoc')[0]; const rec = T(enc, 'Receptor')[0]; const tot = T(enc, 'Totales')[0];
  const f = {
    tipo_dte: Number(t1(idDoc, 'TipoDTE')), folio: Number(t1(idDoc, 'Folio')), fecha_emision: t1(idDoc, 'FchEmis'),
    rut_receptor: (t1(rec, 'RUTRecep') || '').replace(/\./g, '').toUpperCase(), razon_social: t1(rec, 'RznSocRecep'),
    monto_neto: tot && t1(tot, 'MntNeto') ? Number(t1(tot, 'MntNeto')) : null,
    oc: null, cajas_control: null, lineas: [], xml: texto, cadena: null, cd: null,
  };
  if (!f.tipo_dte || !f.folio) throw new Error('La factura no trae tipo o folio.');
  for (const det of T(d, 'Detalle')) {
    f.lineas.push({
      codigo: t1(det, 'VlrCodigo'), // TpoCodigo no es confiable: solo VlrCodigo
      nombre: t1(det, 'NmbItem'),
      cantidad: Number(t1(det, 'QtyItem')),
      precio: t1(det, 'PrcItem') ? Number(t1(det, 'PrcItem')) : null,
    });
  }
  for (const ref of T(d, 'Referencia')) {
    if (t1(ref, 'TpoDocRef') === '801') {
      f.oc = t1(ref, 'FolioRef');
      const m = (t1(ref, 'RazonRef') || '').match(/suma\s+cantidad\s*:\s*(\d+)/i);
      if (m) f.cajas_control = Number(m[1]);
    }
  }
  if (!f.lineas.length) throw new Error('La factura no trae líneas.');
  return f;
}

PANTALLAS.factura = () => {
  app.innerHTML = guia('factura_v4', [
    'Descarga de Defontana el <b>XML</b> de la factura (no el PDF) y elígelo aquí abajo.',
    'Marca la cadena (y el CD si es Líder) y toca <b>Cargar factura</b>. Queda en <b>Pedidos</b>, por armar.',
  ]) + `<section class="tarjeta"><label>Archivo XML de la factura
    <input type="file" id="archivoXml" accept=".xml,text/xml,application/xml"></label></section>
  <div id="fac"></div>`;
  $('#archivoXml').onchange = async (ev) => {
    const archivo = ev.target.files[0]; if (!archivo) return;
    try {
      E.factura = parsearDTE(decodificarXML(await archivo.arrayBuffer()));
      pintarFactura();
    } catch (e) { E.factura = null; $('#fac').innerHTML = `<p class="error">${esc(mensaje(e))}</p>`; pitido(false); }
  };
  if (E.factura) pintarFactura(); // vuelve de registrar un código
};

function pintarFactura() {
  const f = E.factura; const caja = $('#fac'); if (!f || !caja) return;
  const suma = f.lineas.reduce((a, l) => a + l.cantidad, 0);
  const tipoDe = (l) => (E.codigos.get(l.codigo) || {}).tipo;
  const sumaCajas = f.lineas.filter((l) => tipoDe(l) === 'caja').reduce((a, l) => a + l.cantidad, 0);
  const sumaUds = f.lineas.filter((l) => tipoDe(l) === 'unidad').reduce((a, l) => a + l.cantidad, 0);
  const noCuadra = f.cajas_control != null && Number(f.cajas_control) !== suma;
  const desconocidas = f.lineas.filter((l) => !E.codigos.get(l.codigo));
  const sug = RUT_CADENA[f.rut_receptor];
  const listo = !desconocidas.length && f.cadena && (f.cadena !== 'lider' || f.cd);
  caja.innerHTML = `<section class="tarjeta">
    <h3>Factura ${esc(f.folio)}</h3>
    <dl class="datos">
      <dt>Fecha</dt><dd>${esc(fechaCorta(f.fecha_emision) || '—')}</dd>
      <dt>Cliente</dt><dd>${esc(f.razon_social || '—')} (${esc(f.rut_receptor || 's/RUT')})</dd>
    </dl>
    <table class="tabla"><tr><th>Producto</th><th class="num">Cantidad</th></tr>
      ${f.lineas.map((l) => {
        const c = E.codigos.get(l.codigo);
        if (!c) return `<tr class="mal"><td>${esc(l.nombre)}<br><small>Código ${esc(l.codigo || 'sin código')} no registrado</small>
          ${l.codigo ? `<br><button type="button" class="mini sec" data-ir="codigo" data-codigo="${esc(l.codigo)}">Registrar código</button>` : ''}</td><td class="num">${num(l.cantidad)}</td></tr>`;
        return `<tr><td>${esc(E.productos.get(c.producto_id).nombre)}</td><td class="num">${plural(l.cantidad, c.tipo === 'caja' ? 'caja' : 'unidad', c.tipo === 'caja' ? 'cajas' : 'unidades')}</td></tr>`;
      }).join('')}
    </table>
    <p><b>Total: ${sumaCajas || sumaUds ? resumenCant(sumaCajas, sumaUds) : plural(suma, 'caja', 'cajas')}</b></p>
    ${noCuadra ? `<p class="error">Ojo: la factura dice que suma ${num(f.cajas_control)} y las líneas suman ${num(suma)}. Revisa la factura antes de cargarla.</p>` : ''}
  </section>
  <section class="tarjeta">
    <h3>Cadena (obligatoria)</h3>
    ${sug ? `<p class="nota">${esc(sug.texto)}</p>` : ''}
    <div class="opciones">${Object.entries(CADENAS).map(([k, n]) => `<button type="button" data-cadena="${k}" class="${f.cadena === k ? 'elegida' : ''} ${sug?.sugerida === k ? 'sugerida' : ''}">${n}</button>`).join('')}</div>
    ${f.cadena === 'lider' ? `<h3>CD de Líder</h3><div class="opciones">${Object.entries(CDS).map(([k, n]) => `<button type="button" data-cd="${k}" class="${f.cd === k ? 'elegida' : ''}">${n}</button>`).join('')}</div>` : ''}
  </section>
  <button type="button" class="grande ancho" id="btnCargar" ${listo ? '' : 'disabled'}><b>Cargar factura</b><span>Queda pendiente en Pedidos, por armar</span></button>
  <p class="error" id="errFac">${desconocidas.length ? 'Primero registra los códigos en rojo.' : !f.cadena ? 'Falta elegir la cadena.' : f.cadena === 'lider' && !f.cd ? 'Falta elegir el CD.' : ''}</p>`;
  E.volverA = { p: 'factura' };
  caja.querySelectorAll('[data-cadena]').forEach((b) => { b.onclick = () => { f.cadena = b.dataset.cadena; if (f.cadena !== 'lider') f.cd = null; pintarFactura(); }; });
  caja.querySelectorAll('[data-cd]').forEach((b) => { b.onclick = () => { f.cd = b.dataset.cd; pintarFactura(); }; });
  $('#btnCargar').onclick = async () => {
    const b = $('#btnCargar'); b.disabled = true;
    try {
      const r = await rpc('cargar_factura', { p: {
        tipo_dte: f.tipo_dte, folio: f.folio, fecha_emision: f.fecha_emision, rut_receptor: f.rut_receptor,
        razon_social: f.razon_social, oc: f.oc, cajas_control: f.cajas_control, monto_neto: f.monto_neto,
        cadena: f.cadena, cd: f.cadena === 'lider' ? f.cd : null, xml: f.xml,
        lineas: f.lineas.map((l) => ({ codigo: l.codigo, nombre: l.nombre, cantidad: l.cantidad, precio: l.precio })),
      } });
      pitido(true); aviso(`Factura ${f.folio} cargada: ${resumenCant(r.pedido.cajas, r.pedido.unidades)}. En Pedidos: «Armar pedido» y, cuando esté armado, «Retirado». Si te equivocaste, ábrela y anúlala.`, 'ok');
      E.factura = null; E.volverA = null;
      ir('pedidos', {}, { reemplazar: true });
    } catch (e) { b.disabled = false; pitido(false); $('#errFac').textContent = mensaje(e); }
  };
}

// ───────── Retiro manual ─────────
// Alguien pasa a la sala y se lleva algo: se pistolea (o se busca), se anota quién retiró y se rebaja al tiro del stock, sin pedido.

PANTALLAS.retiro = async () => {
  E.ctx.carro = [];
  cargarLotesSilencio().then(() => { if (E.pantalla === 'retiro') pintarCarro(); });
  app.innerHTML = guia('retiro_v7', [
    'Para lo que sale de la bodega sin un pedido cargado.',
    'Pistolea lo que se lleva (lo que no tiene código: <b>Búsqueda manual ▾</b>). Si abre una caja y se lleva solo algunos frascos, toca <b>Solo algunos frascos</b> en su línea.',
    'Escribe quién lo retiró y toca <b>Rebajar del stock</b>.',
  ]) + `${htmlPistola('Pistolea lo que se lleva')}
  <section class="tarjeta"><h3>Lo que se lleva</h3><div id="carro"></div></section>
  <section class="tarjeta"><div class="dos-col">
    <label>¿Quién lo retiró o para qué cliente?<input id="retQuien" list="clientes" autocomplete="off" placeholder="Ej.: Maida, o el nombre del cliente"></label>
    <label>Nota (opcional)<input id="retNota" autocomplete="off" placeholder="Ej.: degustación, regalo"></label></div></section>
  <button type="button" class="grande accion" id="retOk" disabled><b>Rebajar del stock</b><span id="retRes">Pistolea lo que se lleva</span></button>
  <datalist id="clientes"></datalist>`;
  pintarCarro();
  E.sinGuardar = () => E.ctx.carro.some((l) => l.cantidad > 0); E.continuar = 'Seguir con el retiro';
  $('#retQuien').oninput = pintarCarro;
  $('#retOk').onclick = () => encolar(guardarRetiroManual);
  activarPistola(async (cod) => { const { p, tipo } = buscarCodigo(cod); sumarAlCarro(p, tipo === 'caja' ? 'caja' : 'unidad'); },
    async (p) => sumarAlCarro(p, 'unidad'));
  const cl = await consulta(sb.from('v_clientes').select('*').order('ultimo', { ascending: false }).limit(200)).catch(() => []);
  const dl = $('#clientes'); if (dl) dl.innerHTML = cl.map((c) => `<option value="${esc(c.cliente)}">`).join('');
};

function sumarAlCarro(p, unidad) {
  const c = E.ctx.carro; const l = c.find((x) => x.producto === p.id && x.unidad === unidad && !x.desarmar);
  if (l) l.cantidad += 1; else c.push({ producto: p.id, unidad, cantidad: 1, ...(conLote(p) ? { lote: '' } : {}) });
  pitido(true); pintarCarro();
}
// Una de las cajas se abre: se lleva solo algunos frascos y el resto queda suelto en la bodega
async function abrirCajaDelCarro(k) {
  const c = E.ctx.carro; const l = c[k]; const p = E.productos.get(l.producto);
  const r = await dialogo({ titulo: `Abrir una caja de ${p.nombre}`, aceptar: 'Listo',
    html: `<p>La caja trae ${p.uds_por_caja} frascos. ¿Cuántos se lleva?</p><input class="dlg-n" type="number" min="1" max="${p.uds_por_caja - 1}" inputmode="numeric" autocomplete="off">
      <p class="chico">Los que quedan pasan a frascos sueltos en la bodega.</p>`,
    alAceptar: (d) => parseInt(d.querySelector('.dlg-n').value, 10) });
  if (!r.ok) { enfocarScan(); return; }
  const n = r.valor;
  if (!(n >= 1 && n < p.uds_por_caja)) throw new Error(`Escribe entre 1 y ${p.uds_por_caja - 1} frascos (si se lleva la caja entera, déjala como caja).`);
  l.cantidad -= 1; if (l.cantidad <= 0) c.splice(k, 1);
  const parcial = c.find((x) => x.producto === p.id && x.desarmar && x.lote === l.lote); // los frascos de la caja abierta son de su mismo lote
  if (parcial) { parcial.cantidad += n; parcial.desarmar += 1; } else c.push({ producto: p.id, unidad: 'unidad', cantidad: n, desarmar: 1, ...('lote' in l ? { lote: l.lote } : {}) });
  pitido(true); pintarCarro(); enfocarScan();
}
const textoCarro = (c) => c.filter((l) => l.cantidad > 0).map((l) => `${l.cantidad} ${l.unidad === 'caja' ? (l.cantidad === 1 ? 'caja' : 'cajas') : ''} ${(E.productos.get(l.producto) || {}).nombre}${l.desarmar ? ` (abriendo ${plural(l.desarmar, 'caja', 'cajas')})` : ''}${l.lote ? ` · ${textoLoteElegido(l.lote)}` : ''}`.replace(/\s+/g, ' ')).join(', ');
function pintarCarro() {
  const d = $('#carro'); if (!d) return;
  const c = E.ctx.carro;
  d.innerHTML = c.length ? `<table class="tabla compacta">${c.map((l, k) => { const p = E.productos.get(l.producto) || {};
    let lote = ''; // cajita del lote: el de la etiqueta (sugerido: el más antiguo); la caja abierta usa el lote de sus cajas
    if ('lote' in l) {
      const u = l.unidad === 'caja' || l.desarmar ? 'caja' : 'unidad';
      const o = opcionesLote(p, u, l.lote, 1, false); l.lote = o.valor;
      lote = plegarLote(o, opcionesLote(p, u, undefined, 1, false).valor, `<span class="chico">Lote</span><select class="sel-lote" data-lote-c="${k}" aria-label="Lote de ${esc(p.nombre)}">${o.html}</select>`,
        l.desarmar ? '' : `<button type="button" class="enlace chico" data-otro-c="${k}">+ otro lote</button>`);
    }
    return `<tr><td><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i>${esc(p.nombre)}${lote}</td>
      <td class="num"><input type="number" min="0" inputmode="numeric" class="cant-carro" data-k="${k}" value="${l.cantidad}" aria-label="Cantidad de ${esc(p.nombre)}"></td>
      <td>${l.unidad === 'caja' ? `cajas de ${p.uds_por_caja}<br><button type="button" class="enlace chico" data-abrir="${k}">Solo algunos frascos</button>`
        : l.desarmar ? `frascos <span class="chico">(abre ${plural(l.desarmar, 'caja', 'cajas')}; el resto queda suelto)</span>` : unidadDe(p)[1].replace('sueltas', 'frascos')}</td>
      <td><button type="button" class="mini sec" data-quitar="${k}" aria-label="Quitar">×</button></td></tr>`; }).join('')}</table>`
    : '<p class="nota">Todavía no hay nada. Pistolea lo que se lleva.</p>';
  d.querySelectorAll('[data-lote-c]').forEach((s) => { s.onchange = () => { c[Number(s.dataset.loteC)].lote = s.value; enfocarScan(); }; });
  d.querySelectorAll('[data-otro-c]').forEach((b) => {
    b.onclick = () => {
      const l = c[Number(b.dataset.otroC)]; const p = E.productos.get(l.producto);
      const usados = c.filter((y) => y.producto === l.producto && y.unidad === l.unidad && !y.desarmar).map((y) => y.lote);
      const ls = lotesDisponibles(p, l.unidad).map(valorLote);
      c.splice(Number(b.dataset.otroC) + 1, 0, { producto: l.producto, unidad: l.unidad, cantidad: 1, lote: ls.find((v) => !usados.includes(v)) || ls[0] || '' });
      pintarCarro(); enfocarScan();
    };
  });
  d.querySelectorAll('[data-abrir]').forEach((b) => { b.onclick = () => encolar(() => abrirCajaDelCarro(Number(b.dataset.abrir))); });
  d.querySelectorAll('.cant-carro').forEach((i) => { i.oninput = () => { c[Number(i.dataset.k)].cantidad = Math.max(0, parseInt(i.value, 10) || 0); actualizarRetiro(); }; });
  d.querySelectorAll('[data-quitar]').forEach((b) => { b.onclick = () => { c.splice(Number(b.dataset.quitar), 1); pintarCarro(); enfocarScan(); }; });
  actualizarRetiro();
}
function actualizarRetiro() {
  const c = E.ctx.carro; const quien = ($('#retQuien') || {}).value || '';
  const hay = c.some((l) => l.cantidad > 0);
  $('#retOk').disabled = !hay || !quien.trim();
  $('#retRes').textContent = !hay ? 'Pistolea lo que se lleva' : !quien.trim() ? 'Escribe quién lo retiró' : 'Se descuenta al tiro del stock';
}
async function guardarRetiroManual() {
  const c = E.ctx.carro.filter((l) => l.cantidad > 0); const quien = $('#retQuien').value.trim(); const nota = $('#retNota').value.trim();
  if (!c.length || !quien) return;
  const texto = textoCarro(c);
  if (!(await confirmar(`${texto}.\nRetiró: ${quien}.`, { titulo: '¿Rebajar del stock?', aceptar: 'Sí, rebajar' }))) return;
  const lineas = c.map((l) => ({ ...l, lote: pLote(l.lote) }));
  const r = await rpc('op_retiro_manual', { p_lineas: lineas, p_quien: quien, p_nota: nota || null });
  avisosDe(r);
  registrar(true, `Retiro manual (${quien}): ${texto}`, { op: r.operacion, otras: r.desarmes || [] });
  E.ctx.carro = []; $('#retQuien').value = ''; $('#retNota').value = ''; pintarCarro(); enfocarScan();
  cargarLotesSilencio();
}

// ───────── Stock ─────────

PANTALLAS.stock = async () => {
  app.innerHTML = guia('stock_v12', [
    '<b>Disponibles en bodega</b>: lo que se puede vender, sin lo ya armado en pedidos.',
    '¿Algo no cuadra? Toca <b>Corregir</b> y escribe lo que hay de verdad. Para muchos productos, usa el <b>Conteo de inventario</b>.',
    '<b>Ingresar devolución</b>: productos que vuelven sin usar.',
    'Lo que sale en rojo (negativo) hay que revisarlo.',
  ]) + `<div class="fila-botones"><button class="sec mini" id="refrescar">Actualizar</button><button class="mini" id="btnDevolucion">↪️ Ingresar devolución</button><button class="sec mini" id="btnCorregirStock">✎ Corregir stock</button><button class="sec mini" data-ir="conteo">Conteo de inventario</button></div>
  <div id="st"><p class="nota">Cargando…</p></div>`;
  $('#refrescar').onclick = () => ir('stock', {}, { historial: false });
  $('#btnCorregirStock').onclick = () => encolar(() => corregirStock(null, E.ctx.stock || []));
  $('#btnDevolucion').onclick = () => ingresarDevolucion().catch((e) => { pitido(false); aviso(mensaje(e), 'error'); });
  // Líneas solo de los pedidos por retirar (la lista completa crece sin fin y la base corta en 1000 filas)
  const pedsP = consulta(sb.from('v_pedidos').select('*').eq('estado', 'por_retirar').order('creado_en'));
  const [s0, t, peds, lineas, restos] = await Promise.all([
    consulta(sb.from('v_stock').select('*').eq('activo', true)),
    cargarTambores().then(() => [...E.tambores, ...E.cerrados]),
    pedsP,
    pedsP.then((ps) => (ps.length ? consulta(sb.from('v_pedido_lineas').select('*').in('pedido_id', ps.map((p) => p.id)).order('orden')) : [])),
    consulta(sb.from('v_restos').select('*')).catch(() => []),
    cargarLotesSilencio(),
  ]);
  const c = $('#st'); if (!c) return;
  // v_stock no trae la marca de líquida: se toma del producto
  const s = s0.map((x) => ({ ...x, liquida: !!(E.productos.get(x.id) || {}).liquida }));
  s.sort(ordenProductos); E.ctx.stock = s;
  const punto = (p) => (p.variedad ? `<i class="punto ${CLASE_VARIEDAD[p.variedad]}"></i>` : '<i class="punto"></i>');
  const fila = (p, n, uno, varios) => `<tr><td>${punto(p)}${esc(p.nombre)}</td><td class="num ${n < 0 ? 'neg' : ''}">${plural(n, uno, varios)}</td>
    <td class="acciones"><button type="button" class="enlace chico" data-corregir="${p.id}">Corregir</button></td></tr>`;
  // Solo lo que tiene stock (o un negativo que revisar)
  const liquidos = s.filter((x) => x.liquida && x.disp_sueltas).map((x) => fila(x, x.disp_sueltas, 'frasco', 'frascos')).join('');
  const conRestos = restos.filter((r) => Math.abs(Number(r.kg_disponibles)) >= 0.05 || Number(r.kg_entrados) > 0);
  const sueltos = s.filter((x) => !x.liquida && x.disp_sueltas).map((x) => { const [uno, varios] = x.caja_controlada ? ['frasco', 'frascos'] : unidadDe(x); return fila(x, x.disp_sueltas, uno, varios); }).join('');
  const cajas = s.filter((x) => x.caja_controlada && x.disp_cajas).map((x) => fila(x, x.disp_cajas, `caja de ${x.uds_por_caja}`, `cajas de ${x.uds_por_caja}`)).join('');
  const lineasDe = (id) => lineas.filter((l) => l.pedido_id === id);
  const fichaPedido = (p) => `<button type="button" class="pedido-stock ${p.completo ? 'listo' : ''}" data-ir="preparar" data-id="${p.id}">
      <span class="cabeza"><b>${esc(p.etiqueta)}</b><span class="etiqueta ${p.completo ? 'abierto' : 'pendiente'}">${p.completo ? '📦 Armado' : '⏰ Por armar'}</span></span>
      <span class="lineas-ped">${lineasDe(p.id).map((l) => `<span>${esc(l.producto)}: ${plural(l.cantidad, l.unidad === 'caja' ? 'caja' : 'unidad', l.unidad === 'caja' ? 'cajas' : 'unidades')}</span>`).join('')}</span></button>`;
  c.innerHTML = `<section class="tarjeta"><h3>Disponibles en bodega</h3>
    <div class="dos-col">
      <div><h4>Frascos sueltos envasados</h4>${sueltos ? `<table class="tabla compacta stock-tabla">${sueltos}</table>` : '<p class="nota">No hay frascos sueltos.</p>'}</div>
      <div><h4>Cajas</h4>${cajas ? `<table class="tabla compacta stock-tabla">${cajas}</table>` : '<p class="nota">No hay cajas.</p>'}</div>
    </div></section>

  ${conRestos.length || liquidos ? `<section class="tarjeta"><h3>🍯 Miel líquida</h3>
    <div class="dos-col">
      <div><h4>Restos disponibles para calentar</h4>${conRestos.length ? `<table class="tabla compacta stock-tabla">${conRestos.map((r) => `<tr><td><i class="punto ${CLASE_VARIEDAD[r.variedad]}"></i>${VARIEDADES[r.variedad]}</td>
        <td class="num ${Number(r.kg_disponibles) < 0 ? 'neg' : ''}">~${num(r.kg_disponibles)} kg</td>
        <td class="acciones"><button type="button" class="enlace chico" data-restos="${r.variedad}">Corregir</button></td></tr>`).join('')}</table>
        <p class="chico sutil">Suma lo que les quedaba a los tambores usados de cada miel según la app y resta la líquida envasada. Si la Pipa pesa lo que hay de verdad, toca <b>Corregir</b>.</p>${htmlPerdidaRestos(restos)}` : '<p class="nota">No hay restos.</p>'}</div>
      <div><h4>Frascos de líquida envasados</h4>${liquidos ? `<table class="tabla compacta stock-tabla">${liquidos}</table>` : '<p class="nota">No hay frascos de líquida.</p>'}
        <p class="chico">Se envasan en <b>Envasar</b> y salen por <b>Retiro manual</b>.</p></div>
    </div></section>` : ''}
  <section class="tarjeta"><h3>Stock por retirar</h3>
    ${peds.length ? `<div class="lista">${peds.map(fichaPedido).join('')}</div>` : '<p class="nota">No hay pedidos pendientes ni por retirar.</p>'}</section>
  <section class="tarjeta"><h3>Tambores</h3>${htmlResumenTambores(t)}<p class="chico">${enlazar('Detalle de cada tambor en <b>Tambores</b>.')}</p></section>`;
  c.querySelectorAll('[data-corregir]').forEach((b) => { b.onclick = () => encolar(() => corregirStock(b.dataset.corregir, s)); });
  c.querySelectorAll('[data-restos]').forEach((b) => { b.onclick = () => encolar(() => corregirRestos(restos.find((r) => r.variedad === b.dataset.restos))); });

};

// Stock por lote (plegable): de cada producto, lo disponible en cada lote, del más antiguo al más nuevo
function htmlStockPorLote(s) {
  const filas = s.filter(conLote).map((p) => {
    const ls = (E.stockLotes || []).filter((x) => x.producto_id === p.id && (x.disp_sueltas || x.disp_cajas))
      .sort((a, b) => (a.lote ? 1 : 0) - (b.lote ? 1 : 0) || String(a.dia).localeCompare(String(b.dia)));
    if (!ls.length) return '';
    return `<tr class="lote-prod"><td colspan="3"><i class="punto ${CLASE_VARIEDAD[p.variedad] || ''}"></i><b>${esc(p.nombre)}</b></td></tr>` + ls.map((x) => `<tr>
      <td>${x.lote ? htmlLote(x.lote) : '<span class="chico">Sin lote</span>'}</td><td class="chico">${x.vence ? 'vence ' + fechaLote(x.vence) : ''}</td>
      <td class="num ${x.disp_sueltas < 0 || x.disp_cajas < 0 ? 'neg' : ''}">${[x.disp_cajas ? plural(x.disp_cajas, 'caja', 'cajas') : '', x.disp_sueltas ? plural(x.disp_sueltas, 'suelto', 'sueltos') : ''].filter(Boolean).join(' + ')}</td></tr>`).join('');
  }).join('');
  if (!filas) return '';
  const abierto = leer('stock_lotes') === '1';
  return `<details class="tarjeta plegable" id="stLotes" ${abierto ? 'open' : ''}><summary><h3>Por lote</h3></summary>
    <table class="tabla compacta stock-lotes">${filas}</table>
    <p class="chico">Lo disponible de cada lote (sin lo ya armado en pedidos). "Sin lote" es lo que había antes de los lotes: sale primero. Si algo no cuadra, <b>Corregir stock</b> y escribe lo de cada lote.</p></details>`;
}

// Devolución (pedido de Berni, 03-12-2026): alguien le devuelve a la bodega productos que no usó. Suben el stock, no son envasado
// y no piden clave. Una fila por producto (se pistolea, se escribe o se elige con la flechita) con su cantidad; "+ Agregar otro
// producto" suma filas hacia abajo. Pistolear un producto que ya está en otra fila le suma 1 a esa fila.
// La ventana maneja su propia pistola: no pasa por encolar(), que quedaría esperando a que la ventana se cierre.
async function ingresarDevolucion() {
  const nombres = [...new Set([...E.nombres.values(), 'Berni', 'Maida'])];
  if (!(E.lotes || []).length) await cargarLotesSilencio();
  const pr = dialogo({ titulo: '↪️ Ingresar devolución', aceptar: 'Sumar al stock',
    html: `<p class="chico">Una fila por producto: pistoléalo, escríbelo o elígelo con la flechita ▾, y pon cuántos devolvieron.</p>
      <div class="dev-cab"><span>Producto</span><span>Cantidad</span><span></span><span></span></div>
      <div id="devFilas"></div>
      <button type="button" class="sec mini" id="devMas">+ Agregar otro producto</button>
      <div class="dos-col dev-quien-fila"><label>¿Quién devolvió?<input class="dev-quien" list="devNombres" autocomplete="off" placeholder="Ej.: Berni"></label>
        <label>Nota (opcional)<input class="dev-nota" autocomplete="off" placeholder="Ej.: sobró de la feria"></label></div>
      <datalist id="devNombres">${nombres.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
      <p class="chico">Suma al stock sin contar como envasado. Se puede deshacer.</p>`,
    alAceptar: (d) => ({ quien: d.querySelector('.dev-quien').value.trim(), nota: d.querySelector('.dev-nota').value.trim() }) });
  const caja = [...document.querySelectorAll('.dialogo')].pop(); caja.classList.add('ancha');
  const cont = caja.querySelector('#devFilas'); const ok = caja.querySelector('.dlg-ok'); const quien = caja.querySelector('.dev-quien');
  const filas = [];
  const cantDe = (f) => parseInt(f.cant.value, 10);
  const validar = () => {
    const usadas = filas.filter((f) => f.producto || f.inp.value.trim());
    ok.disabled = !usadas.length || !usadas.every((f) => f.producto && cantDe(f) >= 1 && cantDe(f) <= 999) || !quien.value.trim();
  };
  // Fila vacía al final (para el siguiente producto); si no hay, se crea
  const filaVacia = () => filas.find((f) => !f.producto && !f.inp.value.trim()) || nuevaFila();
  const porCodigo = (f, cod) => {
    const { p, tipo } = buscarCodigo(cod);
    poner(f, p, tipo === 'caja' && p.caja_controlada ? 'caja' : 'unidad', true);
  };
  const poner = (f, p, unidad, pistola = false) => {
    if (!p.caja_controlada) unidad = 'unidad';
    const otra = pistola && filas.find((x) => x !== f && x.producto === p.id && x.unidad === unidad);
    if (otra) { otra.cant.value = (cantDe(otra) || 0) + 1; f.inp.value = ''; f.producto = null; }
    else {
      f.producto = p.id; f.unidad = unidad; f.inp.value = p.nombre;
      f.uni.innerHTML = p.caja_controlada ? `<option value="unidad">frascos</option><option value="caja">cajas de ${p.uds_por_caja}</option>` : '';
      f.uni.value = unidad; f.uni.classList.toggle('oculto', !p.caja_controlada);
      f.el.className = `dev-fila ${CLASE_VARIEDAD[p.variedad] || ''}`;
      f.loteEt.classList.toggle('oculto', !conLote(p)); // todos los lotes de esa miel (sugerido: el más nuevo con ese producto) o "Sin lote"
      f.lote.innerHTML = conLote(p) ? opcionesTodosLotes(p).html : '';
    }
    f.sug.innerHTML = ''; f.sug.classList.remove('todos');
    pitido(true); validar();
    if (pistola) filaVacia().inp.focus(); else { f.cant.focus(); f.cant.select(); }
  };
  function nuevaFila() {
    const el = document.createElement('div'); el.className = 'dev-fila';
    el.innerHTML = `<div class="dev-prod"><div class="combo"><input class="dev-p" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Pistolea o escribe" aria-label="Producto">
        <button type="button" class="flecha" aria-label="Ver todos los productos" title="Ver todos los productos">▾</button></div><ul class="sugerencias"></ul></div>
      <input class="dev-c" type="number" min="1" max="999" inputmode="numeric" value="1" aria-label="Cantidad">
      <select class="dev-u oculto" aria-label="Unidad"></select>
      <button type="button" class="cruz" aria-label="Quitar esta fila">×</button>
      <label class="dev-lote oculto"><span class="chico">Lote (el de la etiqueta)</span><select class="dev-l sel-lote"></select></label>`;
    const f = { el, producto: null, unidad: 'unidad', inp: el.querySelector('.dev-p'), cant: el.querySelector('.dev-c'), uni: el.querySelector('.dev-u'), sug: el.querySelector('.sugerencias'), lote: el.querySelector('.dev-l'), loteEt: el.querySelector('.dev-lote') };
    const elegir = (p) => poner(f, p, 'unidad');
    f.inp.oninput = () => {
      f.producto = null; f.el.className = 'dev-fila'; f.uni.classList.add('oculto'); f.loteEt.classList.add('oculto');
      const q = f.inp.value.trim();
      if (/[a-zñ]/i.test(q)) listaProductos(f.sug, buscarProductos(q), elegir, 'Ningún producto con ese nombre.');
      else { f.sug.innerHTML = ''; f.sug.classList.remove('todos'); }
      validar();
    };
    f.inp.onkeydown = (ev) => {
      if (ev.key === 'Escape') { f.sug.innerHTML = ''; f.sug.classList.remove('todos'); return; }
      if (ev.key !== 'Enter' && !(ev.key === 'Tab' && f.inp.value.trim() && !f.producto)) return;
      ev.preventDefault();
      const v = f.inp.value.trim(); if (!v || f.producto) { if (f.producto) { f.cant.focus(); f.cant.select(); } return; }
      if (/[a-zñ]/i.test(v)) { const ps = buscarProductos(v); if (ps.length) elegir(ps[0]); return; }
      f.inp.value = '';
      try { porCodigo(f, v); } catch (e) { pitido(false); aviso(mensaje(e), 'error'); }
    };
    el.querySelector('.flecha').onmousedown = (ev) => ev.preventDefault();
    el.querySelector('.flecha').onclick = () => {
      if (f.sug.classList.contains('todos')) { f.sug.innerHTML = ''; f.sug.classList.remove('todos'); return; }
      listaProductos(f.sug, todosLosProductos(), elegir, 'No hay productos.', true);
    };
    f.cant.oninput = validar;
    // Enter en la cantidad: pasa a la fila siguiente. Si la pistola escribió un código en la cantidad, se separa y va a otra fila.
    f.cant.onkeydown = (ev) => {
      if (ev.key !== 'Enter') return;
      ev.preventDefault();
      const v = f.cant.value.trim();
      if (/^\d{6,}$/.test(v)) {
        const cod = codigoDesde(v);
        f.cant.value = v.length > cod.length ? v.slice(0, v.length - cod.length) : '1';
        try { porCodigo(filaVacia(), cod); } catch (e) { pitido(false); aviso(mensaje(e), 'error'); }
        validar(); return;
      }
      filaVacia().inp.focus();
    };
    f.uni.onchange = () => { f.unidad = f.uni.value; };
    el.querySelector('.cruz').onclick = () => {
      filas.splice(filas.indexOf(f), 1); el.remove();
      if (!filas.length) nuevaFila(); validar();
    };
    cont.appendChild(el); filas.push(f);
    return f;
  }
  caja.querySelector('#devMas').onclick = () => { filaVacia().inp.focus(); };
  quien.oninput = validar;
  // Si la pistola escribe sin que haya un campo con el foco, el código va a la fila vacía
  const teclas = (ev) => {
    const a = document.activeElement;
    if (!document.body.contains(cont) || (a && a.matches('input, select, textarea'))) return;
    if (/^[0-9]$/.test(ev.key) && !ev.ctrlKey && !ev.metaKey && !ev.altKey) { ev.preventDefault(); const f = filaVacia(); f.inp.value += ev.key; f.inp.focus(); }
  };
  document.addEventListener('keydown', teclas);
  nuevaFila().inp.focus(); validar();
  const r = await pr; document.removeEventListener('keydown', teclas);
  if (!r.ok) return;
  const c = filas.filter((f) => f.producto && cantDe(f) >= 1).map((f) => ({ producto: f.producto, unidad: f.unidad, cantidad: cantDe(f), lote: conLote(E.productos.get(f.producto)) ? f.lote.value || null : null }));
  if (!c.length || !r.valor.quien) return;
  encolar(async () => {
    const texto = textoCarro(c);
    const res = await rpc('op_devolucion', { p_lineas: c, p_quien: r.valor.quien, p_nota: r.valor.nota || null });
    pitido(true);
    aviso(`Devolución de ${r.valor.quien} sumada al stock: ${texto}.`, 'ok', { texto: 'Deshacer', fn: () => encolar(async () => {
      await rpc('op_anular', { p_operacion: res.operacion, p_motivo: `Devolución deshecha al momento por ${E.nombre}` });
      aviso('Devolución deshecha.', 'ok'); if (E.pantalla === 'stock') ir('stock', {}, { historial: false });
    }) });
    if (E.pantalla === 'stock') ir('stock', {}, { historial: false });
  });
}

// Pérdida estimada del pozo: lo que entró hace más de un año y no salió como líquida (ya no se cuenta como disponible)
function htmlPerdidaRestos(restos) {
  const con = (restos || []).filter((r) => Number(r.kg_perdida) >= 0.05);
  if (!con.length) return '';
  return `<p class="chico"><b>Pérdida estimada:</b> ${con.map((r) => `${VARIEDADES[r.variedad]} ~${num(r.kg_perdida)} kg`).join(' · ')}.
    <span class="sutil">Restos de hace más de un año que no salieron como líquida (la líquida sale primero de lo más antiguo). Ya no se cuentan como disponibles.</span></p>`;
}

// Pozo de restos en Tambores: uno por miel, todos los tambores juntos
function htmlPozoRestos(restos) {
  const con = (restos || []).filter((r) => Math.abs(Number(r.kg_disponibles)) >= 0.05 || Number(r.kg_perdida) >= 0.05);
  return `<section class="tarjeta"><h3>🪣 Restos disponibles para calentar <span class="chico">(suma de todo lo que queda por tipo)</span></h3>
    ${con.length ? `<table class="tabla compacta stock-tabla">${con.map((r) => `<tr><td><i class="punto ${CLASE_VARIEDAD[r.variedad]}"></i>${VARIEDADES[r.variedad]}</td>
      <td class="num ${Number(r.kg_disponibles) < 0 ? 'neg' : ''}">~${num(r.kg_disponibles)} kg</td></tr>`).join('')}</table>` : '<p class="nota">No hay restos.</p>'}
    <p class="chico sutil">Al marcar un tambor como usado, los kilos que quedan para calentar se suman a los restos de su miel; la líquida envasada sale de ahí. Para corregirlo, ve a <b>Stock</b>.</p>${htmlPerdidaRestos(restos)}</section>`;
}

// Corregir los kilos de restos de una miel (con la clave): se escribe lo que hay de verdad para calentar
async function corregirRestos(r) {
  if (!r) return;
  if (!(await pedirClave(`Corregir los restos de ${VARIEDADES[r.variedad]}`))) return;
  const res = await dialogo({ titulo: `Restos de ${VARIEDADES[r.variedad]}`, aceptar: 'Guardar corrección',
    html: `<p class="chico">La app tiene ~${num(r.kg_disponibles)} kg para calentar.</p>
      <label>Kilos que hay de verdad (aproximados)<input class="cr-kg" type="text" inputmode="decimal" value="${esc(String(Math.max(0, Math.round(Number(r.kg_disponibles) * 10) / 10)).replace('.', ','))}"></label>
      <label>¿Por qué? <input class="cr-nota" autocomplete="off" placeholder="Ej.: se botó la capa de impurezas"></label>`,
    alAceptar: (d) => ({ kg: Number(String(d.querySelector('.cr-kg').value).replace(',', '.')), nota: d.querySelector('.cr-nota').value.trim() }) });
  if (!res.ok) return;
  if (!(res.valor.kg >= 0)) throw new Error('Escribe los kilos (0 o más).');
  await rpc('op_restos_corregir', { p_variedad: r.variedad, p_kg: res.valor.kg, p_nota: `Corrección de restos${res.valor.nota ? `: ${res.valor.nota}` : ''}` });
  pitido(true); aviso(`Restos de ${VARIEDADES[r.variedad]}: quedan ~${num(res.valor.kg)} kg.`, 'ok');
  ir('stock', {}, { historial: false });
}

// Corregir el stock de un producto: se escribe lo que hay físicamente en la bodega (incluido lo apartado en pedidos)
// y la app registra solo la diferencia, como un ajuste que se puede deshacer en el Historial.
async function corregirStock(id, s) {
  if (!s.length) throw new Error('Espera a que cargue el stock.');
  if (!(await pedirClave('Corregir el stock'))) return;
  await cargarLotesSilencio();
  const opciones = s.map((x) => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('');
  const pr = dialogo({ titulo: 'Corregir stock', aceptar: 'Guardar corrección',
    html: `<label>Producto<select class="cs-prod">${opciones}</select></label>
      <p class="chico cs-tiene"></p>
      <div class="dos-col cs-total"><label class="cs-lbl-cajas">Cajas en la bodega<input class="cs-cajas" type="number" min="0" inputmode="numeric"></label>
        <label><span class="cs-lbl-sueltas">Frascos sueltos en la bodega</span><input class="cs-sueltas" type="number" min="0" inputmode="numeric"></label></div>
      <div class="cs-lotes oculto"><div class="cs-lote-cab"><span>Lote</span><span class="cs-c">Cajas</span><span>Sueltos</span></div><div class="cs-filas"></div>
        <button type="button" class="enlace chico cs-mas">+ agregar lote</button></div>
      <label>¿Por qué? <input class="cs-nota" autocomplete="off" placeholder="Ej.: se registraron de más"></label>
      <p class="chico">Cuenta todo lo que hay físicamente, también lo ya armado para pedidos que aún no retiran.</p>`,
    alAceptar: (d) => ({ id: d.querySelector('.cs-prod').value, cajas: d.querySelector('.cs-cajas').value, sueltas: d.querySelector('.cs-sueltas').value, nota: d.querySelector('.cs-nota').value.trim(),
      lotes: [...d.querySelectorAll('.cs-fila')].map((f) => ({ lote: f.querySelector('.cs-l').value, cajas: f.querySelector('.cs-lc').value, sueltas: f.querySelector('.cs-ls').value })) }) });
  const caja = [...document.querySelectorAll('.dialogo')].pop();
  // Mieles con lote: una fila por lote con lo que la app tiene (cajas y sueltos); se escribe lo que hay de verdad.
  // "+ agregar lote" suma un lote que la app no tiene (de esa miel, o "Sin lote"). Un lote que ya no está se deja en 0.
  const filaLote = (x, l) => {
    const fijo = l && l.lote !== undefined;
    const sel = fijo ? `<select class="cs-l sel-lote" disabled><option value="${esc(valorLote(l))}">${esc(l.lote ? `${l.lote} (envasado ${fechaLote(l.dia)})` : 'Sin lote')}</option></select>`
      : `<select class="cs-l sel-lote">${opcionesTodosLotes(x).html}</select>`;
    return `<div class="cs-fila">${sel}<input class="cs-lc ${x.caja_controlada ? '' : 'oculto'}" type="number" min="0" inputmode="numeric" value="${fijo ? l.cajas : 0}" aria-label="Cajas">
      <input class="cs-ls" type="number" min="0" inputmode="numeric" value="${fijo ? l.sueltas : 0}" aria-label="Sueltos"></div>`;
  };
  const pintar = () => {
    // 18-12-2026 (Berni): en Stock no se ven ni se corrigen lotes, solo totales; la base saca de los lotes más antiguos
    // (op_conteo) y lo que sube queda «sin lote». Los lotes quedan para el historial.
    const x = s.find((y) => y.id === caja.querySelector('.cs-prod').value); const lotes = false;
    caja.querySelector('.cs-tiene').textContent = `La app tiene en la bodega: ${textoStock(x, x.sueltas, x.cajas)}${x.comp_sueltas || x.comp_cajas ? ' (incluye lo armado en pedidos por retirar)' : ''}${lotes ? '. Escribe lo que hay de cada lote' : ''}.`;
    caja.querySelector('.cs-total').classList.toggle('oculto', lotes);
    caja.querySelector('.cs-lotes').classList.toggle('oculto', !lotes);
    if (lotes) {
      const ls = (E.stockLotes || []).filter((y) => y.producto_id === x.id && (y.sueltas || y.cajas))
        .sort((a, b) => (a.lote ? 1 : 0) - (b.lote ? 1 : 0) || String(a.dia).localeCompare(String(b.dia)));
      caja.querySelector('.cs-filas').innerHTML = ls.map((l) => filaLote(x, l)).join('') || '<p class="chico cs-vacio">La app no tiene stock de este producto en ningún lote. Agrega los lotes que hay.</p>';
      caja.querySelector('.cs-c').classList.toggle('oculto', !x.caja_controlada);
    }
    caja.querySelector('.cs-lbl-cajas').classList.toggle('oculto', !x.caja_controlada);
    caja.querySelector('.cs-cajas').value = x.caja_controlada ? x.cajas : '';
    caja.querySelector('.cs-sueltas').value = x.sueltas;
    caja.querySelector('.cs-lbl-sueltas').textContent = x.caja_controlada ? 'Frascos sueltos en la bodega' : `${unidadDe(x)[1][0].toUpperCase()}${unidadDe(x)[1].slice(1)} en la bodega`;
  };
  caja.querySelector('.cs-mas').onclick = () => {
    const x = s.find((y) => y.id === caja.querySelector('.cs-prod').value);
    caja.querySelector('.cs-vacio')?.remove();
    caja.querySelector('.cs-filas').insertAdjacentHTML('beforeend', filaLote(x, null));
  };
  caja.querySelector('.cs-prod').onchange = pintar; pintar();
  const r = await pr; if (!r.ok) return;
  const x = s.find((y) => y.id === r.valor.id);
  const sueltas = parseInt(r.valor.sueltas, 10); const cajas = x.caja_controlada ? parseInt(r.valor.cajas, 10) : 0;
  if (!(sueltas >= 0) || (x.caja_controlada && !(cajas >= 0))) throw new Error('Escribe cantidades de 0 o más.');
  if (sueltas === x.sueltas && (!x.caja_controlada || cajas === x.cajas)) { aviso('No cambió nada: la cantidad es la misma que tiene la app.'); return; }
  const nota = `Corrección de stock${r.valor.nota ? `: ${r.valor.nota}` : ''}`;
  if (x.id === 'pack' && sueltas > x.sueltas && !(await confirmar(`Subir los packs de ${x.sueltas} a ${sueltas} descuenta ${sueltas - x.sueltas} frascos de Ulmo, Bosque Nativo y Quillay 300 g, porque la app entiende que los armaste ahora.\nSi esos packs ya estaban armados y no se habían registrado, usa el Conteo de inventario y cuenta también los frascos de 300 g.`,
    { titulo: '¿Armaste estos packs ahora?', aceptar: 'Sí, los armé ahora' }))) return;
  const res = await rpc('op_conteo', { p_items: [{ producto: x.id, sueltas, cajas: x.caja_controlada ? cajas : null }], p_nota: nota });
  pitido(true);
  aviso(`${x.nombre}: queda en ${textoStock(x, sueltas, cajas)}.`, 'ok', { texto: 'Deshacer', fn: () => encolar(async () => {
    await rpc('op_anular', { p_operacion: res.operacion, p_motivo: `Corrección deshecha al momento por ${E.nombre}` });
    aviso('Corrección deshecha.', 'ok'); if (E.pantalla === 'stock') ir('stock', {}, { historial: false });
  }) });
  ir('stock', {}, { historial: false });
}

async function corregirStockLotes(x, v) {
  const items = []; const vistos = new Set();
  for (const l of v.lotes) {
    const sueltas = parseInt(l.sueltas, 10); const cajas = x.caja_controlada ? parseInt(l.cajas, 10) : 0;
    if (!(sueltas >= 0) || !(cajas >= 0)) throw new Error('Escribe cantidades de 0 o más en cada lote.');
    if (vistos.has(l.lote)) throw new Error(`El ${textoLoteElegido(l.lote)} está dos veces: deja una sola fila por lote.`);
    vistos.add(l.lote); items.push({ lote: l.lote, sueltas, cajas: x.caja_controlada ? cajas : null });
  }
  if (!items.length) throw new Error('Agrega al menos un lote.');
  const nota = `Corrección de stock por lote${v.nota ? `: ${v.nota}` : ''}`;
  let res;
  try { res = await rpc('op_ajuste_lotes', { p_producto: x.id, p_items: items, p_nota: nota }); } catch (e) {
    if (e.codigo === 'SIN_CAMBIOS') { aviso('No cambió nada: las cantidades son las mismas que tiene la app.'); return; }
    throw e;
  }
  avisosDe(res); pitido(true);
  const tot = items.reduce((a, i) => ({ s: a.s + i.sueltas, c: a.c + (i.cajas || 0) }), { s: 0, c: 0 });
  aviso(`${x.nombre}: corregido por lote (en total ${textoStock(x, tot.s, tot.c)}).`, 'ok', { texto: 'Deshacer', fn: () => encolar(async () => {
    await rpc('op_anular', { p_operacion: res.operacion, p_motivo: `Corrección deshecha al momento por ${E.nombre}` });
    aviso('Corrección deshecha.', 'ok'); if (E.pantalla === 'stock') ir('stock', {}, { historial: false });
  }) });
  ir('stock', {}, { historial: false });
}

// Cuántos tambores hay de cada miel: cerrados (sin usar, disponibles) y abiertos. Se usa en Stock y en Tambores.
function htmlResumenTambores(t) {
  const de = (v, est) => t.filter((x) => x.variedad === v && x.estado === est);
  const kg = (ts) => ts.reduce((a, x) => a + Number(x.kg_restantes), 0);
  return `<div class="tamb-resumen">${Object.entries(VARIEDADES).map(([v, n]) => { const c = de(v, 'sin_abrir'); const a = de(v, 'abierto');
    return `<div class="tamb-var ${CLASE_VARIEDAD[v]}"><span class="nombre">${n}</span>
      <span class="cuantos"><b>${c.length}</b> ${c.length === 1 ? 'tambor disponible' : 'tambores disponibles'}</span>
      <span class="chico">${c.length ? `${num(kg(c))} kg cerrados · ` : ''}${a.length ? `${plural(a.length, 'abierto', 'abiertos')} (quedan ${num(kg(a))} kg)` : 'ninguno abierto'}</span></div>`; }).join('')}</div>`;
}

// ───────── Tambores ─────────
// Tres estados para llevar la cuenta: cerrados (sin usar, disponibles en bodega), abiertos (en uso) y usados (terminados).
// En la base: sin_abrir = cerrado, abierto = abierto, cerrado = usado.

PANTALLAS.tambores = async () => {
  app.innerHTML = guia('tambores_v10', [
    '<b>Registrar tambores</b>: una fila por tambor con número, kilos y cosecha. <b>+ Agregar fila</b> copia la anterior.',
    '<b>Abrir</b>: cuando empiezas a envasar de él.',
    '<b>Marcar como usado</b>: cuando ya raspaste todo y solo queda para líquida. Te pregunta si traspasaste lo que quedaba a otro tambor (a cuál y cuántos kilos, más o menos) y cuántos kilos quedan para calentar.',
    '<b>Terminar</b>: cuando quedó vacío.',
    'Si pasas miel de un tambor a otro y los dos siguen en uso, toca <b>Eché miel de otro tambor</b>.',
  ]) + `<div id="resT"></div>
  <hr class="mini-sep">
  <div id="listaT"><p class="nota">Cargando…</p></div>
  <button type="button" class="ancho" id="btnNuevoT">+ Registrar tambores</button>
  <form id="fTambor" class="tarjeta oculto">
    <h3>Registrar tambores</h3>
    <label>Miel</label><div class="opciones" id="fVar">${Object.entries(VARIEDADES).map(([v, n]) => `<button type="button" class="var-btn ${CLASE_VARIEDAD[v]}" data-var="${v}">${n}</button>`).join('')}</div>
    <div class="tabla-scroll"><table class="tabla compacta filas-tambor"><thead><tr><th>N.º</th><th>Kilos</th><th>Mes de cosecha</th><th>Año</th><th>Nombre (opcional)</th><th></th></tr></thead>
      <tbody id="filasT"></tbody></table></div>
    <button type="button" class="sec mini" id="masFilaT">+ Agregar fila</button>
    <p class="chico" id="vistaLote"></p>
    <label class="check" id="lblAbrir"><input type="checkbox" name="abrir"> Lo abro ahora (voy a envasar de él)</label>
    <div class="fila-botones"><button type="submit" id="btnRegT">Registrar</button><button type="button" class="sec" id="cancTambor">Cancelar</button></div>
  </form>
  <div id="usadosT"></div>`;
  const f = $('#fTambor'); let variedad = null;
  const tbody = $('#filasT');
  const opMes = (sel) => `<option value="">—</option>${MESES.map((m, k) => `<option value="${k + 1}" ${Number(sel) === k + 1 ? 'selected' : ''}>${m}</option>`).join('')}`;
  // Una fila por tambor; la nueva copia cosecha, kilos y nombre de la anterior y sigue con el número siguiente
  const agregarFila = (enfocar = true) => {
    const ult = tbody.lastElementChild; const val = (c) => (ult ? ult.querySelector(c).value : '');
    const n = parseInt(val('.ft-num'), 10);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input class="ft-num" type="number" min="1" max="999" inputmode="numeric" value="${n >= 1 ? n + 1 : ''}" aria-label="Número"></td>
      <td><input class="ft-kg" type="text" inputmode="decimal" autocomplete="off" value="${esc(val('.ft-kg'))}" placeholder="Ej.: 291,4" aria-label="Kilos"></td>
      <td><select class="ft-mes" aria-label="Mes de cosecha">${opMes(val('.ft-mes'))}</select></td>
      <td><input class="ft-anio" type="number" min="2000" max="2100" inputmode="numeric" value="${esc(val('.ft-anio') || new Date().getFullYear())}" aria-label="Año de cosecha"></td>
      <td><input class="ft-nom" autocomplete="off" value="${esc(val('.ft-nom'))}" placeholder="Ej.: Don Pedro" aria-label="Nombre"></td>
      <td><button type="button" class="cruz" aria-label="Quitar fila">×</button></td>`;
    tr.querySelector('.cruz').onclick = () => { if (tbody.children.length > 1) tr.remove(); else tr.querySelectorAll('input').forEach((i) => { if (!i.classList.contains('ft-anio')) i.value = ''; }); vista(); };
    tr.querySelectorAll('input, select').forEach((i) => { i.oninput = vista; i.onchange = vista; });
    tbody.appendChild(tr); vista();
    if (enfocar) (tr.querySelector('.ft-num').value ? tr.querySelector('.ft-kg') : tr.querySelector('.ft-num')).focus();
  };
  const elegirVar = (v) => { variedad = v; f.querySelectorAll('[data-var]').forEach((b) => b.classList.toggle('elegida', b.dataset.var === v)); vista(); };
  f.querySelectorAll('[data-var]').forEach((b) => { b.onclick = () => elegirVar(b.dataset.var); });
  // Vista previa: cuántos van y el lote del primer día del primero
  function vista() {
    const filas = leerFilasTambor(tbody); const k = tbody.children.length;
    $('#lblAbrir').classList.toggle('oculto', k > 1); if (k > 1) f.abrir.checked = false;
    const p = filas[0];
    $('#vistaLote').textContent = filas.length ? `${plural(filas.length, 'tambor listo', 'tambores listos')} para registrar.`
      + (variedad && p && p.numero && p.mes && p.anio ? ` Lote del primer día del n.º ${p.numero}: ${DIGITO_MIEL[variedad]}${p.numero}1${String(p.mes).padStart(2, '0')}${p.anio}.` : '') : '';
  }
  const cerrarForm = () => { f.reset(); elegirVar(null); tbody.innerHTML = ''; agregarFila(false); $('#vistaLote').textContent = ''; f.classList.add('oculto'); $('#btnNuevoT').classList.remove('oculto'); };
  agregarFila(false);
  $('#masFilaT').onclick = () => agregarFila();
  $('#btnNuevoT').onclick = () => { f.classList.remove('oculto'); $('#btnNuevoT').classList.add('oculto'); tbody.querySelector('.ft-num').focus(); };
  $('#cancTambor').onclick = cerrarForm;
  f.onsubmit = (ev) => { ev.preventDefault(); encolar(async () => { if (await registrarTambores(f, variedad, tbody)) { cerrarForm(); await pintarTambores(); } }); };
  await pintarTambores();
};

// Filas completas del formulario (las vacías se ignoran)
function leerFilasTambor(tbody) {
  return [...tbody.children].map((tr, k) => ({
    fila: k + 1,
    numero: parseInt(tr.querySelector('.ft-num').value, 10) || null,
    kg: Number(String(tr.querySelector('.ft-kg').value).replace(',', '.')) || null,
    mes: parseInt(tr.querySelector('.ft-mes').value, 10) || null,
    anio: parseInt(tr.querySelector('.ft-anio').value, 10) || null,
    nombre: tr.querySelector('.ft-nom').value.trim(),
    vacia: !tr.querySelector('.ft-num').value && !tr.querySelector('.ft-kg').value,
  })).filter((x) => !x.vacia);
}

// Nombre del tambor en las tablas: número y cosecha, el nombre libre si tiene, y los kilos recibidos o cedidos por mezcla
const nombreCelda = (t) => `<b>${esc(nombreTambor(t))}</b>${t.numero && t.identificacion ? ` <span class="chico">${esc(t.identificacion)}</span>` : ''}`
  + (Math.abs(Number(t.kg_mezcla || 0)) > 0.001 ? `<br><span class="chico">${Number(t.kg_mezcla) > 0 ? `recibió ~${num(t.kg_mezcla)} kg de otro tambor o de raspados` : `cedió ~${num(-t.kg_mezcla)} kg a otro tambor`}</span>` : '')
  + (!t.numero ? '<br><span class="chico falta">Sin número ni cosecha: toca Corregir para tener lote</span>' : '');

async function pintarTambores() {
  const [, restos] = await Promise.all([cargarTambores(), consulta(sb.from('v_restos').select('*')).catch(() => [])]);
  const lista = tamboresConCola(E.todosTambores);
  const c = $('#listaT'); if (!c) return;
  $('#resT').innerHTML = `<section class="tarjeta destacada"><h3>Tambores disponibles</h3>${htmlResumenTambores(lista)}</section>`;
  const porVar = (a, b) => (ORDEN_VARIEDAD[a.variedad] ?? 9) - (ORDEN_VARIEDAD[b.variedad] ?? 9) || a.id - b.id;
  const abiertos = lista.filter((t) => t.estado === 'abierto').sort(porVar);
  const cerrados = lista.filter((t) => t.estado === 'sin_abrir').sort(porVar);
  const usados = lista.filter((t) => t.estado === 'cerrado' || t.estado === 'terminado').sort((a, b) => new Date(b.cerrado_en) - new Date(a.cerrado_en) || b.id - a.id);
  const miel = (t) => `<span class="miel ${CLASE_VARIEDAD[t.variedad]}"><i class="punto"></i>${VARIEDADES[t.variedad]}</span>`;
  const btn = (t, a, txt, cls = 'sec') => `<button type="button" class="mini ${cls}" data-t="${t.id}" data-accion="${a}">${txt}</button>`;
  // Abierto sin nada envasado ni mezclado: la apertura se puede deshacer (vuelve a Cerrados)
  const sinUso = (t) => Number(t.kg_envasados) === 0 && Math.abs(Number(t.kg_mezcla || 0)) < 0.001 && t.id > 0;
  // Abiertos en tabla, igual que cerrados y usados; una barrita muestra lo que queda
  const filaAbierto = (t) => {
    const pct = Math.max(0, Math.min(100, (Number(t.kg_restantes) / Number(t.kg_iniciales)) * 100));
    return `<tr class="${CLASE_VARIEDAD[t.variedad]}"><td>${nombreCelda(t)}${t.local && (t.id > 0 || t.identificacion || t.numero) ? ' <span class="etiqueta pendiente">por subir</span>' : ''}</td><td>${miel(t)}</td>
      <td class="num">${num(t.kg_restantes)} kg<span class="barrita"><i style="width:${pct}%"></i></span></td><td class="num">${num(t.kg_iniciales)} kg</td><td class="num">${num(t.kg_envasados)} kg</td>
      <td class="acciones">${sinUso(t) ? btn(t, 'desabrir', 'Deshacer apertura') : ''}${btn(t, 'usado', 'Marcar como usado', 'btn-miel')}${btn(t, 'corregir', 'Corregir')}${btn(t, 'anular', 'Anular', 'peligro')}</td></tr>`;
  };
  c.innerHTML = `<section class="tarjeta"><h3>🟢 Abiertos <span class="chico">(en uso: ${abiertos.length})</span></h3>
      ${abiertos.length ? '<p><button type="button" class="sec mini" id="btnMezclaT">🔀 Eché miel de otro tambor</button></p>' : ''}
      ${abiertos.length ? `<div class="tabla-scroll"><table class="tabla compacta tamb-tabla"><tr><th>Tambor</th><th>Miel</th><th class="num">Quedan</th><th class="num">Peso</th><th class="num">Envasado</th><th></th></tr>
        ${abiertos.map(filaAbierto).join('')}</table></div>` : '<p class="nota">No hay tambores abiertos.</p>'}</section>
    <section class="tarjeta"><h3>🔒 Cerrados <span class="chico">(sin usar, disponibles en bodega: ${cerrados.length})</span></h3>
      ${cerrados.length ? `<div class="tabla-scroll"><table class="tabla compacta tamb-tabla"><tr><th>Tambor</th><th>Miel</th><th class="num">Peso</th><th></th></tr>
        ${cerrados.map((t) => `<tr class="${CLASE_VARIEDAD[t.variedad]}"><td>${nombreCelda(t)}${t.local && (t.id > 0 || t.identificacion || t.numero) ? ' <span class="etiqueta pendiente">por subir</span>' : ''}</td><td>${miel(t)}</td><td class="num">${num(t.kg_iniciales)} kg</td>
          <td class="acciones">${btn(t, 'abrir', 'Abrir', '')}${btn(t, 'corregir', 'Corregir')}${btn(t, 'anular', 'Anular', 'peligro')}</td></tr>`).join('')}</table></div>`
      : '<p class="nota">No hay tambores cerrados.</p>'}</section>`;
  // Usados agrupados por el año en que se terminaron; el año más reciente queda abierto
  const anio = (t) => new Date(t.cerrado_en || t.abierto_en || t.ingresado_en).getFullYear();
  const anios = [...new Set(usados.map(anio))].sort((a, b) => b - a);
  // Para calentar: lo que dijo la Pipa al marcarlo como usado (desde el 18-12-2026); antes pasaba entero lo que le quedaba según la app.
  // Merma: lo que la app calculaba menos lo que dijo la Pipa (solo desde el 18-12)
  const calentar = (t) => (t.kg_calentar != null ? Number(t.kg_calentar) : Number(t.kg_restos || 0));
  const merma = (t) => (t.kg_calentar != null ? Number(t.kg_restos || 0) - Number(t.kg_calentar) : null);
  // Usados (Berni, 18-12-2026): los kilos a la vista alarmaban. La fila muestra solo el tambor, la miel y el apicultor;
  // al tocarla se abre el detalle (kilos, traspasos y botones).
  const detalleUsado = (t) => {
    const mz = Number(t.kg_mezcla || 0); const m = merma(t);
    const dato = (et, v) => `<span><span class="chico">${et}</span> ${v}</span>`;
    return `<div class="usado-datos">${[dato('Peso', `${num(t.kg_iniciales)} kg`), dato('Envasado', `${num(t.kg_envasados)} kg`),
      Math.abs(mz) > 0.001 ? dato(mz > 0 ? 'Recibió de otro tambor' : 'Traspasó a otro tambor', `~${num(Math.abs(mz))} kg`) : '',
      dato('Para calentar', `~${num(calentar(t))} kg`), m !== null && Math.abs(m) >= 0.05 ? dato('Merma', `~${num(m)} kg`) : '',
      t.cerrado_en ? dato('Marcado como usado', new Date(t.cerrado_en).toLocaleDateString('es-CL')) : ''].filter(Boolean).join('')}</div>`;
  };
  // Los botones quedan en la fila, como antes (Berni, 18-12); al tocar el resto de la fila se abren los números
  const tablaUsados = (ts) => `<div class="tabla-scroll"><table class="tabla compacta tamb-tabla usados-tabla"><tr><th>Tambor</th><th>Apicultor</th><th>Miel</th><th></th><th></th></tr>
    ${ts.map((t) => `<tr class="${CLASE_VARIEDAD[t.variedad]} fila-usado" data-usado="${t.id}" tabindex="0" aria-expanded="false">
        <td><b>${esc(nombreTambor(t))}</b>${t.local && (t.id > 0 || t.identificacion || t.numero) ? ' <span class="etiqueta pendiente">por subir</span>' : ''}${t.estado === 'terminado' ? ' <span class="chico">✔ vacío</span>' : ''}</td>
        <td>${t.numero && t.identificacion ? esc(t.identificacion) : '<span class="chico">—</span>'}</td><td>${miel(t)}</td>
        <td class="acciones">${t.estado === 'cerrado' ? btn(t, 'terminar', 'Terminar', '') : ''}${btn(t, 'reabrir', 'Reabrir')}${btn(t, 'corregir', 'Corregir')}</td><td class="flecha-fila">▸</td></tr>
      <tr class="detalle-usado oculto" data-detalle="${t.id}"><td colspan="5">${detalleUsado(t)}</td></tr>`).join('')}</table></div>`;
  $('#usadosT').innerHTML = `${htmlPozoRestos(restos)}<section class="tarjeta"><h3>✔️ Usados <span class="chico">(${usados.length}: ${usados.filter((t) => t.estado === 'terminado').length} terminados)</span></h3>
      ${usados.length ? anios.map((y, k) => { const ts = usados.filter((t) => anio(t) === y);
        return `<details class="anio" ${k === 0 ? 'open' : ''}><summary><b>${y}</b> <span class="chico">· ${plural(ts.length, 'tambor', 'tambores')} · ${num(ts.reduce((a, t) => a + Number(t.kg_envasados), 0))} kg envasados</span></summary>${tablaUsados(ts)}</details>`; }).join('')
      : '<p class="nota">Todavía no hay tambores usados.</p>'}</section>`;
  app.querySelectorAll('[data-t]').forEach((b) => { b.onclick = () => encolar(() => accionTambor(b.dataset.accion, Number(b.dataset.t), lista)); });
  // Tocar cualquier parte de la fila de un usado abre o cierra su detalle
  app.querySelectorAll('[data-usado]').forEach((tr) => {
    const alternar = () => { const d = app.querySelector(`[data-detalle="${tr.dataset.usado}"]`); const abre = d.classList.contains('oculto');
      d.classList.toggle('oculto', !abre); tr.setAttribute('aria-expanded', String(abre)); tr.querySelector('.flecha-fila').textContent = abre ? '▾' : '▸'; };
    tr.onclick = (ev) => { if (!ev.target.closest('button')) alternar(); }; // los botones de la fila hacen lo suyo, sin abrir el detalle
    tr.onkeydown = (ev) => { if (ev.target === tr && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); alternar(); } };
  });
  const bm = $('#btnMezclaT'); if (bm) bm.onclick = () => encolar(async () => { await mezclarTambores(); await pintarTambores(); });
}

// Si al abrir un tambor ya hay otros abiertos de la misma miel, pregunta por cada uno si se terminó
// (y, como al marcarlo como usado, si lo que le quedó se echó al tambor nuevo)
async function terminarOtrosAbiertos(otros, v, nuevo = null) {
  for (const x of otros) {
    const destinos = [nuevo, ...otros.filter((y) => y.id !== x.id)].filter(Boolean);
    await marcarUsado(x, destinos, { titulo: `¿Ya no envasas del tambor ${VARIEDADES[v]} ${nombreTambor(x)}?`, cancelar: 'No, sigue abierto' });
  }
}

// Marcar un tambor como usado («completar»: ya se raspó todo lo que sirve para batida). Decisión de Berni, 16 y 18-12-2026:
// 1. ¿Traspasaste lo que quedaba a otro tambor? A cuál y cuántos kg, aproximados: se suman al tambor que recibe.
// 2. La app calcula lo que debería quedar para calentar (le queda − lo traspasado) y además la Pipa dice cuánto cree que quedó;
//    al pozo de restos entra lo de la Pipa (en blanco: lo calculado). La diferencia queda como merma.
// Todo va en una sola llamada (tambor_cerrar, SQL 32). Devuelve null si se canceló; si no, { mezcla, destino, kg, calentar }.
async function marcarUsado(t, destinos, { titulo, cancelar = 'Cancelar' } = {}) {
  const resto = Number(t.kg_restantes); const v = t.variedad; const nombre = `${VARIEDADES[v]} ${nombreTambor(t)}`;
  const leerKg = (x) => (String(x).trim() === '' ? null : Number(String(x).replace(',', '.')));
  titulo = titulo || `¿Marcar el tambor ${nombre} como usado?`;
  // Diálogo como el del 16-12 (Berni lo prefirió, 18-12), con una sola cajita más al final: kilos para calentar (opcional)
  const intro = `<p>Ya no se envasa miel batida de él: pasa a Usados. Según la app le ${resto > 0.05 ? `quedan <b>${num(resto)} kg</b>` : 'queda <b>0 kg</b>'}.</p>`;
  const cajaCalentar = `<label>Kilos que quedan para calentar (aproximados)<input class="dlg-cal" type="text" inputmode="decimal" autocomplete="off"></label>`;
  const r = await dialogo({ titulo, aceptar: 'Sí, marcar como usado', cancelar,
    html: intro + (destinos.length ? `<p><b>¿Qué hiciste con lo que le quedó?</b></p>
      ${destinos.map((d, k) => `<label class="radio"><input type="radio" name="dlgTras" value="${d.id}" ${k === 0 ? 'checked' : ''}> Eché parte al tambor <b>${esc(nombreTambor(d))}</b></label>`).join('')}
      <label class="dlg-kg-tras">Kilos que echaste (aproximados)<input class="dlg-kg" type="text" inputmode="decimal" autocomplete="off" placeholder="Ej.: 5"></label>
      <label class="radio"><input type="radio" name="dlgTras" value="no"> Todo queda para calentar</label>
      ${cajaCalentar}
      <p class="chico">Lo que no echaste a otro tambor queda en los restos para calentar de ${VARIEDADES[v]}. Si dejas los kilos para calentar en blanco, se usa lo que calcula la app.</p>`
      : `${cajaCalentar}<p class="chico">Lo que le quede se suma a los restos para calentar de ${VARIEDADES[v]} (para miel líquida). Si lo dejas en blanco, se usa lo que calcula la app.</p>`),
    alAbrir: (f) => {
      // La cajita de kilos para calentar muestra de fondo lo que calcula la app (le queda − lo que se echó a otro tambor)
      const caja = f.querySelector('.dlg-kg-tras'); const cal = f.querySelector('.dlg-cal');
      const ver = () => {
        const el = f.querySelector('input[name="dlgTras"]:checked'); const tras = el && el.value !== 'no';
        if (caja) caja.classList.toggle('oculto', !tras);
        const kgT = tras ? (leerKg(f.querySelector('.dlg-kg').value) || 0) : 0;
        cal.placeholder = `~${num(Math.max(0, resto - kgT))} según la app`;
      };
      f.querySelectorAll('input[name="dlgTras"]').forEach((i) => { i.onchange = ver; });
      const kgIn = f.querySelector('.dlg-kg'); if (kgIn) kgIn.oninput = ver;
      ver();
    },
    alAceptar: (f) => { const el = f.querySelector('input[name="dlgTras"]:checked');
      return { tras: el ? el.value : 'no', kg: (f.querySelector('.dlg-kg') || {}).value || '', cal: f.querySelector('.dlg-cal').value }; } });
  if (!r.ok) return null;
  // Se revisa antes de tocar nada: si falta un dato, el tambor sigue abierto y se puede volver a intentar
  let destino = null; let kg = 0;
  if (r.valor.tras !== 'no') {
    destino = destinos.find((d) => String(d.id) === r.valor.tras);
    kg = leerKg(r.valor.kg);
    if (!(kg > 0)) throw new Error(`Escribe cuántos kilos echaste al tambor ${nombreTambor(destino)} (ej.: 5), o elige «Todo queda para calentar». El tambor ${nombreTambor(t)} sigue abierto.`);
  }
  let calentar = leerKg(r.valor.cal);
  if (calentar === null) calentar = Math.max(0, Math.round((resto - kg) * 10) / 10);
  if (!(calentar >= 0)) throw new Error(`Escribe los kilos para calentar solo con números (ej.: 8). El tambor ${nombreTambor(t)} sigue abierto.`);
  const res = await rpc('tambor_cerrar', { p_id: t.id, p_kg_calentar: calentar, p_destino: destino ? destino.id : null, p_kg_traspaso: destino ? kg : null });
  avisosDe(res);
  // Sin señal queda en la cola con un número provisorio (negativo): «Deshacer» lo saca de la cola
  return { mezcla: res.mezcla || null, local: res.operacion < 0 ? res.operacion : null, destino, kg, calentar };
}

async function registrarTambores(f, v, tbody) {
  if (!v) throw new Error('Elige la miel');
  const filas = leerFilasTambor(tbody);
  if (!filas.length) throw new Error('Llena al menos una fila: número y kilos.');
  if (filas.length > 60) throw new Error('Máximo 60 tambores de una vez.');
  for (const x of filas) {
    const en = filas.length > 1 ? ` (fila ${x.fila})` : '';
    if (!(x.numero >= 1 && x.numero <= 999)) throw new Error(`Escribe el número del tambor${en}, de 1 a 999.`);
    if (!(x.kg > 0)) throw new Error(`Escribe los kilos del tambor n.º ${x.numero}${en} (solo números, ej.: 287,5).`);
    if (!(x.mes >= 1 && x.mes <= 12)) throw new Error(`Elige el mes de cosecha del tambor n.º ${x.numero}${en}.`);
    if (!(x.anio >= 2000 && x.anio <= 2100)) throw new Error(`Escribe el año de cosecha del tambor n.º ${x.numero}${en} (ej.: 2026).`);
  }
  // Sin repetir números de la misma miel y año de cosecha, ni en la tabla ni con los que ya existen (la base también lo revisa)
  const clave = (x) => `${x.anio}-${x.numero}`;
  const repetidas = filas.filter((x, k) => filas.findIndex((y) => clave(y) === clave(x)) !== k);
  if (repetidas.length) throw new Error(`El n.º ${repetidas.map((x) => x.numero).join(', ')} está dos veces en la tabla (misma cosecha).`);
  const existentes = new Set(tamboresConCola(E.todosTambores || []).filter((t) => t.variedad === v && t.numero).map((t) => `${t.cosecha_anio}-${t.numero}`));
  const choca = filas.filter((x) => existentes.has(clave(x)));
  if (choca.length) throw new Error(`Ya hay ${choca.length === 1 ? 'un tambor' : 'tambores'} de ${VARIEDADES[v]} con el n.º ${choca.map((x) => `${x.numero} (cosecha ${x.anio})`).join(', ')}.`);
  const abrir = filas.length === 1 && f.abrir.checked;
  const otrosAbiertos = abrir ? E.tambores.filter((t) => t.variedad === v) : [];
  // Todos a la vez: una sola espera en vez de una por tambor
  const res = await Promise.allSettled(filas.map((x) => rpc('tambor_alta', { p_variedad: v, p_kg: x.kg, p_identificacion: x.nombre || null, p_abrir: abrir,
    p_numero: x.numero, p_cosecha_mes: x.mes, p_cosecha_anio: x.anio })));
  const ok = res.filter((r) => r.status === 'fulfilled'); const mal = res.map((r, k) => ({ r, x: filas[k] })).filter((o) => o.r.status === 'rejected');
  if (abrir && ok.length) { guardar('tambor_' + v, ok[0].value.tambor.id); await terminarOtrosAbiertos(otrosAbiertos, v, ok[0].value.tambor); }
  pitido(!mal.length);
  if (ok.length) aviso(ok.length > 1 ? `${ok.length} tambores de ${VARIEDADES[v]} registrados, cerrados.`
    : `Tambor ${nombreTambor(ok[0].value.tambor)} de ${VARIEDADES[v]} registrado${abrir ? ' y abierto' : ', cerrado'}.`, 'ok');
  if (mal.length) {
    // Quedan en la tabla solo los que no se pudieron registrar, para corregirlos
    const fallidas = new Set(mal.map((o) => o.x.fila));
    [...tbody.children].forEach((tr, k) => { if (!fallidas.has(k + 1)) tr.remove(); });
    if (ok.length) await pintarTambores();
    throw new Error(`No se ${mal.length === 1 ? 'pudo registrar el n.º' : 'pudieron registrar los n.º'} ${mal.map((o) => o.x.numero).join(', ')}: ${mensaje(mal[0].r.reason)}`);
  }
  return true;
}

async function accionTambor(accion, id, lista) {
  const t = lista.find((x) => x.id === id); if (!t) return;
  const nombre = `${VARIEDADES[t.variedad]} ${nombreTambor(t)}`;
  let texto = 'Listo.'; let deshacer = null; // abrir, marcar como usado y terminar se pueden deshacer al tiro desde el aviso
  const conDeshacer = (fn, txt) => ({ texto: 'Deshacer', fn: () => encolar(async () => { await rpc(fn, { p_id: id }); pitido(true); aviso(txt, 'ok'); await pintarTambores(); }) });
  if (accion === 'abrir') {
    // Primero se abre el nuevo; los otros se marcan como usados solo si eso funcionó
    const otros = lista.filter((x) => x.variedad === t.variedad && x.estado === 'abierto' && x.id !== id);
    await rpc('tambor_abrir', { p_id: id }); guardar('tambor_' + t.variedad, id);
    await terminarOtrosAbiertos(otros, t.variedad, t);
    texto = `Tambor ${nombre} abierto.`; deshacer = conDeshacer('tambor_desabrir', `Apertura deshecha: ${nombre} vuelve a Cerrados.`);
  } else if (accion === 'desabrir') {
    if (!(await confirmar('Vuelve a Cerrados (sin usar), como antes de abrirlo.', { titulo: `¿Deshacer la apertura del tambor ${nombre}?`, aceptar: 'Sí, deshacer' }))) return;
    await rpc('tambor_desabrir', { p_id: id }); texto = `${nombre} volvió a Cerrados.`;
  } else if (accion === 'usado') {
    const destinos = lista.filter((x) => x.variedad === t.variedad && x.estado === 'abierto' && x.id !== id);
    const r = await marcarUsado(t, destinos); if (!r) return;
    texto = `Tambor ${nombre} marcado como usado${r.mezcla ? `; ~${num(r.kg)} kg al tambor ${nombreTambor(r.destino)}` : ''}; ~${num(r.calentar)} kg para calentar.`;
    // Deshacer: primero se reabre (los restos vuelven a este tambor) y después el traspaso (con el tambor abierto ya se puede anular)
    deshacer = { texto: 'Deshacer', fn: () => encolar(async () => {
      const motivo = `Deshecho al momento por ${E.nombre}`;
      if (r.local && Cola.leer().some((x) => x.op === r.local)) await rpc('op_anular', { p_operacion: r.local, p_motivo: motivo }); // aún sin subir: sale de la cola
      else {
        await rpc('tambor_reabrir', { p_id: id });
        // Si se guardó sin señal y ya subió, el número real de la operación es el del traspaso (cuando lo hubo)
        const mezcla = r.mezcla || (r.local && r.destino ? mapaIds()[r.local] : null);
        if (mezcla) await rpc('op_anular', { p_operacion: mezcla, p_motivo: motivo }).catch((e) => { if (e.codigo !== 'YA_ANULADA') throw e; });
      }
      pitido(true); aviso(`${nombre} vuelve a estar abierto.`, 'ok'); await pintarTambores();
    }) };
  } else if (accion === 'terminar') {
    const resto = t.estado === 'abierto' ? Math.max(0, Number(t.kg_restantes)) : 0;
    if (!(await confirmar(`Úsalo cuando ya no vas a sacar nada más de él, ni para miel líquida.${resto ? `\nLos ${num(resto)} kg que le quedan según la app se suman a los restos para calentar de ${VARIEDADES[t.variedad]}.` : ''}`,
      { titulo: `¿Terminar el tambor ${nombre}?`, aceptar: 'Sí, terminar' }))) return;
    await rpc('tambor_terminar', { p_id: id });
    texto = `Tambor ${nombre} terminado.`; if (t.estado === 'abierto') deshacer = conDeshacer('tambor_reabrir', `${nombre} vuelve a estar abierto.`);
  } else if (accion === 'reabrir') {
    if (!(await confirmar(`Vuelve a quedar abierto para envasar.${Number(t.kg_restos) > 0 ? ` Los ${num(t.kg_restos)} kg que pasaron a los restos para calentar vuelven al tambor.` : ''}`, { titulo: `¿Reabrir el tambor ${nombre}?`, aceptar: 'Sí, reabrir' }))) return;
    await rpc('tambor_reabrir', { p_id: id });
  } else if (accion === 'corregir') {
    if (!(await pedirClave(`Corregir el tambor ${nombre}`))) return;
    // La miel solo se cambia si del tambor no ha salido ni entrado miel (SQL 38): si no, lo envasado quedaría con otra miel y otro lote
    const usado = Boolean(t.cerrado_en) || Number(t.kg_envasados) !== 0 || Math.abs(Number(t.kg_mezcla || 0)) > 0.001;
    const r = await dialogo({ titulo: `Corregir tambor ${nombre}`, aceptar: 'Guardar',
      alAbrir: (d) => { // al cambiar la miel, propone el número que sigue en esa miel (al volver a la original, el suyo)
        const sv = d.querySelector('.dlg-var'); const sn = d.querySelector('.dlg-num');
        sv.onchange = () => {
          const anio = parseInt(d.querySelector('.dlg-anio').value, 10) || null;
          sn.value = sv.value === t.variedad ? t.numero || ''
            : Math.max(0, ...lista.filter((x) => x.variedad === sv.value && x.id !== id && Number(x.cosecha_anio) === anio).map((x) => Number(x.numero) || 0)) + 1;
        };
      },
      html: `<label>Miel<select class="dlg-var" ${usado ? 'disabled' : ''}>${Object.entries(VARIEDADES).map(([v, n]) => `<option value="${v}" ${v === t.variedad ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
        <p class="chico">${usado ? 'La miel no se puede cambiar porque de este tambor ya se envasó o se mezcló. Si está mal, primero deshaz eso en el Historial.' : 'Si la cambias, la app propone el número que sigue en esa miel. Revísalo antes de guardar.'}</p>
        <label>Kilos correctos (los que traía al registrarlo)<input class="dlg-kg" type="text" inputmode="decimal" value="${esc(String(t.kg_iniciales).replace('.', ','))}"></label>
        <div class="tres-col"><label>Número<input class="dlg-num" type="number" min="1" max="999" inputmode="numeric" value="${t.numero || ''}"></label>
          <label>Mes de cosecha<select class="dlg-mes"><option value="">—</option>${MESES.map((m, k) => `<option value="${k + 1}" ${Number(t.cosecha_mes) === k + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
          <label>Año de cosecha<input class="dlg-anio" type="number" min="2000" max="2100" inputmode="numeric" value="${t.cosecha_anio || ''}"></label></div>
        <label>Nombre o nota (opcional)<input class="dlg-ident" value="${esc(t.identificacion || '')}"></label>
        <p class="chico">El número y la cosecha forman el lote. Si los cambias, los lotes de lo ya envasado de este tambor cambian también.</p>`,
      alAceptar: (d) => ({ variedad: d.querySelector('.dlg-var').value, kg: d.querySelector('.dlg-kg').value, ident: d.querySelector('.dlg-ident').value.trim(),
        numero: parseInt(d.querySelector('.dlg-num').value, 10) || null, mes: parseInt(d.querySelector('.dlg-mes').value, 10) || null, anio: parseInt(d.querySelector('.dlg-anio').value, 10) || null }) });
    if (!r.ok) return;
    const kgN = Number(String(r.valor.kg).replace(',', '.'));
    if (!(kgN > 0)) throw new Error('Escribe los kilos del tambor (solo números, ej.: 287,5)');
    if (r.valor.numero !== null && !(r.valor.numero >= 1 && r.valor.numero <= 999)) throw new Error('El número del tambor va de 1 a 999.');
    if (r.valor.anio !== null && !(r.valor.anio >= 2000 && r.valor.anio <= 2100)) throw new Error('Escribe el año de cosecha (ej.: 2026).');
    if (kgN < Number(t.kg_envasados) && !(await confirmar(`De este tambor ya se envasaron ${num(t.kg_envasados)} kg, más que ${num(kgN)} kg: quedaría en negativo.`, { titulo: '¿Corregir igual?', aceptar: 'Sí, corregir' }))) return;
    await rpc('tambor_corregir', { p_id: id, p_kg: kgN, p_identificacion: r.valor.ident, p_numero: r.valor.numero, p_cosecha_mes: r.valor.mes, p_cosecha_anio: r.valor.anio,
      ...(r.valor.variedad !== t.variedad ? { p_variedad: r.valor.variedad } : {}) });
    if (r.valor.variedad !== t.variedad) texto = `${nombre} ahora es ${VARIEDADES[r.valor.variedad]} N.º ${r.valor.numero ?? t.numero ?? '?'}.`;
  } else if (accion === 'anular') {
    if (!(await pedirClave(`Anular el tambor ${nombre}`))) return;
    if (!(await confirmar('Úsalo si se registró por error (por ejemplo, dos veces). Deja de contar en la bodega.', { titulo: `¿Anular el tambor ${nombre}?`, aceptar: 'Sí, anular' }))) return;
    await rpc('tambor_anular', { p_id: id, p_motivo: `Anulado por ${E.nombre}` });
  }
  pitido(true); aviso(texto, 'ok', deshacer);
  await pintarTambores(); // ya recarga los tambores
}

// ───────── Historial (con Deshacer) ─────────

// Las acciones seguidas del mismo tipo, persona y pedido van en un solo registro; al tocarlo se ve cada una (y se deshace una por una).
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const ddmm = (d) => d.toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit' });
const hhmm = (iso) => new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
const TIPOS_VERBO = { envasar: 'Envasado', encajar: 'Encajado', desarmar: 'Cajas desarmadas', armar_pack: 'Packs armados', preparar: 'Armado de pedido',
  retiro: 'Retiro', ajuste: 'Conteo o ajuste', anulacion: 'Deshecho', mezcla: 'Mezcla de tambores', restos: 'Restos de tambor', liquida: 'Miel líquida envasada', devolucion: 'Devolución' };
const ORDEN_TIPOS = ['envasar', 'liquida', 'mezcla', 'restos', 'encajar', 'armar_pack', 'desarmar', 'preparar', 'retiro', 'devolucion', 'ajuste'];
const ICONOS = { envasar: '🫙', encajar: '📦', desarmar: '🔓', armar_pack: '🎁', preparar: '🧾', retiro: '🚚', ajuste: '📋', anulacion: '↩️', mezcla: '🔀', restos: '🪣', liquida: '🍯', devolucion: '↪️' };

// El historial abre en el calendario del mes: cada día muestra los kilos envasados y si hubo registros.
// Abajo, los kilos envasados del mes (para las comisiones). Al tocar un día se ve su detalle.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const claveDia = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

PANTALLAS.historial = async () => {
  E.ctx.mes = E.ctx.mes || 0; // 0 = este mes, 1 = el anterior…
  app.innerHTML = guia('historial_v7', [
    '<b>Buscar un lote</b>: escribe el número de la etiqueta y verás cuándo se envasó y a quién se fue.',
    'Toca un día del calendario para ver lo que se hizo.',
    '<b>Deshacer</b> está en el detalle de cada acción.',
  ]) + `<section class="tarjeta buscar-lote"><h3>🔎 Buscar un lote</h3>
      <form id="fLote" class="fila-botones"><input id="qLote" inputmode="numeric" autocomplete="off" placeholder="N.º de lote (ej.: 0152012026)" aria-label="Número de lote">
        <button type="submit">Buscar</button></form><div id="resLote"></div></section>
    <section class="tarjeta calendario">
      <div class="mes-nav"><button type="button" class="sec mini" id="mesAnt" aria-label="Mes anterior">←</button><b id="mesTit"></b>
        <button type="button" class="sec mini" id="mesSig" aria-label="Mes siguiente">→</button></div>
      <div class="cal" id="cal"><p class="nota">Cargando…</p></div>
      <div class="cal-leyenda" id="calLeyenda"></div>
    </section>
    <div id="diaDet"></div>
    <section class="tarjeta" id="resMes"></section>`;
  $('#mesAnt').onclick = () => { E.ctx.mes += 1; E.ctx.diaSel = null; pintarHistorial(); };
  $('#mesSig').onclick = () => { if (E.ctx.mes > 0) { E.ctx.mes -= 1; E.ctx.diaSel = null; pintarHistorial(); } };
  $('#fLote').onsubmit = (ev) => { ev.preventDefault(); encolar(buscarLote); };
  await cargarTambores().catch(() => null); // para nombrar tambores y lotes en el detalle
  await pintarHistorial();
};

// Lote → fecha de envasado, vencimiento, tambor y lo que se envasó ese día. Si no hay uno exacto, muestra los que empiezan igual.
// Tocar la ficha lleva al calendario, a ese día de envasado, con su detalle abierto abajo.
async function buscarLote() {
  const q = String($('#qLote').value || '').replace(/\D/g, ''); const c = $('#resLote');
  if (q.length < 3) { c.innerHTML = '<p class="error">Escribe el número de lote (solo números).</p>'; return; }
  c.innerHTML = '<p class="nota">Buscando…</p>';
  let filas = await consulta(sb.from('v_lotes').select('*').eq('lote', q));
  const exacto = filas.length > 0;
  if (!exacto) filas = await consulta(sb.from('v_lotes').select('*').like('lote', `${q}%`).order('dia', { ascending: false }).limit(10));
  if (!$('#resLote')) return;
  const fechaLarga = (d) => { const x = new Date(String(d).slice(0, 10) + 'T12:00:00'); return `${DIAS[x.getDay()]} ${fechaLote(d)}`; };
  const origen = (l) => (l.tambor_id ? `tambor n.º ${esc(l.numero)} (cosecha ${MESES[l.cosecha_mes - 1]} ${l.cosecha_anio})${l.identificacion ? ` · ${esc(l.identificacion)}` : ''}` : 'lote agregado a mano');
  const ficha = (l) => {
    const info = `<p>${htmlLote(l.lote)} · <b>${VARIEDADES[l.variedad]}</b>, ${origen(l)}</p>
      <p>Envasado el <b>${fechaLarga(l.dia)}</b>${l.dia_n ? ` (día ${l.dia_n} de ese tambor)` : ''} · Vence el ${fechaLote(l.vence)}</p>
      ${(l.detalle || []).length ? `<p class="chico">Ese día se envasó: ${l.detalle.map((d) => `${num(d.unidades)} × ${esc((E.productos.get(d.producto) || {}).nombre || d.producto)}`).join(', ')} (${num(l.kg)} kg)</p>` : ''}
      ${l.nota ? `<p class="chico">📝 ${esc(l.nota)}</p>` : ''}`;
    return `<div class="ficha-lote ${CLASE_VARIEDAD[l.variedad] || ''}">
      ${l.tambor_id ? `<button type="button" class="ficha-ir" data-ir-dia="${esc(String(l.dia).slice(0, 10))}" data-ir-lote="${esc(l.lote)}">${info}<span class="chico ver">📅 Ver ese día en el calendario ›</span></button>` : info}
      <p><button type="button" class="sec mini" data-traz="${l.id}">📍 ¿A quién se fue?</button></p><div class="traz" data-traz-res="${l.id}"></div></div>`;
  };
  c.innerHTML = filas.length ? (exacto ? '' : `<p class="nota">No hay un lote exacto ${esc(q)}. ${filas.length === 1 ? 'Este empieza igual' : 'Estos empiezan igual'}:</p>`) + filas.map(ficha).join('')
    : `<p class="error">No encontré el lote ${esc(q)}.</p><p class="chico">Revisa el número. Los lotes existen desde que el tambor tiene número y cosecha en la app; uno de antes se puede agregar a mano en Configuración.</p>`;
  c.querySelectorAll('[data-traz]').forEach((b) => { b.onclick = () => encolar(() => trazarLote(Number(b.dataset.traz))); });
  c.querySelectorAll('[data-ir-dia]').forEach((b) => { b.onclick = () => encolar(() => irAlEnvasado(b.dataset.irDia, b.dataset.irLote)); });
}
// Salta el calendario al mes y día del envasado y abre el envasado de ese lote
async function irAlEnvasado(dia, lote) {
  const [a, m] = dia.split('-').map(Number); const hoy = new Date();
  E.ctx.mes = Math.max(0, (hoy.getFullYear() - a) * 12 + (hoy.getMonth() + 1 - m));
  E.ctx.diaSel = dia; E.ctx.abrirLote = lote;
  await pintarHistorial();
  if (!(E.ctx.porDia && E.ctx.porDia.has(dia))) aviso('Ese día no tiene registros en el historial.');
}

// ¿A quién se fue? Desde los lotes (03-12-2026) cada frasco y caja lleva su lote, así que es exacto:
// las salidas con fecha y destino, lo armado esperando retiro y lo que queda en la bodega.
const TIPO_SALIDA = { retiro: 'Salió', preparar: 'Armado', encajar: 'Encajado', desarmar: 'Caja desarmada', armar_pack: 'En packs', ajuste: 'Corrección', devolucion: 'Devuelto', anulacion: 'Deshecho' };
async function trazarLote(id) {
  const c = app.querySelector(`[data-traz-res="${id}"]`); if (!c) return;
  c.innerHTML = '<p class="nota">Buscando…</p>';
  const r = await rpc('lote_destinos', { p_lote: id });
  const fechaC = (iso) => new Date(iso).toLocaleDateString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const frascos = (n) => plural(Math.abs(n), 'frasco', 'frascos');
  // Por producto: lo que salió (retiros), lo armado por retirar y lo que queda. Encajar y desarmar no mueven frascos del lote: no se listan.
  const prods = new Map();
  const de = (p, nombre) => { if (!prods.has(p)) prods.set(p, { nombre, salidas: [], otros: [], por: [], stock: null }); return prods.get(p); };
  (r.movimientos || []).forEach((m) => {
    const x = de(m.producto, m.nombre);
    if (m.tipo === 'retiro') x.salidas.push(m);
    else if (!['encajar', 'desarmar', 'preparar'].includes(m.tipo) && m.unidades) x.otros.push(m);
  });
  (r.por_retirar || []).forEach((p) => de(p.producto, p.nombre).por.push(p));
  (r.stock || []).forEach((s) => { de(s.producto, s.nombre).stock = s; });
  if (!prods.size) { c.innerHTML = '<p class="chico">Este lote no tiene movimientos.</p>'; return; }
  c.innerHTML = [...prods.values()].map((x) => `<h4>${esc(x.nombre)}</h4><ul class="traz-lista">
      ${x.salidas.map((s) => `<li><b>Salió</b> ${fechaC(s.fecha)} · ${esc(s.destino || 'sin destino')} · ${frascos(s.unidades)}${s.cajas ? ` (${plural(Math.abs(s.cajas), 'caja', 'cajas')})` : ''}</li>`).join('')}
      ${x.por.map((p) => `<li><b>Armado, por retirar</b> · ${esc(p.destino)} · ${frascos(p.unidades)}</li>`).join('')}
      ${x.otros.map((m) => `<li class="sutil">${TIPO_SALIDA[m.tipo] || m.tipo} ${fechaC(m.fecha)}${m.destino ? ` · ${esc(m.destino)}` : ''} · ${m.unidades > 0 ? '+' : '−'}${frascos(m.unidades)}</li>`).join('')}
      <li><b>En bodega</b>: ${x.stock ? textoStock(E.productos.get(x.stock.producto) || {}, x.stock.sueltas, x.stock.cajas) : 'nada'}</li></ul>`).join('')
    + '<p class="chico sutil">Para un retiro del mercado, avisa a todos los destinos de "Salió" y aparta lo armado y lo que queda en bodega.</p>';
}

// Kilos envasados (nominales) de un conjunto de operaciones: solo envasados que no se deshicieron
const kgEnvasado = (ops) => ops.filter((o) => o.tipo === 'envasar' && !o.anulada)
  .reduce((a, o) => a + o.movs.reduce((b, m) => b - Number(m.d_kg || 0), 0), 0);

// Resumen de movimientos: "Ulmo 300 g: +3 cajas, −36 sueltas · Tambor T-U3: −10,8 kg"
function resumenMovs(movs) {
  const porProd = new Map(); const porTambor = new Map();
  movs.forEach((m) => {
    if (m.producto_id) {
      const a = porProd.get(m.producto_id) || { nombre: m.producto, s: 0, c: 0, prep: 0 };
      a.s += m.d_sueltas; a.c += m.d_cajas; a.prep += m.d_preparado; porProd.set(m.producto_id, a);
    }
    if (m.tambor_id && Number(m.d_kg)) {
      const t = tamborPorId(m.tambor_id); const n = t ? `${VARIEDADES[t.variedad]} ${nombreTambor(t)}` : m.tambor || `N.º ${m.tambor_id}`;
      porTambor.set(n, (porTambor.get(n) || 0) + Number(m.d_kg));
    }
  });
  const sig = (n, uno, varios) => (n ? `${n > 0 ? '+' : '−'}${plural(Math.abs(n), uno, varios)}` : '');
  const partes = [...porProd.entries()].map(([id, a]) => {
    const p = E.productos.get(id) || {}; const [uno, varios] = p.id ? unidadDe(p) : ['unidad', 'unidades'];
    const t = [sig(a.c, 'caja', 'cajas'), sig(a.s, uno, varios), a.prep ? `${a.prep > 0 ? '' : '−'}${plural(Math.abs(a.prep), 'armado', 'armados')}` : ''].filter(Boolean).join(', ');
    return t ? `${a.nombre}: ${t}` : '';
  }).filter(Boolean);
  porTambor.forEach((kg, t) => { if (Math.abs(kg) > 0.0001) partes.push(`Tambor ${t || ''}: ${kg > 0 ? '+' : '−'}${num(Math.abs(kg))} kg`); });
  return partes.join(' · ');
}

async function pintarHistorial() {
  const hoyD = new Date();
  const ini = new Date(hoyD.getFullYear(), hoyD.getMonth() - E.ctx.mes, 1);
  const fin = new Date(ini.getFullYear(), ini.getMonth() + 1, 1);
  $('#mesTit').textContent = `${MESES[ini.getMonth()]} ${ini.getFullYear()}`;
  $('#mesSig').disabled = E.ctx.mes === 0;
  $('#cal').innerHTML = '<p class="nota">Cargando…</p>';
  // Se trae por páginas (el servidor entrega hasta 1000 filas por consulta)
  let filas = [];
  for (let desde = 0; ; desde += 1000) {
    const pag = await consulta(sb.from('v_historial_mov').select('*').gte('fecha', ini.toISOString()).lt('fecha', fin.toISOString())
      .order('fecha', { ascending: false }).order('movimiento').range(desde, desde + 999));
    filas = filas.concat(pag); if (pag.length < 1000) break;
  }
  if (!$('#cal')) return;
  // Operaciones con sus movimientos, de la más nueva a la más antigua; los "deshecho" se ven tachados en su acción original
  const ops = new Map();
  filas.forEach((f) => {
    if (!ops.has(f.operacion)) ops.set(f.operacion, { ...f, movs: [] });
    ops.get(f.operacion).movs.push(f);
  });
  const lista = [...ops.values()].filter((o) => o.tipo !== 'anulacion' || !ops.has(o.anula_a));
  const porDia = new Map();
  lista.forEach((o) => { const k = claveDia(new Date(o.fecha)); if (!porDia.has(k)) porDia.set(k, []); porDia.get(k).push(o); });
  E.ctx.porDia = porDia;
  pintarCalendario(ini, porDia);
  pintarResumenMes(ini, lista);
  if (E.ctx.diaSel && porDia.has(E.ctx.diaSel)) pintarDia(E.ctx.diaSel); else { $('#diaDet').innerHTML = ''; }
}

function pintarCalendario(ini, porDia) {
  const hoyK = claveDia(new Date());
  const desfase = (ini.getDay() + 6) % 7; // lunes primero
  const dias = new Date(ini.getFullYear(), ini.getMonth() + 1, 0).getDate();
  let html = ['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((d) => `<div class="cal-cab">${d}</div>`).join('');
  for (let i = 0; i < desfase; i++) html += '<div class="cal-vacio"></div>';
  for (let d = 1; d <= dias; d++) {
    const k = claveDia(new Date(ini.getFullYear(), ini.getMonth(), d));
    const ops = porDia.get(k) || [];
    // Un circulito por cada tipo de actividad del día (sin contar lo deshecho), en el color de esa actividad
    const tipos = ORDEN_TIPOS.filter((t) => ops.some((o) => o.tipo === t && !o.anulada));
    html += `<button type="button" class="cal-dia ${ops.length ? 'con' : ''} ${k === hoyK ? 'hoy' : ''} ${k === E.ctx.diaSel ? 'sel' : ''}" data-dia="${k}" ${ops.length ? '' : 'disabled'}
      aria-label="${d} de ${MESES[ini.getMonth()]}${tipos.length ? ': ' + tipos.map((t) => TIPOS_VERBO[t]).join(', ') : ''}">
      <span class="n">${d}</span><span class="puntos">${tipos.map((t) => `<i class="pc pc-${t}"></i>`).join('')}</span></button>`;
  }
  // Leyenda solo con las actividades que aparecen en el mes
  const enMes = ORDEN_TIPOS.filter((t) => [...porDia.values()].some((ops) => ops.some((o) => o.tipo === t && !o.anulada)));
  $('#cal').innerHTML = html;
  $('#calLeyenda').innerHTML = enMes.map((t) => `<span><i class="pc pc-${t}"></i>${TIPOS_VERBO[t]}</span>`).join('');
  $('#cal').querySelectorAll('[data-dia]').forEach((b) => {
    b.onclick = () => {
      // Tocar el día abierto lo cierra
      if (E.ctx.diaSel === b.dataset.dia) { E.ctx.diaSel = null; b.classList.remove('sel'); $('#diaDet').innerHTML = ''; return; }
      E.ctx.diaSel = b.dataset.dia;
      $('#cal').querySelectorAll('.cal-dia').forEach((x) => x.classList.toggle('sel', x === b));
      pintarDia(b.dataset.dia);
      $('#diaDet').scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

// Kilos envasados del mes: total, por persona (comisiones), por variedad y por producto
function pintarResumenMes(ini, lista) {
  const env = lista.filter((o) => o.tipo === 'envasar' && !o.anulada);
  const total = kgEnvasado(env);
  const porVariedad = new Map(); const porProducto = new Map();
  env.forEach((o) => o.movs.forEach((m) => {
    const kg = -Number(m.d_kg || 0); const p = E.productos.get(m.producto_id) || {};
    if (p.variedad) porVariedad.set(p.variedad, (porVariedad.get(p.variedad) || 0) + kg);
    const a = porProducto.get(m.producto_id) || { p, u: 0, kg: 0 };
    a.u += m.d_sueltas + m.d_cajas * (p.uds_por_caja || 0); a.kg += kg; porProducto.set(m.producto_id, a);
  }));
  const diasEnv = new Set(env.map((o) => claveDia(new Date(o.fecha)))).size;
  const filas = (mapa, etiqueta) => [...mapa.entries()].sort((a, b) => b[1] - a[1]).map(([k, kg]) => `<tr><td>${etiqueta(k)}</td><td class="num"><b>${num(kg)} kg</b></td></tr>`).join('');
  $('#resMes').innerHTML = total > 0 ? `<p class="kg-linea">🫙 Kilos envasados en ${MESES[ini.getMonth()]}: <b>${num(total)} kg</b> <span class="chico">(${plural(diasEnv, 'día', 'días')} con envasado)</span></p>
    <div class="dos-col detalle-kg">
      <div><h4>Por variedad</h4><table class="tabla compacta">${filas(porVariedad, (v) => `<i class="punto ${CLASE_VARIEDAD[v]}"></i>${VARIEDADES[v]}`)}</table></div>
      <div><h4>Por producto</h4><table class="tabla compacta">${[...porProducto.values()].sort((a, b) => ordenProductos(a.p, b.p))
        .map((a) => `<tr><td>${a.p.variedad ? `<i class="punto ${CLASE_VARIEDAD[a.p.variedad]}"></i>` : ''}${esc(a.p.nombre || '')}</td><td class="num">${plural(a.u, a.p.uds_por_caja ? 'frasco' : 'balde', a.p.uds_por_caja ? 'frascos' : 'baldes')}</td><td class="num">${num(a.kg)} kg</td></tr>`).join('')}</table></div>
    </div>`
    : `<p class="kg-linea">🫙 Kilos envasados en ${MESES[ini.getMonth()]}: <b>0 kg</b></p>`;
}

// Lotes de una acción: los que lleva cada movimiento (desde el 03-12-2026 todo frasco y caja tiene su lote)
const lotesDeOp = (o) => [...new Set(o.movs.map((m) => m.lote).filter(Boolean))];

// Detalle de un día: acciones seguidas del mismo tipo, persona y pedido en un solo registro
function pintarDia(k) {
  const lista = (E.ctx.porDia && E.ctx.porDia.get(k)) || [];
  const grupos = [];
  lista.forEach((o) => {
    const g = grupos[grupos.length - 1];
    if (g && g.tipo === o.tipo && g.usuaria === o.usuaria && g.pedido_id === o.pedido_id) g.ops.push(o);
    else grupos.push({ tipo: o.tipo, usuaria: o.usuaria, pedido_id: o.pedido_id, pedido: o.pedido, ops: [o] });
  });
  E.ctx.grupos = grupos;
  const [a, m, d] = k.split('-').map(Number); const fechaD = new Date(a, m - 1, d);
  const hoy = claveDia(new Date()); const ayer = claveDia(new Date(Date.now() - 864e5));
  const kg = kgEnvasado(lista);
  let html = `<div class="dia-hist">${k === hoy ? 'Hoy' : k === ayer ? 'Ayer' : DIAS[fechaD.getDay()]} ${ddmm(fechaD)}${kg > 0 ? ` <span class="chico">· 🫙 ${num(kg)} kg envasados</span>` : ''}</div>`;
  if (!grupos.length) html += '<p class="nota">Sin registros este día.</p>';
  grupos.forEach((g, i) => {
    const vivas = g.ops.filter((o) => !o.anulada);
    const resumen = resumenMovs(vivas.flatMap((o) => o.movs));
    const horas = g.ops.length > 1 ? `${hhmm(g.ops[g.ops.length - 1].fecha)}–${hhmm(g.ops[0].fecha)}` : hhmm(g.ops[0].fecha);
    const lotes = g.tipo === 'envasar' ? [...new Set(vivas.flatMap(lotesDeOp))] : [];
    html += `<div class="ficha mov t-${g.tipo} ${vivas.length ? '' : 'anulada'}">
      <button type="button" class="cabeza-grupo" data-grupo="${i}" aria-expanded="false">
        <span class="cabeza"><b><span class="icono" aria-hidden="true">${ICONOS[g.tipo] || '•'}</span>${TIPOS_VERBO[g.tipo] || g.tipo}${g.ops.length > 1 ? ` <span class="veces">× ${g.ops.length}</span>` : ''}</b><span class="chico">${horas} · ${esc(quien(g.usuaria))}</span></span>
        ${g.pedido ? `<span class="chico">${esc(g.pedido)}</span>` : ''}
        <span class="resumen">${esc(resumen || (vivas.length ? '' : 'Todo deshecho'))}</span>
        ${lotes.length ? `<span class="chico">${lotes.length === 1 ? 'Lote' : 'Lotes'} ${lotes.map(htmlLote).join(' ')}</span>` : ''}
        <span class="chico ver">Ver detalle ▾</span>
      </button>
      <div class="detalle oculto" id="det${i}"></div></div>`;
  });
  const c = $('#diaDet'); if (!c) return;
  c.innerHTML = `<section class="dia-detalle">${html}</section>`;
  c.querySelectorAll('[data-grupo]').forEach((b) => { b.onclick = () => abrirGrupo(Number(b.dataset.grupo), b); });
  // Venía de buscar un lote: se abre el envasado de ese lote y se baja hasta él
  const lote = E.ctx.abrirLote; E.ctx.abrirLote = null;
  if (lote) {
    const i = grupos.findIndex((g) => g.tipo === 'envasar' && g.ops.some((o) => lotesDeOp(o).includes(lote)));
    const b = i >= 0 ? c.querySelector(`[data-grupo="${i}"]`) : null;
    if (b) { abrirGrupo(i, b); b.closest('.ficha').classList.add('resaltada'); b.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else c.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

function abrirGrupo(i, boton) {
  const g = E.ctx.grupos[i]; const d = $('#det' + i); if (!g || !d) return;
  const abierto = !d.classList.contains('oculto');
  d.classList.toggle('oculto', abierto); boton.setAttribute('aria-expanded', String(!abierto));
  boton.querySelector('.ver').textContent = abierto ? 'Ver detalle ▾' : 'Ocultar detalle ▴';
  if (abierto) return;
  d.innerHTML = g.ops.map((o) => `<div class="op-fila ${o.anulada ? 'anulada' : ''}">
      <span class="chico">${hhmm(o.fecha)}</span><span class="txt">${esc(resumenMovs(o.movs) || TIPOS_VERBO[o.tipo])}${o.nota ? ` <span class="chico">(${esc(o.nota)})</span>` : ''}${!o.anulada && lotesDeOp(o).length ? ` <span class="chico">· ${lotesDeOp(o).length === 1 ? 'lote' : 'lotes'} ${lotesDeOp(o).map(htmlLote).join(' ')}</span>` : ''}</span>
      ${o.anulada ? '<span class="chico">deshecho</span>' : o.tipo !== 'anulacion' ? `<button type="button" class="mini sec" data-anular="${o.operacion}">Deshacer</button>` : ''}</div>`).join('');
  d.querySelectorAll('[data-anular]').forEach((b) => {
    b.onclick = async () => {
      const o = g.ops.find((x) => x.operacion === Number(b.dataset.anular));
      if (!(await confirmar(`${TIPOS_VERBO[o.tipo]} ${hhmm(o.fecha)} · ${resumenMovs(o.movs)}`, { titulo: '¿Deshacer esto?', aceptar: 'Sí, deshacer' }))) return;
      encolar(async () => {
        await rpc('op_anular', { p_operacion: o.operacion, p_motivo: `Deshecho desde el Historial por ${E.nombre}` });
        pitido(true); aviso('Listo, se deshizo.', 'ok');
        await cargarTambores(); await pintarHistorial();
      });
    };
  });
}

// ───────── Conteo de inventario ─────────

PANTALLAS.conteo = async () => {
  app.innerHTML = guia('conteo_v3', [
    'Cuenta lo que hay <b>físicamente</b> en la bodega, incluido lo armado para pedidos, y escríbelo.',
    'Deja en blanco lo que no contaste. Si no hay, escribe <b>0</b>.',
    'Toca <b>Revisar</b> y después guarda: solo corrige la diferencia.',
  ]) + `<section class="tarjeta"><table class="tabla" id="tablaConteo"><tr><td class="nota">Cargando…</td></tr></table>
    <label style="margin-top:12px">Nota<input id="notaConteo"></label></section>
  <div id="cambios"></div>
  <div class="fila-botones"><button type="button" id="btnRevisar">Revisar</button><button type="button" class="oculto" id="btnGuardarConteo">Guardar conteo</button></div>`;
  const [s, ops] = await Promise.all([
    consulta(sb.from('v_stock').select('*').eq('activo', true).order('orden')),
    sb.from('operaciones').select('id', { count: 'exact', head: true }),
  ]);
  const t = $('#tablaConteo'); if (!t) return;
  E.ctx.stock = s;
  $('#notaConteo').value = ops.count !== 0 ? `Conteo ${new Date().toLocaleDateString('es-CL')}` : 'Conteo inicial';
  t.innerHTML = '<tr><th>Producto</th><th class="num">Cajas</th><th class="num">Sueltas / unidades</th></tr>' + s.map((x) => `<tr>
      <td><b>${esc(x.nombre)}</b><br><span class="chico">La app tiene: ${textoStock(x, x.sueltas, x.cajas)}</span></td>
      <td class="num">${x.caja_controlada ? `<input type="number" min="0" inputmode="numeric" data-conteo="${x.id}" data-campo="cajas" placeholder="cajas" aria-label="Cajas de ${esc(x.nombre)}">` : '<span class="chico">—</span>'}</td>
      <td class="num"><input type="number" min="0" inputmode="numeric" data-conteo="${x.id}" data-campo="sueltas" placeholder="${unidadDe(x)[1]}" aria-label="Sueltas de ${esc(x.nombre)}"></td></tr>`).join('');
  t.querySelectorAll('input').forEach((i) => { i.oninput = () => { $('#btnGuardarConteo').classList.add('oculto'); $('#cambios').innerHTML = ''; }; });
  $('#btnRevisar').onclick = revisarConteo;
  $('#btnGuardarConteo').onclick = () => encolar(guardarConteo);
  E.sinGuardar = () => leerConteo().length; E.continuar = 'Seguir contando';
};

// Un campo en blanco = no contado: conserva lo que la app tiene en ese campo
// paraEnviar = true: los campos en blanco van como null y la base los deja como están en ese momento
function leerConteo(paraEnviar = false) {
  const filas = new Map();
  app.querySelectorAll('[data-conteo]').forEach((i) => {
    if (i.value === '') return;
    const x = E.ctx.stock.find((s) => s.id === i.dataset.conteo);
    const f = filas.get(i.dataset.conteo) || (paraEnviar ? { producto: i.dataset.conteo, sueltas: null, cajas: null }
      : { producto: i.dataset.conteo, sueltas: x.sueltas, cajas: x.caja_controlada ? x.cajas : 0 });
    f[i.dataset.campo] = parseInt(i.value, 10) || 0;
    filas.set(i.dataset.conteo, f);
  });
  return [...filas.values()];
}
function revisarConteo() {
  const items = leerConteo(); const c = $('#cambios');
  if (!items.length) { c.innerHTML = '<p class="error">No escribiste ninguna cantidad.</p>'; return; }
  const cambios = items.map((it) => {
    const x = E.ctx.stock.find((s) => s.id === it.producto);
    const dc = x.caja_controlada ? it.cajas - x.cajas : 0; const ds = it.sueltas - x.sueltas;
    if (!dc && !ds) return null;
    const signo = (n, uno, varios) => (n ? `${n > 0 ? '+' : '−'}${plural(Math.abs(n), uno, varios)}` : '');
    const [uno, varios] = unidadDe(x);
    return `<li><b>${esc(x.nombre)}</b>: la app tenía ${textoStock(x, x.sueltas, x.cajas)}, queda en ${textoStock(x, it.sueltas, it.cajas)} (${[signo(dc, 'caja', 'cajas'), signo(ds, uno, varios)].filter(Boolean).join(', ')})</li>`;
  }).filter(Boolean);
  if (!cambios.length) { c.innerHTML = '<p class="cuadra">Todo lo que contaste coincide con la app. No hay nada que corregir.</p>'; $('#btnGuardarConteo').classList.add('oculto'); return; }
  c.innerHTML = `<div class="resumen-cambios"><b>Esto va a cambiar:</b><ul>${cambios.join('')}</ul></div>`;
  $('#btnGuardarConteo').classList.remove('oculto');
}
async function guardarConteo() {
  const items = leerConteo(true); if (!items.length) return;
  if (!(await pedirClave('Guardar el conteo de inventario'))) return;
  const nota = $('#notaConteo').value.trim();
  const r = await rpc('op_conteo', { p_items: items, p_nota: nota });
  pitido(true);
  avisosDe(r);
  aviso(`Conteo guardado: ${plural(r.cambios, 'producto corregido', 'productos corregidos')}.${r.packs_armados ? ` Los ${r.packs_armados} packs nuevos descontaron sus frascos de 300 g.` : ''}`, 'ok', { texto: 'Deshacer', fn: () => encolar(async () => {
    if (!(await confirmar('El stock vuelve a lo que tenía antes.', { titulo: '¿Deshacer el conteo completo?', aceptar: 'Sí, deshacer' }))) return;
    await rpc('op_anular', { p_operacion: r.operacion, p_motivo: `Conteo deshecho al momento por ${E.nombre}` });
    aviso('Conteo deshecho.', 'ok'); if (E.pantalla === 'stock') ir('stock', {}, { historial: false });
  }) });
  ir('stock', {}, { reemplazar: true, forzar: true });
}

// ───────── Registrar código ─────────

PANTALLAS.codigo = ({ codigo }) => {
  app.innerHTML = guia('codigo', [
    'Úsalo cuando la pistola lee una etiqueta que la app no conoce.',
    'Pistolea la etiqueta (o escribe el número), elige el producto y si es de frasco o de caja.',
  ]) + `${htmlPistola('Pistolea la etiqueta nueva')}
  <form id="fCod" class="tarjeta">
    <label>Código<input name="codigo" inputmode="numeric" required value="${esc(codigo || '')}"></label>
    <label>Producto<select name="producto" required><option value="">Elige…</option>
      ${[...E.productos.values()].filter((p) => p.activo).map((p) => `<option value="${p.id}">${esc(p.nombre)}</option>`).join('')}</select></label>
    <fieldset><legend>Es el código de…</legend>
      <label class="radio"><input type="radio" name="tipo" value="unidad" checked> un frasco o cajita (unidad)</label>
      <label class="radio"><input type="radio" name="tipo" value="caja"> una caja (de 12 en 300 y 550 g; de 10 en 500 g y 1 kg)</label>
    </fieldset>
    <button type="submit">Registrar</button>
  </form>`;
  const f = $('#fCod');
  activarPistola(async (cod) => {
    const c = E.codigos.get(cod);
    if (c) throw new Error(`Ese código ya es de ${E.productos.get(c.producto_id).nombre} (${c.tipo})`);
    f.codigo.value = cod; registrar(true, `Código ${cod} leído: elige el producto y aprieta Registrar`);
  });
  f.onsubmit = (ev) => {
    ev.preventDefault();
    encolar(async () => {
      const cod = f.codigo.value.trim();
      if (!/^[0-9]{8,14}$/.test(cod)) throw new Error('El código debe tener entre 8 y 14 números');
      const r = await rpc('registrar_codigo', { p_codigo: cod, p_producto: f.producto.value, p_tipo: f.tipo.value });
      E.codigos.set(r.codigo, { codigo: r.codigo, producto_id: r.producto, tipo: r.tipo });
      aviso(`Código ${r.codigo} registrado como ${E.productos.get(r.producto).nombre} (${r.tipo})`, 'ok'); pitido(true);
      const v = E.volverA; E.volverA = null;
      if (v) ir(v.p, { id: v.id }); else { f.reset(); registrar(true, `Código ${r.codigo} registrado`); }
    });
  };
};

// ───────── Configuración ─────────

function resetAvisos() {
  try { Object.keys(localStorage).filter((k) => k.startsWith('no_mostrar_')).forEach((k) => localStorage.removeItem(k)); } catch { /* sin almacenamiento */ }
  aviso('Listo: los avisos se vuelven a mostrar.', 'ok');
}

// Avisos al celular (notificaciones del navegador, sin instalar nada): llegan cuando un pedido queda armado, listo para retirar.
// Cada celular elige de qué tipos de pedido quiere aviso. Lo manda la función "avisos" de Supabase.
const b64aBytes = (b) => { const s = atob((b + '='.repeat((4 - (b.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(s, (c) => c.charCodeAt(0)); };
const avisosPosibles = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && location.protocol === 'https:';
async function suscripcionActual() { if (!avisosPosibles()) return null; const reg = await navigator.serviceWorker.ready; return reg.pushManager.getSubscription(); }
async function llamarAvisos(body) {
  const { data, error } = await sb.functions.invoke('avisos', { body });
  if (error) throw new Error(`No se pudo conectar con los avisos: ${mensaje(error)}`);
  return data;
}
async function pintarAvisosCel() {
  const c = $('#cfgAvisos'); if (!c) return;
  if (!avisosPosibles()) { c.innerHTML = '<p class="nota">Este navegador no permite avisos. En un celular Android, abre la app en Chrome.</p>'; return; }
  const sub = await suscripcionActual();
  const est = sub ? await rpc('aviso_estado', { p_endpoint: sub.endpoint }).catch(() => null) : null;
  const activo = !!(sub && est);
  const marcados = new Set(activo ? est.destinos : ['mercado_libre', 'berni']);
  if (!$('#cfgAvisos')) return;
  c.innerHTML = `<p class="nota">${activo ? '✅ Este celular recibe un aviso cuando un pedido de estos tipos queda armado, listo para retirar.'
      : 'Para recibir un aviso en este celular cuando un pedido queda armado, listo para retirar. No hay que instalar nada: basta abrir la app en Chrome.'}</p>
    ${Notification.permission === 'denied' ? '<p class="error">Chrome tiene bloqueados los avisos de esta página. Toca el candado (o los tres puntos) junto a la dirección → Permisos → Notificaciones → Permitir, y vuelve aquí.</p>' : ''}
    <div class="opciones-check">${Object.entries(DESTINOS).map(([k, n]) => `<label class="check"><input type="checkbox" data-aviso-dest="${k}" ${marcados.has(k) ? 'checked' : ''}> ${n}</label>`).join('')}</div>
    <div class="fila-botones">${activo ? '<button type="button" id="avGuardar">Guardar tipos</button><button type="button" class="sec" id="avProbar">Mandar aviso de prueba</button><button type="button" class="sec peligro" id="avQuitar">Desactivar en este celular</button>'
      : '<button type="button" id="avActivar">🔔 Activar avisos en este celular</button>'}</div>
    ${activo && est.ultimo_aviso ? `<p class="chico">Último aviso: ${fecha(est.ultimo_aviso)}</p>` : ''}`;
  const destinos = () => [...c.querySelectorAll('[data-aviso-dest]:checked')].map((i) => i.dataset.avisoDest);
  const activar = async () => {
    if (!destinos().length) throw new Error('Marca al menos un tipo de pedido.');
    if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
      throw new Error('Sin permiso no llegan avisos. Cuando Chrome pregunte, toca «Permitir».');
    }
    const reg = await navigator.serviceWorker.ready;
    let s = await reg.pushManager.getSubscription();
    if (!s) { const { publica } = await llamarAvisos({ accion: 'clave' }); s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64aBytes(publica) }); }
    await rpc('aviso_suscribir', { p_sub: s.toJSON(), p_destinos: destinos() });
    return s;
  };
  const b = (id, fn) => { const x = $(id); if (x) x.onclick = () => encolar(fn); };
  b('#avActivar', async () => { const s = await activar(); await llamarAvisos({ accion: 'prueba', endpoint: s.endpoint }).catch(() => null); pitido(true); aviso('Avisos activados. Te mandé uno de prueba.', 'ok'); await pintarAvisosCel(); });
  b('#avGuardar', async () => { await activar(); pitido(true); aviso('Tipos de aviso guardados.', 'ok'); await pintarAvisosCel(); });
  b('#avProbar', async () => { const s = await suscripcionActual(); const r = await llamarAvisos({ accion: 'prueba', endpoint: s.endpoint }); if (!r || !r.ok) throw new Error((r && r.error) || 'No llegó el aviso de prueba.'); aviso('Aviso de prueba enviado: debería llegar en unos segundos.', 'ok'); });
  b('#avQuitar', async () => { const s = await suscripcionActual(); if (s) { await rpc('aviso_quitar', { p_endpoint: s.endpoint }); await s.unsubscribe().catch(() => null); } aviso('Avisos desactivados en este celular.', 'ok'); await pintarAvisosCel(); });
}

// Configuración en secciones plegables (pedido de Berni, 03-12-2026): se abre solo la que se va a usar; la app recuerda cuáles quedaron abiertas
const seccionCfg = (clave, titulo, cuerpo) => `<details class="tarjeta plegable cfg-sec" data-cfg="${clave}" ${leer('cfg_' + clave) === '1' ? 'open' : ''}><summary><h3>${titulo}</h3></summary>${cuerpo}</details>`;
PANTALLAS.config = async () => {
  app.innerHTML = guia('config_v4', [
    'Toca el título de una sección para abrirla.',
    '<b>Avisos en este celular</b>: activa las notificaciones de pedidos.',
    'Para cambiar el nombre de un producto o un tambor, escríbelo y toca <b>Guardar</b> en esa fila.',
    '<b>Lotes</b>: agrega a mano un lote que la app no conoce.',
  ]) + seccionCfg('avisos', '🔔 Avisos en este celular', '<div id="cfgAvisos"><p class="nota">Revisando…</p></div>')
  + seccionCfg('productos', 'Productos', '<div id="cfgProd" class="cfg"></div>')
  + seccionCfg('lotes', 'Lotes', `<p class="nota">Agregar un lote a mano: el número tal como está en la etiqueta, la miel y el día en que se envasó (vence 2 años después).</p>
      <div class="tres-col"><label>Número del lote<input id="lnCod" inputmode="numeric" autocomplete="off" placeholder="Ej.: 0152012026"></label>
        <label>Miel<select id="lnVar"><option value="">Elige…</option>${Object.entries(VARIEDADES).map(([k, n]) => `<option value="${k}">${n}</option>`).join('')}</select></label>
        <label>Fecha de envasado<input id="lnDia" type="date" max="${claveDia(new Date())}"></label></div>
      <label>Nota (opcional)<input id="lnNota" autocomplete="off" placeholder="Ej.: frascos de antes de la app"></label>
      <button type="button" class="sec" id="lnAgregar">+ Agregar lote</button>
      <div id="cfgLotes" class="cfg"><p class="nota">Cargando…</p></div>`)
  + seccionCfg('tambores', 'Tambores', `<p class="nota">${enlazar('Cerrados y abiertos, por año de cosecha. Para corregir los kilos, usa <b>Tambores</b>.')}</p><div id="cfgTamb" class="cfg"><p class="nota">Cargando…</p></div>`)
  + seccionCfg('codigos', 'Códigos de barra', `<p class="nota">Para asignar a un producto una etiqueta que la app no conoce (por ejemplo, una caja nueva o un código impreso para las cajas de 10).</p>
    <button type="button" class="sec" data-ir="codigo">Registrar código</button>`)
  + seccionCfg('avisos_app', 'Avisos de la app', `<p class="nota">Si marcaste "No volver a mostrar" en un aviso (por ejemplo, al encajar) y quieres verlo de nuevo.</p>
    <button type="button" class="sec" id="resetAvisos">Volver a mostrar los avisos</button>`)
  + seccionCfg('clave', '🔒 Clave para corregir', `<p class="nota">Se pide al corregir el stock, guardar un conteo de inventario y corregir o anular un tambor.</p>
    ${E.usuaria === 'contacto@mailemu.cl' ? `<div class="tres-col"><label>Clave actual<input type="password" id="clvActual" autocomplete="off"></label>
      <label>Clave nueva<input type="password" id="clvNueva" autocomplete="off"></label><label>Repite la nueva<input type="password" id="clvRepite" autocomplete="off"></label></div>
      <button type="button" class="sec" id="clvCambiar">Cambiar clave</button>` : '<p class="nota">Solo se cambia desde la cuenta contacto@.</p>'}`);
  app.querySelectorAll('details.cfg-sec').forEach((d) => d.addEventListener('toggle', () => guardar('cfg_' + d.dataset.cfg, d.open ? '1' : '0')));
  $('#resetAvisos').onclick = resetAvisos;
  pintarAvisosCel().catch((e) => { const c = $('#cfgAvisos'); if (c) c.innerHTML = `<p class="nota">${esc(mensaje(e))}</p>`; });
  const bc = $('#clvCambiar');
  if (bc) bc.onclick = () => encolar(async () => {
    const actual = $('#clvActual').value; const nueva = $('#clvNueva').value.trim();
    if (nueva.length < 4) throw new Error('La clave nueva debe tener al menos 4 letras o números.');
    if (nueva !== $('#clvRepite').value.trim()) throw new Error('La clave nueva no coincide con la repetida.');
    await rpc('clave_cambiar', { p_actual: actual, p_nueva: nueva });
    await leerHuellaClave().catch(() => null);
    ['#clvActual', '#clvNueva', '#clvRepite'].forEach((s) => { $(s).value = ''; });
    pitido(true); aviso('Clave cambiada. Desde ahora se pide la nueva.', 'ok');
  });
  $('#cfgProd').innerHTML = [...E.productos.values()].filter((p) => p.activo).map((p) => `<div class="cfg-fila">
      <input value="${esc(p.nombre)}" data-prod="${p.id}" aria-label="Nombre de ${esc(p.nombre)}"><button type="button" class="mini" data-guardar-prod="${p.id}">Guardar</button></div>`).join('');
  $('#cfgProd').querySelectorAll('[data-guardar-prod]').forEach((b) => {
    b.onclick = () => encolar(async () => {
      const id = b.dataset.guardarProd; const nombre = app.querySelector(`[data-prod="${id}"]`).value.trim();
      if (nombre === E.productos.get(id).nombre) { aviso('Ese nombre no cambió.'); return; }
      const r = await rpc('producto_renombrar', { p_id: id, p_nombre: nombre });
      E.productos.get(id).nombre = r.nombre; pitido(true); aviso(`"${r.antes}" ahora se llama "${r.nombre}".`, 'ok');
    });
  });
  $('#lnAgregar').onclick = () => encolar(agregarLoteManual);
  cargarLotes().then(pintarCfgLotes).catch((e) => { const c = $('#cfgLotes'); if (c) c.innerHTML = `<p class="nota">${esc(mensaje(e))}</p>`; });
  const ts = await consulta(sb.from('v_tambores').select('*').in('estado', ['abierto', 'sin_abrir']).order('creado_en', { ascending: false }));
  const c = $('#cfgTamb'); if (!c) return;
  // Por año de cosecha (el más nuevo arriba); los tambores sin año van al final
  const anios = [...new Set(ts.map((t) => t.cosecha_anio || 0))].sort((a, b) => b - a);
  c.innerHTML = ts.length ? anios.map((a) => `<h4 class="cfg-anio">${a ? `Cosecha ${a}` : 'Sin año de cosecha'}</h4>` + ts.filter((t) => (t.cosecha_anio || 0) === a)
    .sort((x, y) => (x.estado === 'abierto' ? 0 : 1) - (y.estado === 'abierto' ? 0 : 1) || String(x.variedad).localeCompare(String(y.variedad)) || (Number(x.numero) || 0) - (Number(y.numero) || 0))
    .map((t) => `<div class="cfg-fila ${CLASE_VARIEDAD[t.variedad]}"><span class="chico">${VARIEDADES[t.variedad]} ${esc(t.numero ? nombreTambor(t) : '(sin número)')} · ${num(t.kg_iniciales)} kg · ${t.estado === 'abierto' ? 'abierto' : 'cerrado'}</span>
      <input value="${esc(t.identificacion || '')}" placeholder="Nombre o nota (opcional)" data-tamb="${t.id}" aria-label="Nombre del tambor ${t.id}"><button type="button" class="mini" data-guardar-tamb="${t.id}">Guardar</button></div>`).join('')).join('')
    : '<p class="nota">No hay tambores abiertos ni cerrados.</p>';
  c.querySelectorAll('[data-guardar-tamb]').forEach((b) => {
    b.onclick = () => encolar(async () => {
      const t = ts.find((x) => x.id === Number(b.dataset.guardarTamb)); const nombre = app.querySelector(`[data-tamb="${t.id}"]`).value.trim();
      if (!nombre) throw new Error('Escribe un nombre para el tambor.');
      if (nombre === (t.identificacion || '')) { aviso('Ese nombre no cambió.'); return; }
      await rpc('tambor_corregir', { p_id: t.id, p_kg: Number(t.kg_iniciales), p_identificacion: nombre });
      t.identificacion = nombre; await cargarTambores(); pitido(true); aviso(`Tambor renombrado: ${nombre}.`, 'ok');
    });
  });
};

// Lotes en Configuración: por año de envasado. Un lote terminado (tuvo movimientos y ya no le queda nada) desaparece de aquí,
// pero se sigue buscando en el Historial. Los lotes a mano se pueden editar, y borrar mientras no tengan movimientos.
const loteTerminado = (l) => l.con_movimientos && Number(l.stock_unidades) === 0;
function pintarCfgLotes() {
  const c = $('#cfgLotes'); if (!c) return;
  const ls = (E.lotes || []).filter((l) => !loteTerminado(l));
  const anios = [...new Set(ls.map((l) => String(l.dia).slice(0, 4)))].sort().reverse();
  const nTerm = (E.lotes || []).length - ls.length;
  c.innerHTML = (ls.length ? anios.map((a) => `<h4 class="cfg-anio">Envasados en ${a}</h4>` + ls.filter((l) => String(l.dia).startsWith(a)).map((l) => `<div class="cfg-fila lote-cfg ${CLASE_VARIEDAD[l.variedad] || ''}">
      <span>${htmlLote(l.lote)} <span class="chico">${VARIEDADES[l.variedad] || ''} · envasado ${fechaLote(l.dia)} · ${l.stock_unidades > 0 ? `quedan ${l.stock_unidades} frascos` : 'sin stock'}${l.manual ? ' · a mano' : ''}${l.nota ? ` · ${esc(l.nota)}` : ''}</span></span>
      ${l.manual ? `<span class="acciones"><button type="button" class="enlace chico" data-editar-lote="${l.id}">Editar</button>${l.con_movimientos ? '' : `<button type="button" class="enlace chico peligro-txt" data-borrar-lote="${l.id}">Borrar</button>`}</span>` : ''}</div>`).join('')).join('')
    : '<p class="nota">No hay lotes con stock.</p>')
    + (nTerm ? `<p class="chico">${enlazar(`Lotes terminados que no se muestran aquí: ${nTerm}. Se siguen buscando en el <b>Historial</b>.`)}</p>` : '');
  c.querySelectorAll('[data-editar-lote]').forEach((b) => { b.onclick = () => encolar(() => editarLoteManual(E.lotes.find((l) => l.id === Number(b.dataset.editarLote)))); });
  c.querySelectorAll('[data-borrar-lote]').forEach((b) => { b.onclick = () => encolar(() => borrarLoteManual(E.lotes.find((l) => l.id === Number(b.dataset.borrarLote)))); });
}
// El primer número del lote dice la miel (0 Ulmo, 1 Bosque Nativo, 2 Quillay): si no coincide, se pregunta antes de guardar
async function revisarDigitoLote(cod, variedad) {
  const d = Object.entries(DIGITO_MIEL).find(([, x]) => x === cod[0]);
  if (!d || d[0] === variedad) return true;
  return confirmar(`El lote ${cod} empieza con ${cod[0]}, que es de ${VARIEDADES[d[0]]}, pero elegiste ${VARIEDADES[variedad]}. ¿Lo guardas igual?`, { titulo: 'Revisa la miel', aceptar: 'Sí, guardar' });
}
async function agregarLoteManual() {
  const cod = $('#lnCod').value.replace(/\D/g, ''); const variedad = $('#lnVar').value; const dia = $('#lnDia').value; const nota = $('#lnNota').value.trim();
  if (cod.length < 4 || cod.length > 16) throw new Error('Escribe el número del lote (solo números, como en la etiqueta).');
  if (!variedad) throw new Error('Elige la miel del lote.');
  if (!dia) throw new Error('Escribe la fecha de envasado.');
  if (!(await revisarDigitoLote(cod, variedad))) return;
  await rpc('lote_crear', { p_codigo: cod, p_variedad: variedad, p_dia: dia, p_nota: nota || null });
  ['#lnCod', '#lnDia', '#lnNota'].forEach((s) => { $(s).value = ''; }); $('#lnVar').value = '';
  pitido(true); aviso(`Lote ${cod} agregado. Para cargarle frascos o cajas, usa Corregir stock en Stock.`, 'ok');
  await cargarLotes(); pintarCfgLotes();
}
async function editarLoteManual(l) {
  if (!l) return;
  const r = await dialogo({ titulo: `Editar lote ${l.lote}`, aceptar: 'Guardar',
    html: `<label>Número del lote<input class="le-cod" inputmode="numeric" autocomplete="off" value="${esc(l.lote)}"></label>
      <label>Fecha de envasado<input class="le-dia" type="date" max="${claveDia(new Date())}" value="${esc(String(l.dia).slice(0, 10))}"></label>
      <label>Nota (opcional)<input class="le-nota" autocomplete="off" value="${esc(l.nota || '')}"></label>
      <p class="chico">La miel no se cambia. Si te equivocaste de miel y el lote no tiene movimientos, bórralo y agrégalo de nuevo.</p>`,
    alAceptar: (d) => ({ cod: d.querySelector('.le-cod').value.replace(/\D/g, ''), dia: d.querySelector('.le-dia').value, nota: d.querySelector('.le-nota').value.trim() }) });
  if (!r.ok) return;
  if (r.valor.cod.length < 4 || r.valor.cod.length > 16) throw new Error('Escribe el número del lote (solo números).');
  if (!r.valor.dia) throw new Error('Escribe la fecha de envasado.');
  if (!(await revisarDigitoLote(r.valor.cod, l.variedad))) return;
  await rpc('lote_editar', { p_id: l.id, p_codigo: r.valor.cod, p_dia: r.valor.dia, p_nota: r.valor.nota || null });
  pitido(true); aviso(`Lote ${r.valor.cod} guardado.`, 'ok');
  await cargarLotes(); pintarCfgLotes();
}
async function borrarLoteManual(l) {
  if (!l) return;
  if (!(await confirmar(`Se borra el lote ${l.lote}. Todavía no tiene movimientos, así que no cambia el stock.`, { titulo: '¿Borrar el lote?', aceptar: 'Sí, borrar' }))) return;
  await rpc('lote_anular', { p_id: l.id });
  pitido(true); aviso(`Lote ${l.lote} borrado.`, 'ok');
  await cargarLotes(); pintarCfgLotes();
}

// ───────── Asistente (Berni, 18-12-2026) ─────────
// La Pipa cuenta lo que pasó; la función «asistente» de Supabase (Gemini gratis, Groq de respaldo) revisa la base,
// pregunta y PROPONE pasos. Aquí se muestran y solo se hacen si ella toca «Sí, hazlo», con las mismas funciones de la app
// (mismas reglas; la clave de correcciones se pide igual). Lo que no resuelve queda en el buzón: la respuesta de Berni
// o Claude aparece en la misma conversación. Todo queda guardado (asistente_mensajes) para revisarlo y mejorar el asistente.
const ASIS_PERMITIDAS = new Set(['op_envasar', 'op_envasar_liquida', 'op_encajar', 'op_desarmar', 'op_armar_pack', 'op_mezcla', 'tambor_abrir',
  'tambor_desabrir', 'tambor_cerrar', 'tambor_reabrir', 'tambor_terminar', 'tambor_alta', 'op_retiro_manual', 'op_devolucion', 'op_anular',
  'tambor_corregir', 'op_restos_corregir']);
const ASIS_CLAVE = new Set(['tambor_corregir', 'op_restos_corregir']);
// Cómo se deshace cada paso (null: se deshace desde Historial o Tambores)
const asisInverso = (f, a, r) => {
  if (f === 'tambor_abrir') return ['tambor_desabrir', { p_id: a.p_id }];
  if (f === 'tambor_cerrar') return ['tambor_reabrir', { p_id: a.p_id }]; // también deshace el traspaso (SQL 33)
  if (f === 'tambor_desabrir') return ['tambor_abrir', { p_id: a.p_id }];
  if (['op_envasar', 'op_envasar_liquida', 'op_encajar', 'op_desarmar', 'op_armar_pack', 'op_mezcla', 'op_retiro_manual', 'op_devolucion', 'op_restos_corregir'].includes(f)
    && r && r.operacion > 0) return ['op_anular', { p_operacion: r.operacion, p_motivo: 'Deshecho desde el asistente' }];
  return null;
};
const asis = () => { if (!E.asis) E.asis = { conv: crypto.randomUUID(), mensajes: [], pensando: false }; return E.asis; };

// Burbuja en la esquina, en todas las pantallas (Berni, 22-12-2026). Vive fuera de #app: la conversación sigue al cambiar de pantalla
const ASIS_CARA = '<svg viewBox="0 0 32 32" aria-hidden="true"><path class="celda" d="M16 3.5 26.8 9.75v12.5L16 28.5 5.2 22.25V9.75z"/><circle cx="12" cy="14.5" r="1.7"/><circle cx="20" cy="14.5" r="1.7"/><path class="boca" d="M11.8 19c1.1 1.5 2.5 2.2 4.2 2.2s3.1-.7 4.2-2.2"/></svg>';
const asisIcono = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" class="trazo"><path d="${d}"/></svg>`;
const asisCelular = () => window.matchMedia('(max-width: 640px)').matches;

function montarAsis() {
  let w = $('#asisW');
  if (!E.usuaria || !E.nombre) { if (w) { w.remove(); E.asis = null; E.asisHist = false; document.body.classList.remove('asis-abierto'); } return; }
  if (!w) {
    w = document.createElement('div'); w.id = 'asisW';
    w.innerHTML = `
      <button type="button" id="asisFab" aria-label="Abrir el asistente" aria-expanded="false" aria-controls="asisPanel">${ASIS_CARA}<span class="asis-punto oculto" id="nAsis"></span></button>
      <section id="asisPanel" class="oculto" role="dialog" aria-label="Asistente de la bodega">
        <header class="asis-cab">
          <span class="asis-cara">${ASIS_CARA}</span>
          <div class="asis-tit"><b>Asistente</b><span id="asisEstado">Listo para ayudarte</span></div>
          <button type="button" class="asis-ico" id="asisNueva" aria-label="Empezar una conversación nueva" title="Empezar de nuevo">${asisIcono('M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5')}</button>
          <button type="button" class="asis-ico" id="asisCerrar" aria-label="Cerrar el asistente" title="Cerrar">${asisIcono('M6 9.5l6 6 6-6')}</button>
        </header>
        <div id="asisChat" class="asis-chat" aria-live="polite"></div>
        <form id="asisForm" class="asis-form">
          <textarea id="asisTxt" rows="1" aria-label="Mensaje para el asistente" placeholder="Escribe o dicta aquí"></textarea>
          <button type="submit" id="asisEnviar" aria-label="Enviar">${asisIcono('M12 19V5.5M6 11l6-6 6 6')}</button>
        </form>
      </section>`;
    document.body.appendChild(w);
    $('#asisFab').onclick = abrirAsis; $('#asisCerrar').onclick = cerrarAsis;
    $('#asisForm').onsubmit = (ev) => { ev.preventDefault(); enviarAsis(); };
    const t = $('#asisTxt');
    t.oninput = () => { altoAsis(); $('#asisEnviar').disabled = asis().pensando || !t.value.trim(); };
    // Con teclado de computador, Enter envía (Shift + Enter baja de línea). En el celular, Enter baja de línea y se envía con el botón
    t.onkeydown = (ev) => {
      if (ev.key !== 'Enter' || ev.shiftKey || ev.isComposing || !window.matchMedia('(pointer: fine)').matches) return;
      ev.preventDefault();
      if (/^\d{8,14}$/.test(t.value.trim())) { t.value = ''; t.oninput(); aviso('Eso fue la pistola: el código no se envió. Cierra el asistente para seguir pistoleando.', 'alerta'); return; }
      enviarAsis();
    };
    $('#asisNueva').onclick = async () => {
      if (asis().pensando) return;
      if (asis().mensajes.some((m) => m.propuesta && (m.estado || 'pendiente') === 'pendiente') && !(await confirmar('Hay una propuesta sin responder. No se registra nada.', { titulo: '¿Empezar de nuevo?', aceptar: 'Empezar de nuevo' }))) return;
      E.asis = null; pintarAsis(); $('#asisTxt').focus();
    };
    w.onkeydown = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); cerrarAsis(); } };
    pintarAsis();
  }
}
function altoAsis() { const t = $('#asisTxt'); if (!t) return; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 132) + 'px'; }
function abrirAsis() {
  $('#asisPanel').classList.remove('oculto'); $('#asisFab').setAttribute('aria-expanded', 'true');
  document.body.classList.add('asis-abierto'); $('#nAsis').classList.add('oculto');
  // En el celular ocupa toda la pantalla: el botón «atrás» lo cierra en vez de cambiar de pantalla
  if (asisCelular() && !E.asisHist) { E.asisHist = true; history.pushState({ ...(history.state || {}), asis: true }, '', location.hash); }
  pintarAsis(); if (!asisCelular()) $('#asisTxt').focus();
  cargarBuzonAsis();
}
function ocultarAsis() {
  const p = $('#asisPanel'); if (!p) return;
  p.classList.add('oculto'); $('#asisFab').setAttribute('aria-expanded', 'false'); document.body.classList.remove('asis-abierto');
  $('#asisFab').focus({ preventScroll: true });
}
function cerrarAsis() { if (E.asisHist) history.back(); else ocultarAsis(); }
const asisAbierto = () => document.body.classList.contains('asis-abierto');

// Los registros traen abreviaturas y el número interno del tambor: aquí se leen como en el resto de la app
const asisLegible = (t) => String(t || '')
  .replace(/\btambor (\d+)\b/g, (x, id) => { const k = tamborPorId(Number(id)); return k ? `tambor ${VARIEDADES[k.variedad]} N.º ${k.numero ?? '?'}` : x; })
  .replace(/([\d.,]+) cj\b/g, (x, n) => `${n} ${n === '1' ? 'caja' : 'cajas'}`).replace(/([\d.,]+) u\b/g, (x, n) => `${n} ${n === '1' ? 'frasco' : 'frascos'}`)
  .replace(/(N\.º \d+) -(?=[\d.,]+ kg)/g, '$1: -').replace(/(\d) (g|kg|cajas?|frascos?)\b/g, '$1\u00a0$2').replace(/N\.º (\d)/g, 'N.º\u00a0$1');

function pintarAsis() {
  const c = $('#asisChat'); if (!c) return;
  const s = asis(); const t = $('#asisTxt');
  const nombre = E.nombre && E.nombre !== 'Contacto' ? `, ${E.nombre}` : '';
  const de = (clase, html, cara = ASIS_CARA) => `<div class="asis-fila"><span class="asis-cara chica">${cara}</span><div class="burbuja ${clase}">${html}</div></div>`;
  c.innerHTML = de('asis', `<span class="asis-txt">Hola${esc(nombre)}. Cuéntame qué pasó en la bodega o qué quieres saber. Yo reviso, te pregunto si falta algo y te muestro cómo quedaría. No registro nada sin tu confirmación.</span>`)
    + s.mensajes.map((m, i) => {
      if (m.rol === 'pipa') return m.oculto ? '' : `<div class="burbuja yo"><span class="asis-txt">${esc(m.texto)}</span></div>`;
      if (m.rol === 'accion') return `<div class="asis-hecho ${m.mal ? 'mal' : ''}"><span class="asis-txt">${esc(asisLegible(m.texto))}</span>${m.deshacer && !m.deshecho ? `<button type="button" class="enlace" data-asis-deshacer="${i}">Deshacer</button>` : ''}</div>`;
      if (m.rol === 'claude') return de('berni', `<b class="quien-asis">Respuesta de Berni</b>${m.resumen ? `<span class="chico">Sobre: ${esc(m.resumen)}</span>` : ''}<span class="asis-txt">${esc(m.texto)}</span>`, '<span class="cara-berni" aria-hidden="true">B</span>');
      const p = m.propuesta; const est = m.estado || 'pendiente';
      if (!p) return de('asis', `<span class="asis-txt">${esc(m.texto)}</span>`);
      return de('asis con-propuesta', `<span class="asis-txt">${esc(m.texto)}</span>
        <div class="propuesta ${est}"><b>${esc(p.resumen || 'Propuesta')}</b>
          <ol>${p.pasos.map((x) => `<li>${esc(asisLegible(x.explicacion))}${x.clave ? ' <span title="Pide la clave de correcciones">🔒</span>' : ''}</li>`).join('')}</ol>
          ${est === 'pendiente' ? `<div class="asis-botones"><button type="button" data-asis-si="${i}">Sí, hazlo</button><button type="button" class="sec" data-asis-no="${i}">No, falta algo</button></div>`
          : `<span class="asis-est">${est === 'hecha' ? 'Registrado' : est === 'ejecutando' ? 'Registrando…' : est === 'fallo' ? 'No se pudo hacer todo' : 'No se registró'}</span>`}</div>`);
    }).join('')
    + (s.pensando ? de('asis asis-puntos', '<i></i><i></i><i></i><span class="solo-lector">Revisando</span>') : '');
  c.querySelectorAll('[data-asis-si]').forEach((b) => { b.onclick = () => ejecutarPropuestaAsis(Number(b.dataset.asisSi)); });
  c.querySelectorAll('[data-asis-no]').forEach((b) => { b.onclick = () => { s.mensajes[Number(b.dataset.asisNo)].estado = 'rechazada'; s.mensajes.push({ rol: 'asistente', texto: 'De acuerdo, no registré nada. ¿Qué cambio?' }); pintarAsis(); t.focus(); }; });
  c.querySelectorAll('[data-asis-deshacer]').forEach((b) => { b.onclick = () => deshacerAsis(Number(b.dataset.asisDeshacer)); });
  $('#asisEnviar').disabled = s.pensando || !t.value.trim();
  $('#asisEstado').textContent = s.pensando ? 'Revisando la bodega…' : 'Listo para ayudarte';
  // Se ve el comienzo de lo último que llegó (una propuesta larga se lee desde arriba); lo demás, al final
  const u = c.lastElementChild; c.scrollTop = u && u.offsetHeight > c.clientHeight ? u.offsetTop - 12 : c.scrollHeight;
}

async function enviarAsis(textoDado) {
  const s = asis(); const t = $('#asisTxt');
  const texto = String(textoDado ?? (t ? t.value : '')).trim();
  if (!texto || s.pensando) return;
  if (!navigator.onLine) { aviso('El asistente necesita internet. Escríbelo cuando tengas señal.', 'error'); return; }
  const historial = s.mensajes.map((m) => ({ rol: m.rol, texto: m.rol === 'asistente' && m.propuesta ? `${m.texto}\n[Propuesta: ${m.propuesta.pasos.map((x) => x.explicacion).join('; ')} · ${m.estado || 'pendiente'}]` : m.texto }));
  s.mensajes.forEach((m) => { if (m.propuesta && (m.estado || 'pendiente') === 'pendiente') m.estado = 'rechazada'; }); // una propuesta nueva reemplaza la anterior
  s.mensajes.push({ rol: 'pipa', texto, oculto: textoDado !== undefined }); s.pensando = true; if (t && textoDado === undefined) { t.value = ''; altoAsis(); }
  pintarAsis();
  const demora = setTimeout(() => { const e = $('#asisEstado'); if (e && s.pensando) e.textContent = 'Está demorando más de lo normal, sigo revisando…'; }, 12000);
  try {
    const { data, error } = await sb.functions.invoke('asistente', { body: { conversacion: s.conv, mensaje: texto, historial } });
    if (error) { let m = error.message; try { const j = await error.context.json(); m = j.error || m; } catch { /* sin detalle */ } throw new Error(m); }
    if (data.error) throw new Error(data.error);
    s.mensajes.push({ rol: 'asistente', texto: data.respuesta, propuesta: data.propuesta, buzon: data.buzon, modelo: data.modelo });
  } catch (e) {
    s.mensajes.push({ rol: 'asistente', texto: `No pude responder: ${mensaje(e)}. Vuelve a intentarlo en un momento.` });
  } finally { clearTimeout(demora); s.pensando = false; pintarAsis(); }
}

async function ejecutarPropuestaAsis(i) {
  const s = asis(); const m = s.mensajes[i]; const p = m && m.propuesta;
  if (!p || (m.estado || 'pendiente') !== 'pendiente' || s.pensando) return;
  // Se vuelve a revisar aquí: solo funciones permitidas
  const malo = p.pasos.find((x) => !ASIS_PERMITIDAS.has(x.funcion));
  if (malo) { aviso(`El asistente propuso algo que no se puede hacer desde aquí (${malo.funcion}).`, 'error'); return; }
  if (!navigator.onLine) { aviso('Sin señal: inténtalo cuando haya internet.', 'error'); return; }
  try { if (p.pasos.some((x) => ASIS_CLAVE.has(x.funcion)) && !(await pedirClave('Esta corrección'))) return; } catch (e) { aviso(mensaje(e), 'error'); return; }
  m.estado = 'ejecutando'; s.pensando = true; pintarAsis();
  const hechos = []; let falla = null;
  for (const x of p.pasos) {
    const args = { ...x.argumentos };
    if (typeof args.p_lineas === 'string') { try { args.p_lineas = JSON.parse(args.p_lineas); } catch { /* la base dirá qué falta */ } }
    try { const r = await rpcRed(x.funcion, args); avisosDe(r); hechos.push({ ...x, argumentos: args, r: { operacion: r && r.operacion } }); }
    catch (e) { falla = { paso: x.explicacion, error: mensaje(e) }; break; }
  }
  m.estado = falla ? 'fallo' : 'hecha';
  const deshacer = hechos.length && hechos.every((h) => asisInverso(h.funcion, h.argumentos, h.r)) ? hechos : null;
  const texto = falla
    ? `${hechos.length ? `Se hizo: ${hechos.map((h) => h.explicacion).join('; ')}. ` : ''}No se pudo: ${falla.paso}. Motivo: ${falla.error}`
    : `Listo: ${hechos.map((h) => h.explicacion).join('; ')}.`;
  s.mensajes.push({ rol: 'accion', texto, deshacer, mal: !!falla });
  s.pensando = false; pintarAsis();
  rpcRed('asistente_registrar', { p_conversacion: s.conv, p_texto: texto, p_datos: { hechos, falla } }).catch(() => null);
  refrescarTrasAsis();
  // Si falló, el asistente lo ve y propone cómo seguir
  if (falla) enviarAsis(`(La app no pudo hacer «${falla.paso}»: ${falla.error}. ¿Cómo seguimos?)`);
}

async function deshacerAsis(i) {
  const s = asis(); const m = s.mensajes[i];
  if (!m || !m.deshacer || m.deshecho || s.pensando) return;
  if (!(await confirmar('Se deshace todo lo que se registró en ese paso.', { titulo: '¿Deshacer?', aceptar: 'Sí, deshacer' }))) return;
  s.pensando = true; pintarAsis(); let error = null;
  for (const h of [...m.deshacer].reverse()) {
    const [f, a] = asisInverso(h.funcion, h.argumentos, h.r);
    try { await rpcRed(f, a); } catch (e) { error = `${h.explicacion}: ${mensaje(e)}`; break; }
  }
  m.deshecho = !error; s.pensando = false;
  const texto = error ? `No se pudo deshacer todo (${error}). Puedes deshacerlo en Historial.` : 'Deshecho: quedó como estaba antes.';
  s.mensajes.push({ rol: 'accion', texto, mal: !!error }); pintarAsis();
  rpcRed('asistente_registrar', { p_conversacion: s.conv, p_texto: texto, p_datos: { deshacer: m.deshacer.map((h) => h.funcion) } }).catch(() => null);
  refrescarTrasAsis();
}
// La pantalla de atrás muestra al tiro lo que registró el asistente (solo las de consulta y sin nada a medio escribir)
function refrescarTrasAsis() {
  if (['inicio', 'stock', 'tambores', 'historial'].includes(E.pantalla) && !(E.sinGuardar && E.sinGuardar())) Promise.resolve(PANTALLAS[E.pantalla](E.ctx)).then(activarGuias).catch(() => null);
  else cargarTambores().catch(() => null);
}

// Respuestas de Berni o Claude a lo que quedó en el buzón: se muestran arriba de la conversación y quedan vistas
async function cargarBuzonAsis() {
  try {
    const { data } = await sb.from('asistente_buzon').select('id,resumen,respuesta,estado').eq('usuaria', E.usuaria).neq('estado', 'pendiente').is('visto_en', null).order('id');
    const s = asis();
    for (const b of data || []) {
      if (!b.respuesta) continue;
      s.mensajes.push({ rol: 'claude', texto: b.respuesta, resumen: b.resumen });
      rpcRed('asistente_buzon_visto', { p_id: b.id }).catch(() => null);
    }
    if ((data || []).length) pintarAsis();
  } catch { /* sin señal: se verán la próxima vez */ }
}

// ───────── Ayuda ─────────

PANTALLAS.ayuda = () => {
  app.innerHTML = enlazar(`<section class="tarjeta"><h3>Cómo funciona</h3>
    <p>Cada cosa que pasa en la bodega se registra pistoleando: envasar, juntar cajas, preparar y retirar pedidos. Con eso la app calcula sola el stock y los kilos de cada tambor. Nada se borra: si alguien se equivoca, se deshace y queda anotado quién y cuándo.</p></section>
  <section class="tarjeta"><h3>Primer día</h3><ol>
    <li>En <b>Tambores</b>, registra cada tambor con su miel, kilos (si está empezado, los kilos que le quedan), número y mes y año de cosecha. Quedan <b>cerrados</b> (disponibles) hasta que abras los que vas a usar.</li>
    <li>En <b>Conteo de inventario</b>, escribe cuántas cajas y frascos sueltos hay de cada producto.</li>
    <li>Desde ahí, cada envasado, caja, pedido y retiro se registra en su pantalla.</li></ol></section>
  <section class="tarjeta"><h3>Conectar la pistola</h3>
    <p>La pistola funciona como un teclado: lee el código, lo "escribe" y aprieta Enter. Por eso sirve con cualquier aparato:</p><ul>
    <li><b>Computador</b>: enchúfala por USB y listo.</li>
    <li><b>Celular o tablet Android</b>: si es inalámbrica, emparéjala en Ajustes → Bluetooth (en modo teclado, "HID"; el manual de la pistola trae el código para activarlo). Si es con cable, necesitas un adaptador USB-C a USB (OTG).</li>
    <li>Para probar, abre <b>Envasar</b>. El recuadro "Esperando la pistola" debe estar marcado; pistolea un frasco y debe aparecer la línea con un pitido.</li></ul>
    <p class="chico">El celular no abre su teclado en ese recuadro, para que no tape la pantalla. Para escribir un código o buscar un producto por nombre (por ejemplo, "balde"), usa "Búsqueda manual": las opciones aparecen mientras escribes. Si no tienes la pistola, todo se puede registrar así.</p></section>
  <section class="tarjeta"><h3>Si me equivoco</h3><ul>
    <li>Justo después: toca <b>Deshacer</b> en la línea.</li>
    <li>Más tarde: entra al <b>Historial</b> y toca <b>Deshacer</b> en ese registro.</li>
    <li>Un pedido mal cargado: ábrelo en <b>Pedidos</b> y toca <b>Editar pedido</b> (o <b>Anular</b>). Una factura con la cadena equivocada: <b>Corregir cadena</b>.</li>
    <li>Un tambor mal anotado: en <b>Tambores</b>, usa <b>Corregir</b> o <b>Anular</b>. Con Corregir también se cambia la miel, si todavía no se ha envasado de él. Si lo abriste por error, <b>Deshacer apertura</b> en su fila; si lo marcaste como usado o terminado, <b>Reabrir</b>.</li>
    <li>Los tambores están <b>cerrados</b> (sin usar, disponibles), <b>abiertos</b> (en uso) o <b>usados</b> (lo que les quedaba pasó a los <b>restos para calentar</b> de su miel, de donde sale la miel líquida). Cuántos cerrados hay de cada miel se ve en Tambores, en Stock y en el menú.</li></ul></section>
  <section class="tarjeta"><h3>Pedidos: cargar, armar y retirar</h3><ol>
    <li><b>Cargar</b>: un pedido de supermercado se carga con <b>Subir factura</b> (lee el XML); los de Mercado Libre, Creado en Chile, Berni o clientes, con <b>Nuevo pedido</b>. Cargar no arma nada: el pedido queda <b>pendiente</b> en <b>Pedidos</b>.</li>
    <li><b>Packs</b>: en Nuevo pedido, la sección <b>Packs</b> recibe los packs tal como se vendieron (por ejemplo, 2 × «1 Ulmo + 1 Bosque Nativo · 1 kg»); la app los suma en frascos junto con lo de <b>Productos</b>. La cajita Sabores de 300 g también está ahí. Al armar, el pedido dice qué packs juntar.</li>
    <li><b>Mercado Libre</b>: en Nuevo pedido, elige Mercado Libre y sube el PDF del envío a Full (el inbound, «instrucciones de preparación»). La app reconoce cada producto y pack, los agrega y anota el número de envío. Lo que no reconozca lo marca en rojo para agregarlo a mano.</li>
    <li><b>Creado en Chile</b>: elige Creado en Chile y sube su Excel. La app suma lo de todas las tiendas y, al armar, muestra cuánto va a cada una, con el recordatorio del palito, los separadores y la etiqueta de Falabella para Portal LD.</li>
    <li><b>Armar pedido</b>: la Pipa lo abre y pistolea cada frasco o caja a medida que lo junta (sin pistola, con Búsqueda manual). Si faltan frascos sueltos, la app avisa y ofrece desarmar una caja; para sacar frascos de una caja cerrada, se toca <b>Desarmar una caja</b> y se pistolean solo los frascos que lleva. Completo, pasa a <b>Por retirar</b>.</li>
    <li><b>Retirado</b>: cuando sale de la bodega (courier, Maida, Berni o el cliente), se toca Retirado y recién ahí se descuenta del stock. Solo se puede con el pedido armado; lo que sale sin pedido va por <b>Retiro manual</b>.</li></ol>
    <p>Si alguien pasa a la sala y se lleva algo sin pedido, usa <b>Retiro manual</b>: pistolea lo que se lleva, escribe quién lo retiró y se rebaja al tiro del stock.</p>
    <p class="chico">En <b>Stock</b> se ve, por producto, cuánto está en pedidos pendientes y cuánto armado por retirar.</p></section>
  <section class="tarjeta"><h3>Varios iguales de una vez</h3>
    <p>En <b>Envasar</b> y al armar un pedido, pistolea el frasco: entra con cantidad 1 y la cambias con − y + (o escribes el número) y tocas <b>Listo</b>. Las cajas se pistolean una por una. En Envasar y Encajar lo pistoleado queda en una lista y se graba al tocar <b>Guardar</b>; si sales sin guardar, la app te avisa. Al armar un pedido, cada frasco se graba al tocar Listo o al pistolear el siguiente.</p>
    <p>En <b>Encajar</b>, con − y + en la lista corriges cuántas cajas van.</p>
    <p class="chico">Los frascos de 500 g y 1 kg tienen código y se pistolean igual que los demás. Sus cajas de 10 casi nunca llevan etiqueta: se registran en <b>Encajar</b>, eligiéndolas en <b>Búsqueda manual ▾</b>.</p></section>
  <section class="tarjeta"><h3>Lotes</h3>
    <p>Cada tambor tiene su <b>número</b> y su <b>mes y año de cosecha</b> (se anotan al registrarlo en <b>Tambores</b>). Con eso la app arma el lote de cada día de envasado: miel (0 Ulmo, 1 Bosque Nativo, 2 Quillay) + número del tambor + día de envasado de ese tambor + mes y año de cosecha. Ejemplo: <b>0152012026</b> = Ulmo, tambor 15, segundo día, cosecha enero 2026.</p>
    <ul><li>En <b>Envasar</b> se ve el <b>lote de hoy</b> de cada tambor en uso: es el de la etiqueta de abajo del frasco. Registra el envasado el mismo día, para que el lote cuadre.</li>
      <li><b>Cada frasco y cada caja tiene su lote</b>: al envasar, el lote se pone solo. Al encajar, eliges el lote de cada caja (una caja, un lote). Al desarmar, armar un pedido o hacer un retiro manual, la app usa el lote más antiguo, porque en la bodega se saca siempre lo de adelante; si a sabiendas sacas de otro lote, toca <b>cambiar</b>. En una devolución eliges el lote de la etiqueta. Los packs, el conteo de inventario y lo automático salen del más antiguo. La miel líquida y el pack no llevan lote.</li>
      <li>En <b>Stock</b>, «Por lote» muestra lo que queda de cada lote. «Sin lote» es lo que había antes de que la app llevara lotes: sale primero.</li>
      <li>Un lote que la app no conoce (por ejemplo, frascos de antes) se agrega en <b>Configuración</b> → Lotes, y después se le cargan sus frascos con <b>Corregir stock</b>.</li>
      <li>Si un cliente pregunta por la fecha de envasado o de vencimiento, búscalo en el <b>Historial</b> con el número de la etiqueta. Vence 2 años después del envasado.</li>
      <li>En el <b>Historial</b>, <b>¿A quién se fue?</b> dice exactamente a qué pedidos y retiros salieron los frascos de un lote, lo armado por retirar y lo que queda en la bodega.</li>
      <li>Si le echas miel de un tambor a otro, toca <b>Eché miel de otro tambor</b> (en Envasar o en Tambores). El lote sigue siendo el del tambor que se está envasando; los kilos son aproximados y la diferencia se ve en lo que el otro tambor deja a los restos para calentar. Si el tambor ya está en Usados, elige <b>De los restos para calentar</b>: los kilos salen de ahí y no se cuentan dos veces.</li>
      <li><b>Miel que nunca estuvo en la app</b> es solo para miel que no se registró en ningún tambor: se suma al tambor que estás envasando sin descontarse de ningún lado.</li></ul></section>
  <section class="tarjeta"><h3>Sacar frascos de una caja armada</h3>
    <p>Para un encargo o un pack regalo con frascos de cajas ya armadas: en <b>Encajar</b>, elige <b>Desarmar caja</b>, pistolea la caja y toca Guardar. Sus frascos pasan a sueltos y después los registras donde vayan (pedido, retiro manual o pack).</p>
    <p>En <b>Retiro manual</b>, si alguien se lleva solo algunos frascos de una caja, pistolea la caja y toca <b>Solo algunos frascos</b> en su línea.</p>
    <p>Al armar un pedido, <b>Desarmar una caja</b> (bajo el recuadro de la pistola) hace lo mismo sin volver al menú; después se pistolean los frascos que lleva el pedido.</p>
    <p>¿Un producto no cuadra con lo que hay? En <b>Stock</b>, toca <b>Corregir</b> en su fila y escribe lo que hay de verdad. Corregir el stock, guardar un conteo y corregir o anular un tambor piden la <b>clave de correcciones</b> (la cambia la cuenta contacto@ en Configuración).</p></section>
  <section class="tarjeta"><h3>Archivos de los envíos a Mercado Libre</h3>
    <p>En los pedidos de Mercado Libre, el inbound y las etiquetas de códigos, de bultos y de frágil se adjuntan al pedido (al cargarlo en <b>Nuevo pedido</b> o después, dentro del pedido). La Pipa los descarga desde el pedido, en <b>Pedidos</b>; los que tienen archivos muestran 📎.</p></section>
  <section class="tarjeta"><h3>Nombres y avisos</h3>
    <p>Para cambiar el nombre de un producto o de un tambor, o volver a mostrar los avisos que marcaste "No volver a mostrar", entra a <b>Configuración</b>.</p></section>
  <section class="tarjeta"><h3>Sin señal</h3>
    <p>La app funciona sin internet en el aparato donde ya se abrió alguna vez con señal. Bajo el título aparece "📴 Sin conexión".</p>
    <ul><li>Sin señal se puede <b>envasar</b>, <b>encajar</b> y desarmar cajas, registrar, abrir, terminar y mezclar <b>tambores</b>, hacer <b>retiros manuales</b>, el <b>conteo de inventario</b> y corregir el stock. Todo queda guardado en el aparato ("X registros por subir") y se sube solo cuando vuelve la señal.</li>
      <li>Necesitan internet: cargar pedidos, subir facturas, armar y retirar pedidos, y el historial.</li>
      <li>El stock que se ve sin señal es el de la última vez que hubo conexión; se pone al día al subir lo pendiente.</li>
      <li>Si algo no se pudo subir (por ejemplo, un tambor que otra persona ya había terminado), aparece un aviso con el detalle.</li></ul></section>`);
};

iniciar();
window.addEventListener('load', () => setTimeout(guardarAppEnAparato, 1500)); // la app queda guardada aunque todavía no se entre
