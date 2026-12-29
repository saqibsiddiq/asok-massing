/** Millions of baht in "under ฿500 million" or "1.2bn". */
export function moneyIn(text: string): number | undefined {
  const m = /(?:฿\s*)?(\d[\d,]*(?:\.\d+)?)\s*(billion|bn|million|mn|mil|m)\b(?!²|2)/.exec(text);
  return m ? Number(m[1].replace(/,/g, '')) * (m[2].startsWith('b') ? 1000 : 1) : undefined;
}
