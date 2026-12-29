/** An answer without its last line, which holds what to ask next. That line is hidden while it is still being written. */
export function parted(said: string): { text: string; then: string[] } {
  const text = said.replace(/<plan>[\s\S]*?(?:<\/plan>|$)/g, ''); // a small model sometimes says the plan back
  const line = /<next>([^<]*)(?:<\/next>)?/.exec(text);
  return {
    text: text.replace(/\s*<next>[^<]*(?:<\/next>?|<\/?[a-z]*)?/g, '').replace(/\s*<\/?(?:n(?:e(?:x(?:t)?)?)?)?$/, '').trim(),
    then: line ? line[1].split('|').map((q) => q.trim()).filter((q) => q && q.length <= 60).slice(0, 2) : [],
  };
}
