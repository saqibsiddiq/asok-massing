import { useEffect, useState } from 'react';

/** A word that goes away by itself. */
export function useSaying(): [string | null, (text: string) => void] {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    if (!text) return;
    const id = setTimeout(() => setText(null), 2500);
    return () => clearTimeout(id);
  }, [text]);
  return [text, setText];
}
