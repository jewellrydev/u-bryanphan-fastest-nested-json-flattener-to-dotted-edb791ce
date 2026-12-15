// Fastest Nested JSON Flattener to Dotted CSV
// Reads the single /input/<id>.in JSON array, flattens nested plain
// objects into dotted columns, writes sorted-column CSV to /output/<id>.out.
import { readFileSync, readdirSync, openSync, writeSync, closeSync } from 'node:fs';

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const rows = JSON.parse(readFileSync(inDir + '/' + name, 'utf8'));

const NEEDS_QUOTE = /[,"\n\r]/;
function cell(v) {
  const t = typeof v;
  if (t === 'string') {
    if (!NEEDS_QUOTE.test(v)) return v;
    return '"' + (v.indexOf('"') < 0 ? v : v.replaceAll('"', '""')) + '"';
  }
  if (t === 'number' || t === 'boolean') return '' + v;
  if (v === null) return '';
  // array: compact JSON text, quoted if it holds , " or a newline
  const s = JSON.stringify(v);
  if (!NEEDS_QUOTE.test(s)) return s;
  return '"' + s.replaceAll('"', '""') + '"';
}

// Column registry (null-prototype so __proto__/constructor are plain keys)
// mapping each dotted name to a provisional integer id, and, per row, a
// flat [columnId, formattedCell, columnId, formattedCell, ...] list.
const seen = Object.create(null);
let ncols = 0;
const flatRows = new Array(rows.length);

function walk(obj, prefix, out) {
  const keys = Object.keys(obj);
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const v = obj[k];
    const path = prefix === '' ? k : prefix + '.' + k;
    if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
      walk(v, path, out);
    } else {
      let id = seen[path];
      if (id === undefined) id = seen[path] = ncols++;
      out.push(id, cell(v));
    }
  }
}

for (let r = 0; r < rows.length; r++) {
  const out = [];
  walk(rows[r], '', out);
  flatRows[r] = out;
}

const cols = Object.keys(seen).sort(); // JS default: UTF-16 code-unit order
const n = cols.length;
// perm[provisionalId] = final sorted position, so placing a cell is an
// integer array read instead of a second string-hash lookup.
const perm = new Int32Array(n);
const header = new Array(n);
for (let i = 0; i < n; i++) {
  perm[seen[cols[i]]] = i;
  header[i] = cell(cols[i]);
}

const fd = openSync(outDir + '/' + name.replace(/\.in$/, '.out'), 'w');
let chunk = header.join(',') + '\n';
for (let r = 0; r < flatRows.length; r++) {
  const pairs = flatRows[r];
  if (n > pairs.length * 2) {
    // Sparse row: sort its few cells into column order and emit comma
    // runs for the empty stretches instead of filling/joining n cells.
    const items = [];
    for (let i = 0; i < pairs.length; i += 2) items.push([perm[pairs[i]], pairs[i + 1]]);
    items.sort((a, b) => a[0] - b[0]);
    let s = '';
    let prev = -1;
    for (let i = 0; i < items.length; i++) {
      const pos = items[i][0];
      s += ','.repeat(prev < 0 ? pos : pos - prev) + items[i][1];
      prev = pos;
    }
    chunk += s + ','.repeat(prev < 0 ? n - 1 : n - 1 - prev) + '\n';
  } else {
    const cells = new Array(n).fill('');
    for (let i = 0; i < pairs.length; i += 2) cells[perm[pairs[i]]] = pairs[i + 1];
    chunk += cells.join(',') + '\n';
  }
  if (chunk.length > 65536) {
    writeSync(fd, chunk);
    chunk = '';
  }
}
if (chunk) writeSync(fd, chunk);
closeSync(fd);
