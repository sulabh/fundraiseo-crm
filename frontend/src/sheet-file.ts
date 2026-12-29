// Reads a sheet file (.csv or .xlsx) inside the browser. The server gets only plain text cells, and checks every one of them again.
import { MIS_COLUMNS } from '../../shared/clients.ts';
export type Line = { line: number; cells: string[] };
const MAX = 5 * 1024 * 1024;

export function readCsv(text: string): string[][] {
  const t = text.replace(/^\ufeff/, ''), first = t.slice(0, t.search(/\r?\n|$/)), sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0]!, rows: string[][] = []; let row: string[] = [], cell = '', inside = false;
  for (let i = 0; i < t.length; i++) { const c = t[i]!; if (inside) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else inside = false; } else cell += c; } else if (c === '"') inside = true; else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && t[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows;
}
/** An .xlsx file is a zip with small XML files in it. We read only the words and the first sheet. */
export async function readXlsx(buf: ArrayBuffer): Promise<string[][]> {
  const v = new DataView(buf), u = new Uint8Array(buf); let e = buf.byteLength - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('zip');
  const files = new Map<string, [number, number, number]>(); let p = v.getUint32(e + 16, true); for (let n = v.getUint16(e + 10, true); n > 0 && p + 46 <= buf.byteLength; n--) { const nl = v.getUint16(p + 28, true); files.set(new TextDecoder().decode(u.subarray(p + 46, p + 46 + nl)), [v.getUint32(p + 42, true), v.getUint32(p + 20, true), v.getUint16(p + 10, true)]); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true); }
  const open = async (name: string) => { const f = files.get(name); if (!f) return ''; const [at, size, how] = f, start = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = u.subarray(start, start + size); if (how === 0) return new TextDecoder().decode(raw); const r = new Blob([raw as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts: Uint8Array[] = []; let n = 0; for (;;) { const x = await r.read(); if (x.done) break; n += x.value.length; if (n > 40 * 1024 * 1024) throw new Error('too big'); parts.push(x.value); } return new Blob(parts as BlobPart[]).text(); };
  const xml = (s: string) => new DOMParser().parseFromString(s || '<x/>', 'application/xml'), words = [...xml(await open('xl/sharedStrings.xml')).getElementsByTagNameNS('*', 'si')].map((s) => [...s.getElementsByTagNameNS('*', 't')].map((t) => t.textContent).join('')), sheet = [...files.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0]; if (!sheet) throw new Error('no sheet');
  const out: string[][] = []; for (const r of xml(await open(sheet)).getElementsByTagNameNS('*', 'row')) { const cells: string[] = []; for (const c of r.getElementsByTagNameNS('*', 'c')) { const col = [...(c.getAttribute('r') ?? 'A').replace(/\d/g, '')].reduce((a, x) => a * 26 + x.charCodeAt(0) - 64, 0) - 1, t = c.getAttribute('t'), val = c.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? ''; if (col < 0 || col > 50) continue; cells[col] = t === 's' ? words[Number(val)] ?? '' : t === 'inlineStr' ? [...c.getElementsByTagNameNS('*', 't')].map((x) => x.textContent).join('') : val; } const n = Number(r.getAttribute('r')) || out.length + 1; while (out.length < n - 1 && out.length < 5000) out.push([]); out.push([...cells].map((x) => x ?? '')); } return out;
}
const DAY_COLUMNS = [5, 7]; // Excel keeps a day as a number: 46380 is 24 December 2026
/** Any order of columns is fine, as long as the first line has our words. */
export async function readFile(file: File): Promise<Line[]> {
  if (file.size > MAX) throw new Error('This file is too big. 5 MB is the most.'); let rows: string[][];
  try { rows = /\.xlsx$/i.test(file.name) ? await readXlsx(await file.arrayBuffer()) : /\.(csv|txt)$/i.test(file.name) ? readCsv(await file.text()) : []; } catch { throw new Error('We cannot read this file. Save it as .xlsx or .csv and try again.'); }
  if (!rows.length) throw new Error('Please bring an .xlsx or .csv file with something in it.'); const clean = (s: string) => s.trim().toLowerCase().replace(/[^a-z]/g, ''), top = rows.findIndex((r) => r.some((c) => clean(c) === 'investor')); if (top < 0) throw new Error('We miss the column "Investor". Please use our empty sheet.');
  const at = MIS_COLUMNS.map((c) => rows[top]!.findIndex((x) => clean(x) === clean(c)));
  return rows.slice(top + 1).map((r, i) => ({ line: top + i + 2, cells: at.map((x, k) => { let v = x < 0 ? '' : String(r[x] ?? '').trim().slice(0, 300); if (DAY_COLUMNS.includes(k) && /^\d{5}(\.\d+)?$/.test(v)) v = new Date(Math.round((Number(v) - 25569) * 86_400_000)).toISOString().slice(0, 10); return v; }) })).filter((l) => l.cells.some(Boolean));
}
