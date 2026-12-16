// Genera index.html (compatible con Chrome/WebView antiguos de las Zebra) a partir de fuente/index.src.html
// Uso: NODE_PATH=<dir con @babel/core y @babel/preset-env> node construir.js
const fs = require('fs'), path = require('path');
const babel = require('@babel/core');
const origen = path.join(__dirname, 'fuente', 'index.src.html');
const destino = path.join(__dirname, 'index.html');
let html = fs.readFileSync(origen, 'utf8');
let n = 0;
html = html.replace(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g, (m, attrs, code) => {
  if (!code.trim()) return m;
  const out = babel.transformSync(code, {
    sourceType: 'script', compact: true, comments: false, babelrc: false, configFile: false,
    presets: [[require.resolve('@babel/preset-env'), { targets: { chrome: '40' }, modules: false }]]
  }).code;
  n++;
  return '<script' + attrs + '>' + out.replace(/<\/script/gi, '<\\/script') + '</script>';
});
// Los datos grandes (DATA, catálogos) pasan de literal JS a JSON.parse('...'): el navegador de la Zebra los lee bastante más rápido (arranque ~25 % menor).
function finJSON(t, ini) {
  let prof = 0, enStr = false, esc = false;
  for (let i = ini; i < t.length; i++) {
    const c = t[i];
    if (enStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') enStr = false; continue; }
    if (c === '"') enStr = true; else if (c === '[' || c === '{') prof++; else if (c === ']' || c === '}') { prof--; if (!prof) return i + 1; }
  }
  return -1;
}
let jp = 0;
['DATA', 'REF_PRODUCTOS', 'REF_DESC_CATALOGO'].forEach(nombre => {
  const m = new RegExp('(?:var|const|let) ' + nombre + '\\s*=\\s*(?=[\\[{])').exec(html);
  if (!m) return;
  const ini = m.index + m[0].length, fin = finJSON(html, ini);
  if (fin < 0 || fin - ini < 50000) return;
  let obj; try { obj = JSON.parse(html.slice(ini, fin)); } catch (e) { return; }   // si no es JSON puro se deja como está
  const lit = JSON.stringify(JSON.stringify(obj)).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029').replace(/<\/script/gi, '<\\/script');
  html = html.slice(0, ini) + 'JSON.parse(' + lit + ')' + html.slice(fin);
  jp++;
});
fs.writeFileSync(destino, html);
console.log('index.html generado:', (html.length / 1048576).toFixed(2), 'MB,', n, 'scripts transpilados,', jp, 'conjuntos de datos con JSON.parse');
