// ==UserScript==
// @name         Picking asistido Dimerc CCP
// @namespace    dimerc-ccp
// @version      3.13
// @description  Usa la rotacion de la app: abre tu zona primero (PB/FV/F), luego las otras; pone la ubicacion y el producto se escanea a mano
// @match        http://10.10.180.248/*
// @run-at       document-end
// @grant        none
// ==/UserScript==
/* Picking asistido Dimerc CCP — ES5 (Chrome antiguo de la Zebra).
   Se ejecuta DENTRO de la página de preparación. Pone sola la UBICACIÓN del siguiente producto (de arriba hacia abajo,
   solo de la zona elegida: PB / FV / F) y deja el cursor en "Producto" para que solo escanees el producto. */
(function () {
  if (window.__pkAuto) { try { window.__pkAuto.mostrar(); } catch (e) {} return; }
  var K = 'dimerc_pk_cfg';
  function cfgGet() { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch (e) { return {}; } }
  function cfgSet(c) { try { localStorage.setItem(K, JSON.stringify(c)); } catch (e) {} }
  var cfg = cfgGet(); if (!cfg.zona) cfg.zona = '*'; if (!cfg.modo) cfg.modo = 'auto'; if (cfg.auto === undefined) cfg.auto = true; if (!cfg.orden) cfg.orden = 'lista'; if (cfg.voz === undefined) cfg.voz = true; if (cfg.tono === undefined) cfg.tono = true; if (!cfg.calle) cfg.calle = '*'; if (cfg.min === undefined) cfg.min = true; if (!cfg.estr) cfg.estr = { PB: '22-29', FV: '1-8', F: '11-14' };
  var recov = {}, hechos = {}, idx = 0, ultCod = '', ultUb = '', ultFill = 0, vioBulto = false, vioMsg = false, vioErr = false, aviso = '', avisoHasta = 0, items = [], uInp = null, pInp = null;

  function vis(el) { return !!(el && el.offsetWidth && el.offsetHeight); }
  function txt(el) { return (el.textContent || '').replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }
  function buscarInputs() {
    var ins = document.getElementsByTagName('input'), u = null, p = null, i, a, v;
    for (i = 0; i < ins.length; i++) {
      var t = ins[i]; if (t.type === 'hidden' || t.type === 'button' || t.type === 'submit' || t.type === 'checkbox' || t.type === 'radio') continue;
      a = ((t.placeholder || '') + ' ' + (t.id || '') + ' ' + (t.name || '')).toLowerCase();
      if (!u && /ubic/.test(a) && vis(t)) u = t; else if (!p && /prod|sku|cod|barra/.test(a) && !/cant|digit/.test(a) && vis(t)) p = t;
    }
    return { u: u, p: p };
  }
  var RE_UBI = /^[A-Za-z]{1,3}(-[0-9A-Za-z]{1,3}){3,8}$/;
  function nU(x) { return String(x || '').replace(/\s+/g, '').toUpperCase(); }   // ubicación normalizada
  function leerFilas() {
    var rows = document.getElementsByTagName('tr'), out = [], seen = {}, i, j;
    for (i = 0; i < rows.length; i++) {
      var tds = rows[i].children, ub = '', cod = '', des = '', cods = [];
      if (!tds || tds.length < 2 || rows[i].getElementsByTagName('table').length) continue;
      for (j = 0; j < tds.length; j++) {
        var s = txt(tds[j]), sc = s.replace(/\s+/g, ''); if (/^[A-Za-z]?[0-9]{4,14}$/.test(sc)) cods.push(sc);
        if (!ub && RE_UBI.test(sc)) ub = sc; else if (!cod && /^[A-Za-z]?[0-9]{5,8}$/.test(sc)) cod = sc; else if (s.length > 6 && !des) des = s;
      }
      if (ub && cod && !seen[cod + ub]) { seen[cod + ub] = 1; out.push({ cod: cod, ub: ub, des: des, cods: cods }); }
    }
    return out;
  }
  function calleDeUb(ub) { var p = String(ub || '').split('-'); return parseInt(p[1], 10); }
  // Estaciones de una calle (según el patrón del Excel base): PB/FV = bloques de 4 [c1 lado1, c1 lado2 (cajones), c2 lado1, c2 lado2]; F = alterna calle 1 / 2.
  // Orden: primero las de lado 01 (ascendente) y después las de cajones/lado 02 (ascendente).
  function estacionesCalle(z, calle) {
    var spec = cfg.estr[z] || '', nums = [], p = spec.split(','), i, m, a, b, n, per = (z === 'F') ? 2 : 4, l1 = [], l2 = [], k;
    for (i = 0; i < p.length; i++) { m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(p[i]); if (!m) continue; a = parseInt(m[1], 10); b = m[2] ? parseInt(m[2], 10) : a; for (n = a; n <= b; n++) nums.push(n); }
    nums.sort(function (x, y) { return x - y; }); if (!nums.length) return [];
    for (i = 0; i < nums.length; i++) {
      k = (nums[i] - nums[0]) % per;
      if (per === 2) { if (k + 1 === calle) l1.push(nums[i]); }
      else if (Math.floor(k / 2) + 1 === calle) { if (k % 2 === 0) l1.push(nums[i]); else l2.push(nums[i]); }
    }
    var res = l1.concat(l2); if (cfg.dir === 'desc') res.reverse(); return res;
  }
  function filtrar(l) {
    var z = cfg.modo === 'auto' ? '*' : cfg.zona, r = [], i;
    for (i = 0; i < l.length; i++) { if ((z === '*' || l[i].ub.toUpperCase().indexOf(z + '-') === 0) && (cfg.calle === '*' || calleDeUb(l[i].ub) === parseInt(cfg.calle, 10))) r.push(l[i]); }
    if (cfg.orden === 'ubic') r.sort(function (a, b) { return a.ub < b.ub ? -1 : (a.ub > b.ub ? 1 : 0); });
    if (cfg.dir === 'desc') r.reverse();   // sentido: ascendente (por defecto) o descendente
    return r;
  }
  function pendientes() { var f = filtrar(items), r = [], i; for (i = 0; i < f.length; i++) { if (!hechos[f[i].cod + f[i].ub]) r.push(f[i]); } return r; }

  // ---- Voz (speechSynthesis, como el asistente de la app) ----
  var vozOk = false, vozLista = null;
  function elegirVoz() {
    try {
      var vs = window.speechSynthesis.getVoices() || [], pref = ['es-CL', 'es-MX', 'es-US', 'es-419', 'es-ES'], i, j;
      for (j = 0; j < pref.length; j++) { for (i = 0; i < vs.length; i++) { if ((vs[i].lang || '').replace('_', '-').toLowerCase() === pref[j].toLowerCase()) return vs[i]; } }
      for (i = 0; i < vs.length; i++) { if (/^es/i.test(vs[i].lang || '')) return vs[i]; }
    } catch (e) {}
    return null;
  }
  function hablar(t) {
    if (!cfg.voz || !t) return;
    try {
      var ss = window.speechSynthesis; if (!ss || !window.SpeechSynthesisUtterance) return;
      var u = new SpeechSynthesisUtterance(String(t)), v = elegirVoz(); u.lang = v ? v.lang : 'es-CL'; if (v) u.voice = v; u.rate = 1; u.volume = 1;
      try { ss.cancel(); } catch (e) {} ss.speak(u);
    } catch (e) {}
  }
  function activarVoz() { if (vozOk) return; vozOk = true; try { var u = new SpeechSynthesisUtterance(' '); u.volume = 0; window.speechSynthesis.speak(u); } catch (e) {} }
  try { document.addEventListener('click', activarVoz, true); document.addEventListener('touchstart', activarVoz, true); if (window.speechSynthesis) window.speechSynthesis.getVoices(); } catch (e) {}
  // ---- Pitidos (WebAudio, no necesitan motor de voz) ----
  var actx = null;
  function pitar(tipo) {
    if (!cfg.tono) return;
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; if (!actx) actx = new AC(); try { if (actx.resume) actx.resume(); } catch (e) {}
      var sec = tipo === 'cant' ? [[880, 0, 0.18], [1175, 0.22, 0.18], [1568, 0.44, 0.3]] : [[1000, 0, 0.12], [1000, 0.18, 0.12]], t0 = actx.currentTime, i, o, g;
      for (i = 0; i < sec.length; i++) { o = actx.createOscillator(); g = actx.createGain(); o.type = 'square'; o.frequency.value = sec[i][0]; g.gain.value = 0.25; o.connect(g); g.connect(actx.destination); o.start(t0 + sec[i][1]); o.stop(t0 + sec[i][1] + sec[i][2]); }
    } catch (e) {}
  }
  function diagVoz() {
    var t = 'speechSynthesis: ' + (window.speechSynthesis && window.SpeechSynthesisUtterance ? 'SI' : 'NO (este navegador no tiene voz)'), vs = [], i;
    try { vs = window.speechSynthesis.getVoices() || []; } catch (e) {}
    t += '\nVoces: ' + vs.length; var v = elegirVoz(); t += '\nVoz en español: ' + (v ? v.lang + ' ' + (v.name || '') : 'NO');
    t += '\nAudio (pitidos): ' + ((window.AudioContext || window.webkitAudioContext) ? 'SI' : 'NO');
    t += '\n\nSi hay voz en español, sonará "prueba de voz".'; alert(t); pitar('ubi'); hablar('prueba de voz');
  }
  // ---- Catálogo (código interno / de proveedor / barras -> descripción), desde la app ----
  var CAT = null, tIni = new Date().getTime();
  (function () {
    try {
      var x = new XMLHttpRequest(); x.open('GET', 'https://vxniel.github.io/My.logistic.vx/picking/catalogo.json?' + Math.floor(new Date().getTime() / 3600000));
      x.onload = function () { try { if (x.status === 200) CAT = JSON.parse(x.responseText); } catch (e) {} }; x.send();
    } catch (e) {}
  })();
  // Descripción que el ERP muestra en pantalla junto a la ubicación (fila roja / tabla), aunque no sea una <tr> normal
  function domFila(ub) {
    var all = document.getElementsByTagName('*'), bar = document.getElementById('pk-barra'), nu = String(ub).replace(/\s+/g, '').toUpperCase(), i, el, r = null;
    for (i = 0; i < all.length && !r; i++) {
      el = all[i]; if (el.children.length || el.tagName === 'INPUT' || el.tagName === 'SCRIPT' || el.tagName === 'STYLE' || (bar && bar.contains(el))) continue;
      if (String(el.textContent || '').replace(/\s+/g, '').toUpperCase() !== nu) continue;
      var a = el, k, lv, j, t, des = '', cs = [];
      for (k = 0; k < 5 && a.parentElement && !r; k++) {
        a = a.parentElement; if ((a.textContent || '').length > 400) break;
        lv = a.getElementsByTagName('*'); des = ''; cs = [];
        for (j = 0; j < lv.length; j++) {
          if (lv[j].children.length) continue; t = String(lv[j].textContent || '').replace(/\s+/g, ' ').trim();
          if (/^[A-Za-z]?[0-9]{4,14}$/.test(t.replace(/\s/g, ''))) cs.push(t.replace(/\s/g, ''));
          else if (t.length > 6 && /[A-Za-zÁÉÍÓÚÑ]{3,}/.test(t) && t.toUpperCase().replace(/\s/g, '') !== nu && !/^(C[oó]digo|Ubicaci[oó]n|Descripci[oó]n)$/i.test(t) && t.length > des.length) des = t;
        }
        if (des) r = { des: des, cods: cs };
      }
    }
    return r;
  }
  function descDe(it) {
    if (!it) return '';
    var d = String(it.des || '').trim(); if (d && !/^[A-Za-z]?[0-9]{4,14}$/.test(d.replace(/\s+/g, ''))) return d;   // 1) lo que dice la pantalla
    var f = null, l = [it.cod].concat(it.cods || []), i, c, r;
    try { f = domFila(it.ub); } catch (e) {}
    if (f && f.des) return f.des;
    if (f) l = l.concat(f.cods);
    if (CAT) { for (i = 0; i < l.length; i++) { c = String(l[i]); r = CAT.d[c] || (CAT.b[c] && CAT.d[CAT.b[c]]); if (r) return r; } }   // 2) catálogo de la app
    return '';
  }
  function ubVoz(u) { var p = String(u || '').split('-'), i; for (i = 0; i < p.length; i++) { if (/^[A-Za-z]{1,3}$/.test(p[i])) p[i] = p[i].toUpperCase().split('').join(' '); } return p.join(', '); }
  function limpiaDes(d) { return String(d || '').replace(/[_*#\/]+/g, ' ').replace(/(\d),(\d)/g, '$1 coma $2').replace(/\s+/g, ' ').trim(); }
  var enCant = false;
  function pantallaCantidad(body) {
    if (!(/Digitaci[oó]n/i.test(body) && /Cantidad/i.test(body))) return 0;
    var m = body.match(/Cantidad(?!\s*(SKU|Total))\s*:?\s*\n?\s*(\d+(?:[.,]\d+)?)/i);
    if (m) return m[2];
    // Los números están en cajas (inputs): buscar la más cercana a la etiqueta "Cantidad"
    try {
      var all = document.getElementsByTagName('*'), lab = null, c = [], i, el, t, r, bar = document.getElementById('pk-barra');
      for (i = 0; i < all.length; i++) {
        el = all[i]; if (bar && bar.contains(el)) continue;
        if (!lab && el.children.length === 0 && /^\s*Cantidad\s*:?\s*$/i.test(el.textContent || '') && vis(el)) lab = el;
        if (!vis(el)) continue;
        t = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? el.value : (el.children.length === 0 ? el.textContent : '');
        t = String(t || '').replace(/\s+/g, '');
        if (/^\d{1,5}([.,]\d+)?$/.test(t) && parseFloat(t.replace(',', '.')) > 0) c.push({ el: el, v: t });
      }
      if (lab && c.length) {
        var lr = lab.getBoundingClientRect(), best = null, bd = 1e9, d;
        for (i = 0; i < c.length; i++) { r = c[i].el.getBoundingClientRect(); d = Math.abs(r.left + r.width / 2 - (lr.left + lr.width / 2)) + Math.abs(r.top + r.height / 2 - (lr.top + lr.height / 2)); if (d < bd) { bd = d; best = c[i]; } }
        if (best) return best.v;
      }
      var a = document.activeElement; if (a && a.value && /^\d{1,5}([.,]\d+)?$/.test(a.value.trim())) return a.value.trim();
      if (c.length) return c[0].v;
    } catch (e) {}
    return 0;
  }
  // ---- Registro de picks hacia la app de bodega (Firebase REST). Descuenta stock y alimenta los reportes por usuario ----
  var FB = 'https://app-bodega-dimerc-default-rtdb.firebaseio.com/picks/', KQ = 'dimerc_pk_cola', pend = null, vioPik = false, ultReg = 0, ultPk = null, enviando = false;
  function colaGet() { try { return JSON.parse(localStorage.getItem(KQ) || '[]'); } catch (e) { return []; } }
  function colaSet(c) { try { localStorage.setItem(KQ, JSON.stringify(c.slice(-500))); } catch (e) {} }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function leerCant() {   // ubicación y producto que muestra la pantalla de Cantidad / Digitación
    var all = document.getElementsByTagName('*'), ub = '', cod = '', i, el, t, bar = document.getElementById('pk-barra');
    for (i = 0; i < all.length; i++) {
      el = all[i]; if ((bar && bar.contains(el)) || !vis(el)) continue;
      t = (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? el.value : (el.children.length === 0 ? el.textContent : ''); t = String(t || '').replace(/\s+/g, '');
      if (!ub && RE_UBI.test(t)) ub = t; else if (!cod && /^[A-Za-z]?[0-9]{5,8}$/.test(t)) cod = t;
    }
    return { ub: ub, cod: cod };
  }
  function valorDig(cq) {   // lo digitado (editable); si no se encuentra, la cantidad pedida
    var a = document.activeElement, ins = document.getElementsByTagName('input'), i, v, num = /^\d{1,4}([.,]\d+)?$/;
    v = a && a.tagName === 'INPUT' ? String(a.value || '').replace(/\s+/g, '') : ''; if (num.test(v) && parseFloat(v.replace(',', '.')) > 0 && vis(a)) return parseFloat(v.replace(',', '.'));
    for (i = 0; i < ins.length; i++) {
      if (!vis(ins[i]) || ins[i].readOnly || ins[i].disabled || ins[i].type === 'hidden' || ins[i].type === 'button') continue;
      v = String(ins[i].value || '').replace(/\s+/g, ''); if (num.test(v) && parseFloat(v.replace(',', '.')) > 0) return parseFloat(v.replace(',', '.'));
    }
    return parseFloat(String(cq).replace(',', '.')) || 0;
  }
  function registrar(c, ub, cant, bulto) {
    var d = new Date(), dia = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()), hh = p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
    var id = (dia.replace(/-/g, '') + 'T' + hh + '_' + c + '_' + String(ub).replace(/[.#$\[\]\/]/g, '_') + '_' + Math.floor(Math.random() * 900 + 100));
    var r = { id: id, user: cfg.yo || '', cod: c, ub: ub, cant: cant, bulto: bulto ? 1 : 0, ts: d.toISOString(), dia: dia, zona: String(ub).split('-')[0].toUpperCase(), v: 1 };
    var q = colaGet(); q.push(r); colaSet(q); ultReg = d.getTime(); enviarCola();
    aviso = '✓ Pick registrado: ' + c + (cant ? ' · ' + cant + ' un' : ' (sin cantidad)') + (cfg.yo ? '' : ' · ⚠️ elige 👤 quién eres'); avisoHasta = d.getTime() + (cfg.yo ? 3000 : 9000);
  }
  function enviarCola() {
    if (enviando) return; var q = colaGet(); if (!q.length) return; enviando = true;
    var r = q[0], x = new XMLHttpRequest();
    try {
      x.open('PUT', FB + r.id + '.json', true); x.timeout = 10000;
      x.onload = function () { enviando = false; if (x.status >= 200 && x.status < 300) { var c2 = colaGet(), k; for (k = 0; k < c2.length; k++) { if (c2[k].id === r.id) { c2.splice(k, 1); break; } } colaSet(c2); if (c2.length) enviarCola(); } };
      x.onerror = x.ontimeout = function () { enviando = false; };
      x.send(JSON.stringify(r));
    } catch (e) { enviando = false; }
  }
  function seguirPick(body, cq) {
    var now = new Date().getTime(), d, pk = /BULTO\s+PIQUEADO|PIQUEADO\.\./i.test(body);
    if (cq) {   // pantalla Cantidad/Digitación: se recuerda lo que se va a grabar
      d = leerCant(); if (!pend) pend = {}; pend.ub = d.ub || pend.ub || ''; pend.cod = d.cod || pend.cod || ''; pend.cant = valorDig(cq); pend.vis = now; pend.dejo = 0;
    } else if (pend && !pend.dejo) pend.dejo = now;
    if (pk && !vioPik) {
      vioPik = true;
      if (pend && pend.cod && pend.ub && pend.cant && (!pend.dejo || now - pend.dejo < 8000)) { registrar(pend.cod, pend.ub, pend.cant, /BULTO\s+PIQUEADO/i.test(body)); pend = null; }
      else if (ultPk && now - ultReg > 15000) { registrar(ultPk.cod, ultPk.ub, 0, /BULTO\s+PIQUEADO/i.test(body)); }
    }
    if (!pk) vioPik = false;
    if (pend && pend.dejo && now - pend.dejo > 8000) pend = null;
  }
  function evt(el, tipo, kc) {
    var e;
    try {
      if (kc && /^key/.test(tipo) && window.KeyboardEvent) {
        e = new KeyboardEvent(tipo, { bubbles: true, cancelable: true, key: 'Enter', code: 'Enter' });
        try { Object.defineProperty(e, 'keyCode', { get: function () { return kc; } }); Object.defineProperty(e, 'which', { get: function () { return kc; } }); Object.defineProperty(e, 'charCode', { get: function () { return tipo === 'keypress' ? kc : 0; } }); } catch (x) {}
      } else { e = document.createEvent('Event'); e.initEvent(tipo, true, true); if (kc) { e.keyCode = kc; e.which = kc; e.key = 'Enter'; } }
      el.dispatchEvent(e);
    } catch (x) {}
  }
  function enterUbic() {
    if (!uInp) return;
    evt(uInp, 'keydown', 13); evt(uInp, 'keypress', 13); evt(uInp, 'keyup', 13);
    try { var $ = window.jQuery; if ($) { $(uInp).trigger($.Event('keydown', { which: 13, keyCode: 13 })).trigger($.Event('keypress', { which: 13, keyCode: 13 })).trigger($.Event('keyup', { which: 13, keyCode: 13 })); } } catch (x) {}
  }
  function llenar(it) {
    if (!uInp) return; uInp.focus(); uInp.value = it.ub;
    evt(uInp, 'input'); evt(uInp, 'change'); enterUbic();
    ultCod = it.cod + it.ub; ultUb = it.ub; ultFill = new Date().getTime(); ultPk = { cod: it.cod, ub: it.ub };
    hablar(limpiaDes(descDe(it)) || ('producto ' + String(it.cod).replace(/(\d)/g, '$1 ')));   // voz: descripción → (cantidad en su pantalla)
    focoHasta = new Date().getTime() + 6000; var ms = [150, 400, 800, 1400], k;
    for (k = 0; k < ms.length; k++) setTimeout(irAProducto, ms[k]);
  }
  // Deja el cursor en "Producto" (reintenta unos segundos porque la página suele devolver el foco a Ubicación)
  var focoHasta = 0;
  function irAProducto() {
    try {
      var r = buscarInputs(), p = r.p, u = r.u; if (!p || !u) return;
      if (document.activeElement === p) return;
      if (p.value) return;
      p.focus(); try { p.click(); } catch (e) {} try { if (p.setSelectionRange) p.setSelectionRange(0, 0); } catch (e) {}
    } catch (e) {}
  }
  setInterval(function () { if (new Date().getTime() < focoHasta) irAProducto(); }, 300);
  // ---- Rotación mensual (la misma de la app de bodega, en Firebase): cada persona prioriza SU zona ----
  var NOMBRES = ['VICTOR URRA', 'IAN FIERRO', 'APOYO', 'JUAN PABLO'], ORD = ['F', 'FV', 'PB', 'VA'];
  function mesKey() { var d = new Date(), m = d.getMonth() + 1; return d.getFullYear() + '-' + (m < 10 ? '0' + m : m); }
  function sugerida(key) {
    var a = { F: 'VICTOR URRA', FV: 'IAN FIERRO', PB: 'APOYO', VA: 'JUAN PABLO' }, p = key.split('-'), diff = (parseInt(p[0], 10) - 2026) * 12 + (parseInt(p[1], 10) - 9), i, n, k;
    for (k = 0; k < Math.abs(diff); k++) { n = {}; for (i = 0; i < 4; i++) { n[ORD[i]] = a[ORD[(diff > 0 ? i + 1 : i + 3) % 4]]; } a = n; }
    return a;
  }
  function normN(t) { return String(t || '').toUpperCase().replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, ''); }
  function miZona() {
    if (!cfg.yo) return '';
    var asg = (cfg.rot && cfg.rot[mesKey()]) || sugerida(mesKey()), z, yo = normN(cfg.yo);
    for (z in asg) { if (normN(asg[z]) === yo) return z; }
    return '';
  }
  function cargarRot() {
    try { var x = new XMLHttpRequest(); x.open('GET', 'https://app-bodega-dimerc-default-rtdb.firebaseio.com/rotacion.json'); x.timeout = 8000;
      x.onload = function () { try { var j = JSON.parse(x.responseText); if (j && typeof j === 'object') { cfg.rot = j; cfgSet(cfg); } } catch (e) {} };
      x.send(); } catch (e) {}
  }
  function ordenZonas() { var m = miZona(), r = m ? [m] : [], o = ['F', 'FV', 'PB'], i; for (i = 0; i < o.length; i++) { if (o[i] !== m) r.push(o[i]); } return r; }
  var estVisto = false, estZona = '', selPrev = false;
  function enRango(n, spec) {
    var p = String(spec || '').split(','), i, m, a, b; n = parseInt(n, 10);
    for (i = 0; i < p.length; i++) { m = /^\s*(\d+)\s*(?:-\s*(\d+))?\s*$/.exec(p[i]); if (!m) continue; a = parseInt(m[1], 10); b = m[2] ? parseInt(m[2], 10) : a; if (n >= a && n <= b) return true; }
    return false;
  }
  function filaEstacion(spec) {
    var rows = document.getElementsByTagName('tr'), i, c, ult = null;
    for (i = 0; i < rows.length; i++) { c = rows[i].children; if (c && c.length >= 2 && vis(rows[i]) && /^[0-9]{1,3}$/.test(txt(c[0])) && /^[0-9]+$/.test(txt(c[1])) && !rows[i].getElementsByTagName('table').length && enRango(txt(c[0]), spec)) { if (cfg.dir !== 'desc') return rows[i]; ult = rows[i]; } }
    return ult;
  }
  function filaEstacionN(n) { return filaEstacion(String(n)); }
  function enSeleccionEstacion() { var b = document.body.innerText || ''; return /seleccione la estaci/i.test(b); }
  function autoEstacion() {
    if (!enSeleccionEstacion()) { estVisto = false; return ''; }
    var zs, k, z, spec, r, n;
    if (cfg.modo === 'auto') {
      if (!cfg.yo) return 'Toca 👤 para elegir quién eres (y usar tu zona de la rotación)';
      zs = ordenZonas();
    } else { if (cfg.zona === '*') return ''; zs = [cfg.zona]; }
    for (k = 0; k < zs.length; k++) {
      z = zs[k]; spec = cfg.estr[z]; if (!spec) continue;
      if (cfg.calle !== '*') { var le = estacionesCalle(z, parseInt(cfg.calle, 10)), q; r = null; for (q = 0; q < le.length && !r; q++) r = filaEstacionN(le[q]); } else r = filaEstacion(spec);
      if (r) {
        n = txt(r.children[0]);
        if (cfg.auto && !(estVisto && estZona === z)) { estVisto = true; estZona = z; try { r.children[0].click(); } catch (e) {} }
        return 'Abriendo estación ' + n + ' (' + z + (cfg.modo === 'auto' && z === miZona() ? ' · tu zona' : '') + (cfg.calle !== '*' ? ' · calle ' + cfg.calle : '') + ')';
      }
    }
    return 'Sin estaciones de ' + zs.join('/') + ' en la lista';
  }
  var barra, info, panel, msgEst = '';
  function pintar() {
    var pend = pendientes(), tot = filtrar(items).length, sig = pend[0];
    var b = barra.getElementsByTagName('button'), i; for (i = 0; i < b.length; i++) { var z = b[i].getAttribute('data-z'); if (z) { b[i].style.background = (cfg.modo === 'man' && z === cfg.zona) ? '#16a34a' : '#374151'; } }
    barra.querySelector('[data-m]').style.background = cfg.modo === 'auto' ? '#16a34a' : '#374151';
    var am = barra.querySelectorAll('[data-a]'), q; for (q = 0; q < am.length; q++) { am[q].style.background = cfg.auto ? '#16a34a' : '#b91c1c'; am[q].textContent = cfg.auto ? 'AUTO' : 'OFF'; }
    var dd = barra.querySelectorAll('[data-d]'), q2; for (q2 = 0; q2 < dd.length; q2++) { dd[q2].textContent = cfg.dir === 'desc' ? '↓ Desc' : '↑ Asc'; dd[q2].style.background = cfg.dir === 'desc' ? '#b45309' : '#374151'; }
    info.style.whiteSpace = cfg.min ? 'nowrap' : 'normal'; info.style.lineHeight = cfg.min ? '28px' : '1.2';
    if (aviso && new Date().getTime() < avisoHasta) { info.innerHTML = '<b style="color:#fbbf24">' + aviso + '</b>'; return; }
    var bloq = pInp && uInp && uInp.value && (pInp.disabled || pInp.readOnly) && ultFill && (new Date().getTime() - ultFill > 1500);
    if (bloq) { info.innerHTML = '<b style="color:#fbbf24">⚠️ Producto bloqueado: el ERP no validó la ubicación. Toca ↵ para reenviar Enter.</b>'; return; }
    if (msgEst) { info.innerHTML = '<b>' + msgEst + '</b>'; return; }
    info.innerHTML = sig ? ('<b>' + (tot - pend.length + 1) + '/' + tot + '</b> ' + sig.ub + ' · ' + sig.cod + (cfg.min ? ' · ' : '<br>') + '<span style="opacity:.75">' + (descDe(sig) || '').substr(0, cfg.min ? 60 : 38) + '</span>') : (tot ? '✔ Zona ' + cfg.zona + ' lista (' + tot + ')' : 'Sin filas para ' + cfg.zona + ' (' + items.length + ' en pantalla)');
  }
  // ---- Pantalla completa (oculta la barra de URL). El navegador la exige con un toque: si estaba activada, se reactiva al primer toque tras recargar ----
  var avisoFs = 0;
  function fsEl() { return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || null; }
  function fsOn() { var d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen || d.webkitRequestFullScreen || d.mozRequestFullScreen || d.msRequestFullscreen; if (f) { try { f.call(d); } catch (e) {} } }
  function fsOff() { var f = document.exitFullscreen || document.webkitExitFullscreen || document.webkitCancelFullScreen || document.mozCancelFullScreen; if (f) { try { f.call(document); } catch (e) {} } }
  function fsPintar() { var q = document.querySelectorAll('[data-f]'), i; for (i = 0; i < q.length; i++) { q[i].style.background = cfg.fs ? (fsEl() ? '#16a34a' : '#b45309') : '#374151'; } }
  try {
    document.addEventListener('touchend', function () { if (cfg.fs && !fsEl()) fsOn(); }, true);
    document.addEventListener('click', function () { if (cfg.fs && !fsEl()) fsOn(); }, true);
    var fch = function () { fsPintar(); if (cfg.fs && !fsEl()) { avisoFs = new Date().getTime(); } };   // si el navegador la sale sola (deslizar), se reactiva con el siguiente toque
    document.addEventListener('fullscreenchange', fch); document.addEventListener('webkitfullscreenchange', fch);
  } catch (e) {}
  function bt(t, a, z) { var b = document.createElement('button'); b.type = 'button'; b.textContent = t; if (z) b.setAttribute('data-z', z); if (a === 'auto') b.setAttribute('data-a', '1'); b.style.cssText = 'margin:0 2px;padding:6px 8px;border:0;border-radius:6px;color:#fff;font:bold 13px Arial;background:#374151'; return b; }
  function montar() {
    barra = document.createElement('div'); barra.id = 'pk-barra';
    barra.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;background:#111827;color:#fff;font:12px Arial;padding:0;border-top:2px solid #16a34a';
    var zs = [['PB', 'PB'], ['FV', 'FV'], ['F', 'F'], ['Todas', '*']], i, b;
    for (i = 0; i < zs.length; i++) { b = bt(zs[i][0], null, zs[i][1]); (function (z) { b.onclick = function () { cfg.zona = z; cfg.modo = 'man'; cfgSet(cfg); idx = 0; ultCod = ''; pintar(); }; })(zs[i][1]); barra.appendChild(b); }
    b = bt('AUTO', 'auto'); b.onclick = function () { cfg.auto = !cfg.auto; cfgSet(cfg); ultCod = ''; pintar(); }; barra.appendChild(b);
    b = bt(cfg.calle === '*' ? 'C·' : 'C' + cfg.calle); b.title = 'Calle: todas / 1 / 2'; b.onclick = function () { cfg.calle = cfg.calle === '*' ? '1' : (cfg.calle === '1' ? '2' : '*'); cfgSet(cfg); this.textContent = cfg.calle === '*' ? 'C·' : 'C' + cfg.calle; estVisto = false; ultCod = ''; pintar(); }; barra.appendChild(b);
    b = bt('⏭'); b.title = 'Saltar este producto'; b.onclick = function () { var p = pendientes()[0]; if (p) { hechos[p.cod + p.ub] = 1; ultCod = ''; var s = pendientes()[0]; if (s && cfg.auto) llenar(s); pintar(); } }; barra.appendChild(b);
    b = bt('↺'); b.title = 'Reiniciar lista'; b.onclick = function () { hechos = {}; ultCod = ''; pintar(); }; barra.appendChild(b);
    b = bt('↕'); b.title = 'Orden: lista / ubicación'; b.onclick = function () { cfg.orden = cfg.orden === 'lista' ? 'ubic' : 'lista'; cfgSet(cfg); ultCod = ''; alert('Orden: ' + (cfg.orden === 'lista' ? 'como sale en la lista (arriba→abajo)' : 'por ubicación (A→Z)')); pintar(); }; barra.appendChild(b);
    b = bt('↑ Asc'); b.setAttribute('data-d', '1'); b.title = 'Sentido del picking: ascendente / descendente'; b.onclick = function () { cfg.dir = cfg.dir === 'desc' ? 'asc' : 'desc'; cfgSet(cfg); ultCod = ''; estVisto = false; pintar(); }; barra.appendChild(b);
    b = bt('⛶'); b.setAttribute('data-f', '1'); b.title = 'Pantalla completa (oculta la URL)'; b.onclick = function () { if (cfg.fs) { cfg.fs = false; cfgSet(cfg); fsOff(); } else { cfg.fs = true; cfgSet(cfg); fsOn(); } setTimeout(fsPintar, 400); }; barra.appendChild(b);
    b = bt('🎯'); b.title = 'Mi zona de la rotación primero'; b.setAttribute('data-m', '1'); b.onclick = function () { cfg.modo = 'auto'; cfgSet(cfg); estVisto = false; ultCod = ''; pintar(); }; barra.appendChild(b);
    b = bt('👤'); b.title = '¿Quién eres?'; b.onclick = function () { var t = 'Elige quién eres (número):\n', i, v; for (i = 0; i < NOMBRES.length; i++) { t += (i + 1) + ') ' + NOMBRES[i] + '\n'; } t += 'Actual: ' + (cfg.yo || '—') + (miZona() ? ' → zona ' + miZona() : ''); v = prompt(t, ''); if (v === null || v === '') return; i = parseInt(v, 10); if (i >= 1 && i <= NOMBRES.length) { cfg.yo = NOMBRES[i - 1]; cfgSet(cfg); estVisto = false; pintar(); alert('Listo: ' + cfg.yo + (miZona() ? ' · zona ' + miZona() : ' · sin zona este mes')); } }; barra.appendChild(b);
    b = bt('🏭'); b.title = 'Estación de esta zona'; b.onclick = function () { if (cfg.zona === '*') { alert('Elige PB, FV o F primero.'); return; } var v = prompt('Estaciones de ' + cfg.zona + ' (ej: 22-29 o 7,11):', cfg.estr[cfg.zona] || ''); if (v !== null) { cfg.estr[cfg.zona] = String(v).replace(/\s+/g, ''); cfgSet(cfg); estVisto = false; pintar(); } }; barra.appendChild(b);
    b = bt(cfg.voz ? '🔊' : '🔇'); b.title = 'Voz'; b.onclick = function () { cfg.voz = !cfg.voz; cfgSet(cfg); this.textContent = cfg.voz ? '🔊' : '🔇'; activarVoz(); if (cfg.voz) hablar('Voz activada'); }; barra.appendChild(b);
    b = bt(cfg.tono ? '🔔' : '🔕'); b.title = 'Pitidos'; b.onclick = function () { cfg.tono = !cfg.tono; cfgSet(cfg); this.textContent = cfg.tono ? '🔔' : '🔕'; activarVoz(); pitar('ubi'); }; barra.appendChild(b);
    b = bt('🗣'); b.title = 'Diagnóstico de voz'; b.onclick = diagVoz; barra.appendChild(b);
    b = bt('↵'); b.title = 'Reenviar Enter en Ubicación'; b.onclick = function () { var r = buscarInputs(); uInp = r.u; if (uInp) { try { uInp.focus(); } catch (e) {} evt(uInp, 'change'); enterUbic(); focoHasta = new Date().getTime() + 6000; } }; barra.appendChild(b);
    b = bt('?'); b.title = 'Diagnóstico'; b.onclick = function () { var r = buscarInputs(); var ae = document.activeElement; alert('Campo ubicación: ' + (r.u ? 'OK' : 'NO') + '\nCampo producto: ' + (r.p ? 'OK' : 'NO') + (r.p ? (' (bloqueado: ' + (r.p.disabled || r.p.readOnly ? 'SI' : 'no') + ')') : '') + '\nCursor en: ' + (ae ? ((ae.placeholder || ae.id || ae.name || ae.tagName)) : '-') + '\njQuery: ' + (window.jQuery ? 'SI' : 'no') + '\nFilas leídas: ' + items.length + '\nZona: ' + cfg.zona + ' (' + filtrar(items).length + ')\nPendientes: ' + pendientes().length + (items[0] ? '\nEj.: ' + items[0].cod + ' ' + items[0].ub : '')); }; barra.appendChild(b);
    b = bt('✕'); b.onclick = function () { barra.style.display = 'none'; }; barra.appendChild(b);
    // Los botones pasan a un panel plegable; la barra queda como UNA línea (info + AUTO + saltar + ▲/▼)
    panel = document.createElement('div'); panel.style.cssText = 'display:' + (cfg.min ? 'none' : 'flex') + ';flex-wrap:wrap;align-items:center;padding:3px 3px 0';
    while (barra.firstChild) panel.appendChild(barra.firstChild);
    var bs = panel.getElementsByTagName('button'), q; for (q = 0; q < bs.length; q++) { bs[q].style.padding = '5px 6px'; bs[q].style.margin = '1px'; }
    var linea = document.createElement('div'); linea.style.cssText = 'display:flex;align-items:center;height:28px;padding:0 3px;overflow:hidden';
    var tg = bt(cfg.min ? '▲' : '▼'); tg.title = 'Mostrar / ocultar botones'; tg.style.padding = '3px 8px'; tg.onclick = function () { cfg.min = !cfg.min; cfgSet(cfg); panel.style.display = cfg.min ? 'none' : 'flex'; this.textContent = cfg.min ? '▲' : '▼'; pintar(); };
    info = document.createElement('div'); info.style.cssText = 'flex:1 1 auto;min-width:0;margin:0 5px;line-height:28px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    var ma = bt('AUTO', 'auto'); ma.style.padding = '3px 7px'; ma.onclick = function () { cfg.auto = !cfg.auto; cfgSet(cfg); ultCod = ''; pintar(); };
    var ms = bt('⏭'); ms.title = 'Saltar este producto'; ms.style.padding = '3px 7px'; ms.onclick = function () { var p = pendientes()[0]; if (p) { hechos[p.cod + p.ub] = 1; ultCod = ''; var s2 = pendientes()[0]; if (s2 && cfg.auto) llenar(s2); pintar(); } };
    linea.appendChild(tg); linea.appendChild(info); linea.appendChild(ma); linea.appendChild(ms);
    barra.appendChild(panel); barra.appendChild(linea);
    document.body.appendChild(barra);
  }
  function sinMemoria() {
    var ins = document.getElementsByTagName('input'), i, f = document.getElementsByTagName('form');
    for (i = 0; i < f.length; i++) { if (f[i].getAttribute('autocomplete') !== 'off') f[i].setAttribute('autocomplete', 'off'); }
    var dl = document.getElementsByTagName('datalist'); for (i = 0; i < dl.length; i++) { if (dl[i].children.length) dl[i].innerHTML = ''; }
    for (i = 0; i < ins.length; i++) { if (ins[i].getAttribute('list')) ins[i].removeAttribute('list'); }
    for (i = 0; i < ins.length; i++) { if (ins[i].type !== 'password' && ins[i].getAttribute('autocomplete') !== 'off') { ins[i].setAttribute('autocomplete', 'off'); ins[i].setAttribute('autocorrect', 'off'); ins[i].setAttribute('autocapitalize', 'off'); ins[i].setAttribute('spellcheck', 'false'); } }
  }
  function tick() { try { tick0(); } catch (e) { aviso = '⚠️ error: ' + (e && e.message ? e.message : e); avisoHasta = new Date().getTime() + 15000; try { pintar(); } catch (x) {} } }
  function tick0() {
    sinMemoria();
    var sel = enSeleccionEstacion(); if (sel && !selPrev) { items = []; hechos = {}; ultCod = ''; } selPrev = sel;
    msgEst = autoEstacion();
    var r = buscarInputs(); uInp = r.u; pInp = r.p; var f = sel ? [] : leerFilas(); if (f.length) items = f;
    var body = (document.body.innerText || ''), msg = /PIQUEADO\.\./i.test(body) && !/BULTO PIQUEADO/i.test(body);
    if (msg && !vioMsg) {
      vioMsg = true; var p0 = pendientes()[0], pm = null, LP = pendientes(), qq;
      if (p0 && ultCod === p0.cod + p0.ub) pm = p0;
      else if (ultUb) { for (qq = 0; qq < LP.length; qq++) { if (LP[qq].ub.toUpperCase() === ultUb.toUpperCase()) { pm = LP[qq]; break; } } }   // misma ubicación, otro producto
      if (pm) { hechos[pm.cod + pm.ub] = 1; ultCod = ''; }
    }
    if (!msg) vioMsg = false;
    // El ERP indica "BULTO PIQUEADO" cuando el bulto quedó terminado: se dice en voz alta una sola vez
    var bp = /BULTO\s+PIQUEADO/i.test(body); if (bp && !vioBulto) { vioBulto = true; hablar('Bulto piqueado'); } if (!bp) vioBulto = false;
    // Error del ERP "Ubicación no corresponde al bulto": si aparece justo después de que el script escribió la ubicación (<2 s), la rechazó el ERP -> se salta para no repetirla en bucle.
    // Si aparece después (se escaneó un código equivocado) NO se salta: se avisa por voz y se puede volver a escanear el mismo producto.
    var err = /no\s+corresponde|Oops/i.test(body);
    if (err && !vioErr) {
      vioErr = true; var pe = pendientes()[0], ahoraE = new Date().getTime();
      if (pe && ultCod === pe.cod + pe.ub && ahoraE - ultFill < 2000) { hechos[pe.cod + pe.ub] = 1; ultCod = ''; aviso = '⚠️ ' + pe.ub + ' rechazada por el ERP: saltada'; avisoHasta = ahoraE + 12000; }
      else { ultCod = ''; hablar('No es el código correcto'); aviso = '⚠️ Código incorrecto: vuelve a escanear (⏭ para saltar)'; avisoHasta = ahoraE + 8000; }
    }
    if (!err) vioErr = false;
    var dlg = (/OK!|PIQUEADO|swal2?-/i.test(body) && (document.querySelector('.swal2-container,.sweet-alert,.swal-overlay,.modal.in,.modal.show') !== null)) || err;
    var cq = pantallaCantidad(body); seguirPick(body, cq); if (cq && !enCant) { enCant = true; hablar('Cantidad ' + String(cq).replace(',', ' coma ')); } if (!cq) enCant = false;
    // Recuperación: si el script dio todo por hecho pero el ERP aún muestra filas con la ubicación vacía, reintentar (1 vez por fila)
    if (cfg.auto && !sel && !pendientes().length && f.length && uInp && !uInp.value && !dlg && !msg && !err && new Date().getTime() - ultFill > 5000) {
      var rk, rc = 0; for (rk = 0; rk < f.length; rk++) { var kk = f[rk].cod + f[rk].ub; if (hechos[kk] && !recov[kk]) { recov[kk] = 1; delete hechos[kk]; rc++; } }
      if (rc) ultCod = '';
    }
    var sig = pendientes()[0];
    // Mismo lugar, otro producto: si el ERP dejó la ubicación escrita, no se reescribe; solo se deja el cursor en Producto y se registra el producto actual
    if (cfg.auto && !sel && uInp && pInp && sig && !dlg && uInp.value && uInp.value.replace(/\s+/g, '').toUpperCase() === sig.ub.toUpperCase() && ultCod !== sig.cod + sig.ub) { ultCod = sig.cod + sig.ub; ultUb = sig.ub; if (!pInp.value) focoHasta = new Date().getTime() + 4000; }
    if (cfg.auto && !sel && uInp && sig && !dlg && (!uInp.value || (ultUb && nU(uInp.value) === nU(ultUb) && nU(ultUb) !== nU(sig.ub))) && (ultCod !== sig.cod + sig.ub || new Date().getTime() - ultFill > 6000)) llenar(sig);
    pintar();
  }
  setInterval(enviarCola, 15000); enviarCola();
  montar(); cargarRot(); tick(); setInterval(tick, 800); setInterval(cargarRot, 600000);
  window.__pkAuto = { mostrar: function () { barra.style.display = 'flex'; } };
})();
