/**
 * Local Apps Script emulator, for developing and testing without Google.
 * Runs every src/*.gs file with in-memory fakes of Sheets, Drive, Cache, Properties...
 * and serves the pages with a google.script.run that calls the server here.
 *
 *   node dev/emulator.js [port]        then open http://localhost:8080/exec
 *
 * Not pushed to Apps Script (clasp pushes src/ only).
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const vm = require('vm');
const crypto = require('crypto');

const SRC = path.join(__dirname, '..', 'src');
const PORT = Number(process.argv[2] || process.env.PORT || 8080);
const BASE = `http://localhost:${PORT}/exec`;

// ---------- fakes ----------
let idn = 0;
const newId = p => p + (++idn) + crypto.randomBytes(4).toString('hex');

function storeValue(v) {                         // a leading ' means "text" in Sheets
  return typeof v === 'string' && v.startsWith("'") ? v.slice(1) : v;
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; }
  getName() { return this.name; }
  appendRow(r) { this.rows.push(r.map(storeValue)); return this; }
  deleteRow(n) { return this.deleteRows(n, 1); }
  getFrozenRows() { return this.frozen || 0; }
  getMaxRows() { return this.rows.length; }        // a sheet with no spare empty rows: the strict case
  insertRowAfter() { this.rows.push([]); return this; }
  deleteRows(n, k) {
    if (this.frozen && n - 1 <= this.frozen && n - 1 + k >= this.rows.length)   // like the real Sheets
      throw new Error('Sorry, it is not possible to delete all non-frozen rows.');
    this.rows.splice(n - 1, k); return this;
  }
  getLastColumn() { return Math.max(0, ...this.rows.map(r => r.length)); }
  getLastRow() {                                   // like Sheets: the last row with something in it
    let n = this.rows.length;
    while (n > 0 && this.rows[n - 1].every(v => v === '' || v === null || v === undefined)) n--;
    return n;
  }
  setFrozenRows(n) { this.frozen = n; }
  getDataRange() {
    const w = Math.max(1, ...this.rows.map(r => r.length));
    const used = this.rows.slice(0, this.getLastRow());
    return { getValues: () => (used.length ? used : [['']]).map(r => {
      const c = r.slice(); while (c.length < w) c.push(''); return c; }) };
  }
  getRange(a, b, nr, nc) {
    if (typeof a === 'string') return { setNumberFormat() { return this; } };
    const put = (ri, ci, v) => { while (this.rows.length < ri) this.rows.push([]); const r = this.rows[ri - 1];
                                 while (r.length < ci) r.push(''); r[ci - 1] = storeValue(v); };
    return { setValue: v => put(a, b, v),
             setValues: vals => { vals.forEach((row, i) => row.forEach((v, j) => put(a + i, b + j, v))); },
             clearContent: () => { for (let i = 0; i < (nr || 1); i++) for (let j = 0; j < (nc || 1); j++)
                                     if (this.rows[a - 1 + i]) put(a + i, b + j, ''); },
             setNumberFormat() { return this; } };
  }
}
const spreadsheets = {};
class Spreadsheet {
  constructor(name) { this.id = newId('ss'); this.name = name; this.sheets = [new Sheet('Sheet1')]; spreadsheets[this.id] = this; }
  getId() { return this.id; }
  getUrl() { return 'https://sheets.local/' + this.id; }
  getSheets() { return this.sheets; }
  getSheetByName(n) { return this.sheets.find(s => s.name === n) || null; }
  insertSheet(n) { const s = new Sheet(n); this.sheets.push(s); return s; }
  deleteSheet(s) { this.sheets = this.sheets.filter(x => x !== s); }
}
const files = {};
const folders = {};
function makeFile(name, content) {
  const f = { id: newId('file'), name, content, versions: 1 };
  files[f.id] = f;
  return {
    getId: () => f.id,
    setContent: c => { f.content = c; f.versions++; },
    getBlob: () => ({ getDataAsString: () => f.content })
  };
}
const props = {};
const cache = {};       // key -> { value, expires }
const now = () => Date.now();
const counters = { sheetReads: 0, driveReads: 0, calls: 0 };

const fakes = {
  SpreadsheetApp: {
    create: n => new Spreadsheet(n),
    openById: id => { if (!spreadsheets[id]) throw new Error('no spreadsheet ' + id); return spreadsheets[id]; }
  },
  DriveApp: {
    createFolder: n => { const id = newId('folder'); folders[id] = n;
      return { getId: () => id, getUrl: () => 'https://drive.local/' + id }; },
    getFolderById: id => ({
      getUrl: () => 'https://drive.local/' + id,
      createFile: (name, content) => makeFile(name, content)
    }),
    getFileById: id => {
      const f = files[id]; if (!f) throw new Error('no file ' + id);
      counters.driveReads++;
      return { getId: () => id, setContent: c => { f.content = c; f.versions++; },
               getBlob: () => ({ getDataAsString: () => f.content }) };
    }
  },
  MimeType: { HTML: 'text/html', PLAIN_TEXT: 'text/plain' },
  PropertiesService: {
    getScriptProperties: () => ({
      getProperty: k => (k in props ? props[k] : null),
      setProperty: (k, v) => { props[k] = String(v); },
      setProperties: o => { Object.keys(o).forEach(k => props[k] = String(o[k])); },
      getProperties: () => Object.assign({}, props),
      deleteProperty: k => { delete props[k]; }
    })
  },
  CacheService: {
    getScriptCache: () => {
      const get = k => { const e = cache[k]; return e && e.expires > now() ? e.value : null; };
      return {
        get,
        put: (k, v, s) => { if (String(v).length > 100000) throw new Error('Argument too large'); cache[k] = { value: String(v), expires: now() + (s || 600) * 1000 }; },
        getAll: ks => { const o = {}; ks.forEach(k => { const v = get(k); if (v !== null) o[k] = v; }); return o; },
        putAll: (o, s) => { Object.keys(o).forEach(k => cache[k] = { value: String(o[k]), expires: now() + (s || 600) * 1000 }); },
        remove: k => { delete cache[k]; },
        removeAll: ks => ks.forEach(k => delete cache[k])
      };
    }
  },
  LockService: { getScriptLock: () => ({ waitLock() {}, tryLock() { return true; }, releaseLock() {} }) },
  Utilities: {
    computeHmacSha256Signature: (v, k) => Array.from(crypto.createHmac('sha256', k).update(v).digest()).map(b => b > 127 ? b - 256 : b),
    base64EncodeWebSafe: bytes => {
      const s = Buffer.from(bytes.map(b => b & 255)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
      return s;
    },
    getUuid: () => crypto.randomUUID(),
    formatDate: (d, tz) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: '2-digit', month: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false }).format(d).replace(',', '')
  },
  HtmlService: {
    createHtmlOutputFromFile: n => htmlOutput(fs.readFileSync(path.join(SRC, n + '.html'), 'utf8')),
    createHtmlOutput: s => htmlOutput(String(s || ''))
  },
  ScriptApp: { getService: () => ({ getUrl: () => BASE }) },
  ContentService: {
    MimeType: { TEXT: 'text/plain' },
    createTextOutput: t => { const o = { content: t, filename: '', getContent: () => o.content,
      setMimeType() { return o; }, downloadAsFile(n) { o.filename = n; return o; } }; return o; }
  },
  console
};
function htmlOutput(content) {
  const o = { content, title: '',
    setTitle(t) { o.title = t; return o; }, addMetaTag() { return o; }, getContent: () => o.content,
    setXFrameOptionsMode() { return o; } };
  return o;
}

// ---------- load the .gs files ----------
const ctx = vm.createContext(Object.assign({}, fakes));
// count sheet reads (the expensive thing on the real platform)
const origRange = Sheet.prototype.getDataRange;
Sheet.prototype.getDataRange = function () { counters.sheetReads++; return origRange.call(this); };
for (const f of fs.readdirSync(SRC).filter(f => f.endsWith('.gs')).sort()) {
  vm.runInContext(fs.readFileSync(path.join(SRC, f), 'utf8'), ctx, { filename: f });
}

// ---------- the browser side of google.script.run ----------
const SHIM = `<script>
(function(){
  function runner(ok, fail){
    return new Proxy({}, { get: function(_, name){
      if (name === 'withSuccessHandler') return function(f){ return runner(f, fail); };
      if (name === 'withFailureHandler') return function(f){ return runner(ok, f); };
      return function(){
        var args = Array.prototype.slice.call(arguments);
        fetch('/run', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ fn:name, args:args }) })
          .then(function(r){ return r.json(); })
          .then(function(r){ if (r.error) { fail && fail(new Error(r.error)); } else { ok && ok(r.result); } })
          .catch(function(e){ fail && fail(e); });
      };
    }});
  }
  var params = {}; new URLSearchParams(location.search).forEach(function(v,k){ params[k]=v; });
  window.google = { script: { run: runner(null, null),
    url: { getLocation: function(cb){ cb({ parameter: params, hash: location.hash }); } } } };
})();
</script>`;

function withShim(html) {
  const m = /<head[^>]*>/i.exec(html);
  return m ? html.slice(0, m.index + m[0].length) + SHIM + html.slice(m.index + m[0].length) : SHIM + html;
}

function call(fn, args) {
  counters.calls++;
  if (!/^[A-Za-z]\w*$/.test(fn) || fn.endsWith('_') || typeof ctx[fn] !== 'function') throw new Error('no function ' + fn);
  return JSON.parse(JSON.stringify(ctx[fn](...args) ?? null));
}

// ---------- server ----------
function start() {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, BASE);
    try {
      if (u.pathname === '/exec' && req.method === 'GET') {
        const parameter = Object.fromEntries(u.searchParams);
        const out = ctx.doGet({ parameter });
        if (out.filename) {
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8',
                               'Content-Disposition': 'attachment; filename="' + out.filename + '"' });
          return res.end(out.getContent());
        }
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(withShim(out.getContent()));
      }
      if (u.pathname === '/run' && req.method === 'POST') {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', () => {
          let out;
          try { const { fn, args } = JSON.parse(body); out = { result: call(fn, args || []) }; }
          catch (e) { out = { error: e.message }; }
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(out));
        });
        return;
      }
      if (u.pathname === '/__flush') {      // empty the cache (tests)
        Object.keys(cache).forEach(k => delete cache[k]);
        res.writeHead(200); return res.end('ok');
      }
      if (u.pathname === '/__stats') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ counters, props, sheets: Object.values(spreadsheets).map(s =>
          Object.fromEntries(s.sheets.map(sh => [sh.name, sh.rows]))) }));
      }
      res.writeHead(404); res.end('not found');
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(e.stack);
    }
  });
  server.listen(PORT, () => console.log('emulator: ' + BASE));
}

module.exports = { ctx, call, counters, files, props, spreadsheets };
if (require.main === module) {
  ctx.setup();
  start();
}
