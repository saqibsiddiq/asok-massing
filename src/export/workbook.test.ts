import { crc32 } from 'node:zlib';
import { expect, it } from 'vitest';
import { escape, xlsx } from './xlsx.ts';

/** Reads the stored files back out by walking the list at the end, the way Excel does. */
export function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const out = new Map<string, string>();
  let p = view.getUint32(end + 16, true);
  for (let i = 0; i < view.getUint16(end + 10, true); i++) {
    expect(view.getUint32(p, true)).toBe(0x02014b50);
    const [sum, size, nameLength, at] = [view.getUint32(p + 16, true), view.getUint32(p + 24, true), view.getUint16(p + 28, true), view.getUint32(p + 42, true)];
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLength));
    expect(view.getUint32(at, true)).toBe(0x04034b50);
    const start = at + 30 + view.getUint16(at + 26, true);
    const body = bytes.subarray(start, start + size);
    expect(crc32(body)).toBe(sum);
    out.set(name, new TextDecoder().decode(body));
    p += 46 + nameLength;
  }
  expect(p).toBe(end);
  return out;
}

it('writes a zip that reads back whole, with Thai text and formulas', () => {
  const files = unzip(xlsx([{ name: 'One & two', widths: [10], rows: [['พ.5 <b>', 3, 2.5, null, { v: 6, f: 'B1*2' }]] }]));
  expect(files.get('xl/workbook.xml')).toContain('name="One &amp; two"');
  const sheet = files.get('xl/worksheets/sheet1.xml')!;
  expect(sheet).toContain('<t xml:space="preserve">พ.5 &lt;b&gt;</t>');
  expect(sheet).toContain('<c r="B1" s="3"><v>3</v></c>');
  expect(sheet).toContain('<c r="C1" s="4"><v>2.5</v></c>');
  expect(sheet).toContain('<c r="E1" s="3"><f>B1*2</f><v>6</v></c>');
});
it('keeps text that looks like a formula as text', () => {
  const sheet = unzip(xlsx([{ name: 'a', widths: [], rows: [['=1+1']] }])).get('xl/worksheets/sheet1.xml')!;
  expect(sheet).toContain('t="inlineStr"');
  expect(sheet).not.toContain('<f>');
  expect(escape('a\u0000b\u0007')).toBe('ab');
});
