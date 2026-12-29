import type { ReactNode } from 'react';

const bold = (text: string): ReactNode[] => text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <b key={i}>{part}</b> : part.replaceAll('**', '')));
const ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** An answer in paragraphs and lists. Only bold and lists are read, and everything else stays plain text. */
export function Words({ text }: { text: string }) {
  const parts: { list: boolean; lines: string[] }[] = [];
  for (const line of text.split('\n')) {
    const list = ITEM.test(line);
    const last = parts.at(-1);
    if (!line.trim()) { if (last?.lines.length) parts.push({ list: false, lines: [] }); continue; }
    if (last && (last.list === list || !last.lines.length)) { last.list = list; last.lines.push(line); } else parts.push({ list, lines: [line] });
  }
  return (
    <div className="answer">
      {parts.filter((p) => p.lines.length).map((p, i) => (p.list
        ? <ul key={i}>{p.lines.map((l, j) => <li key={j}>{bold(l.replace(ITEM, ''))}</li>)}</ul>
        : <p key={i}>{p.lines.map((l, j) => <span key={j}>{j > 0 && <br />}{bold(l.replace(/^#+\s*/, ''))}</span>)}</p>))}
    </div>
  );
}
