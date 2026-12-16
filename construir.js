// Genera index.html (compatible con Chrome/WebView antiguos de las Zebra) a partir de fuente/index.src.html
// Uso: NODE_PATH=<dir con @babel/core y @babel/preset-env> node construir.js
// - Babel (chrome 40) sobre cada <script> en línea.
// - Los datos grandes (DATA, catálogos) pasan de literal JS a JSON.parse('...'): la Zebra los lee más rápido (~25 % menos de arranque).
// - Los scripts grandes salen a archivos externos con hash en el nombre (app-N.<hash>.js): el navegador los guarda en caché junto con el código ya
//   compilado y las aperturas siguientes son más rápidas. Se conservan los de la versión anterior para no romper pestañas que sigan abiertas.
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const babel = require('@babel/core');
const origen = path.join(__dirname, 'fuente', 'index.src.html');
const destino = path.join(__dirname, 'index.html');
let html = fs.readFileSync(origen, 'utf8');
let previos = [];
try { previos = (fs.readFileSync(destino, 'utf8').match(/src="app-[^"]+\.js"/g) || []).map(x => x.slice(5, -1)); } catch (e) {}
const nuevos = [];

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
function jsonificar(code) {
  ['DATA', 'REF_PRODUCTOS', 'REF_DESC_CATALOGO'].forEach(nombre => {
    const m = new RegExp('(?:var|const|let) ' + nombre + '\\s*=\\s*(?=[\\[{])').exec(code);
    if (!m) return;
    const ini = m.index + m[0].length, fin = finJSON(code, ini);
    if (fin < 0 || fin - ini < 50000) return;
    let obj; try { obj = JSON.parse(code.slice(ini, fin)); } catch (e) { return; }   // si no es JSON puro se deja como está
    const lit = JSON.stringify(JSON.stringify(obj)).split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
    code = code.slice(0, ini) + 'JSON.parse(' + lit + ')' + code.slice(fin);
    jp++;
  });
  return code;
}

let n = 0;
html = html.replace(/<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g, (m, attrs, code) => {
  if (!code.trim()) return m;
  let out = babel.transformSync(code, {
    sourceType: 'script', compact: true, comments: false, babelrc: false, configFile: false,
    presets: [[require.resolve('@babel/preset-env'), { targets: { chrome: '40' }, modules: false }]]
  }).code;
  out = jsonificar(out);
  n++;
  if (out.length > 100000) {
    const nombre = 'app-' + n + '.' + crypto.createHash('md5').update(out).digest('hex').slice(0, 8) + '.js';
    fs.writeFileSync(path.join(__dirname, nombre), out);
    nuevos.push(nombre);
    return '<script' + attrs + ' src="' + nombre + '"></script>';
  }
  return '<script' + attrs + '>' + out.replace(/<\/script/gi, '<\\/script') + '</script>';
});
fs.writeFileSync(destino, html);
// limpieza: se borran los app-*.js que no son de esta versión ni de la anterior
const conservar = new Set(nuevos.concat(previos));
fs.readdirSync(__dirname).forEach(f => { if (/^app-\d+\.[0-9a-f]{8}\.js$/.test(f) && !conservar.has(f)) fs.unlinkSync(path.join(__dirname, f)); });
console.log('index.html generado:', (html.length / 1048576).toFixed(2), 'MB,', n, 'scripts transpilados,', nuevos.length, 'externos,', jp, 'conjuntos de datos con JSON.parse');
