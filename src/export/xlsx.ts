// A small writer for Excel files: a zip without compression, holding one plain XML file for each sheet.
export type Look = 'plain' | 'head' | 'title' | 'whole' | 'exact' | 'input' | 'wrap' | 'total';
export type Cell = string | number | null | { v: string | number | null; look?: Look; f?: string };
export interface Sheet { name: string; widths: readonly number[]; rows: readonly (readonly Cell[])[]; freeze?: number }

const LOOKS: readonly Look[] = ['plain', 'head', 'title', 'whole', 'exact', 'input', 'wrap', 'total'];
const STYLES = `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="15"/><name val="Calibri"/></font></fonts>`
  + `<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEFEAE0"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF6D6"/></patternFill></fill></fills>`
  + `<borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="8">`
  + [[0, 0, 0, 0], [0, 1, 2, 1], [0, 2, 0, 0], [3, 0, 0, 0], [4, 0, 0, 0], [3, 0, 3, 0], [0, 0, 0, 1], [3, 1, 0, 0]]
    .map(([format, font, fill, wrap]) => `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="top"${wrap ? ' wrapText="1"' : ''}/></xf>`).join('')
  + '</cellXfs>';

const BAD = /[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu; // not allowed in XML at all
export const escape = (s: string): string => s.replace(BAD, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const column = (i: number): string => (i < 26 ? '' : column(Math.floor(i / 26) - 1)) + String.fromCharCode(65 + (i % 26));

function cellXml(cell: Cell, at: string): string {
  const { v, look, f } = cell !== null && typeof cell === 'object' ? cell : { v: cell, look: undefined, f: undefined };
  if (v === null && !look && !f) return '';
  const s = LOOKS.indexOf(look ?? (typeof v === 'number' ? (Number.isInteger(v) ? 'whole' : 'exact') : 'plain'));
  if (f) return `<c r="${at}" s="${s}"${typeof v === 'string' ? ' t="str"' : ''}><f>${escape(f)}</f>${v === null ? '' : `<v>${escape(String(v))}</v>`}</c>`;
  if (v === null) return `<c r="${at}" s="${s}"/>`;
  return typeof v === 'number' ? `<c r="${at}" s="${s}"><v>${v}</v></c>` : `<c r="${at}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${escape(v)}</t></is></c>`;
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACK = 'http://schemas.openxmlformats.org/package/2006';

function sheetXml({ widths, rows, freeze }: Sheet): string {
  const pane = freeze ? `<pane ySplit="${freeze}" topLeftCell="A${freeze + 1}" activePane="bottomLeft" state="frozen"/>` : '';
  return `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews>`
    + `<cols>${widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
    + `<sheetData>${rows.map((r, y) => `<row r="${y + 1}">${r.map((c, x) => cellXml(c, `${column(x)}${y + 1}`)).join('')}</row>`).join('')}</sheetData></worksheet>`;
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = (bytes: Uint8Array): number => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function zip(files: readonly (readonly [name: string, text: string])[]): Uint8Array<ArrayBuffer> {
  const coder = new TextEncoder();
  const local: Uint8Array[] = [], central: Uint8Array[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const [title, body] = [coder.encode(name), coder.encode(text)];
    const shared = [20, 0x0800, 0, 0, 0x5c21]; // version, UTF-8 names, stored, and a fixed date, so equal plans give equal files
    const sizes = [crc(body), body.length, body.length];
    const make = (mark: number, before: number[], after: [number, 2 | 4][], length: number) => {
      const out = new Uint8Array(length + title.length);
      const view = new DataView(out.buffer);
      let p = 0;
      const put = (v: number, size: 2 | 4) => { if (size === 4) view.setUint32(p, v, true); else view.setUint16(p, v, true); p += size; };
      put(mark, 4);
      for (const v of [...before, ...shared]) put(v, 2);
      for (const v of sizes) put(v, 4);
      put(title.length, 2);
      for (const [v, size] of after) put(v, size);
      out.set(title, length);
      return out;
    };
    const head = make(0x04034b50, [], [[0, 2]], 30);
    central.push(make(0x02014b50, [20], [[0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [at, 4]], 46));
    local.push(head, body);
    at += head.length + body.length;
  }
  const size = central.reduce((s, c) => s + c.length, 0);
  const end = new Uint8Array(22);
  const view = new DataView(end.buffer);
  view.setUint32(0, 0x06054b50, true);
  view.setUint16(8, files.length, true);
  view.setUint16(10, files.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, at, true);
  const all = [...local, ...central, end];
  const out = new Uint8Array(all.reduce((s, p) => s + p.length, 0));
  let p = 0;
  for (const part of all) { out.set(part, p); p += part.length; }
  return out;
}

export function xlsx(sheets: readonly Sheet[]): Uint8Array<ArrayBuffer> {
  const type = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${type}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${type}.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${type}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${DOC}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets>${sheets.map((s, i) => `<sheet name="${escape(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships">${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${DOC}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="${DOC}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}">${STYLES}</styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, sheetXml(s)] as const),
  ]);
}
