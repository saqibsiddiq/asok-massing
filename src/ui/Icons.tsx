import type { ReactNode } from 'react';
import type { UseType } from '../rules/types.ts';

export const Icon = ({ children, size = 20 }: { children: ReactNode; size?: number }) => (
  <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);

const USES: Record<UseType, ReactNode> = {
  condo: <Icon><path d="M4 11.5 12 5l8 6.5V20H4zM10 20v-5h4v5" /></Icon>,
  mixed: <Icon><path d="M6 13V4h12v9M10 8h4M4 13h16l-1.2 3.2H5.2zM6 16.5V21h12v-4.5M11 21v-2.5h2V21" /></Icon>,
  office: <Icon><path d="M6 21V4h12v17M3.5 21h17M10 8h1M13.5 8h1M10 12h1M13.5 12h1M10 16h1M13.5 16h1" /></Icon>,
  retail: <Icon><path d="M5 9h14l-1 12H6zM9 11V7a3 3 0 0 1 6 0v4" /></Icon>,
  hotel: <Icon><path d="M3.5 19V6M3.5 16h17v3M20.5 16v-3a3 3 0 0 0-3-3H10v6M6.8 10.2a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8" /></Icon>,
};
export const UseIcon = ({ use }: { use: UseType }) => USES[use];
export const Chevron = () => <Icon size={16}><path d="m9 6 6 6-6 6" /></Icon>;
