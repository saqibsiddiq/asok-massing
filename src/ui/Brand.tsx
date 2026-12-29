/** The name in one place, so it is easy to change. */
export const NAME = 'Plotform';

/** A stepped tower standing on its plot. */
export const Logo = ({ size = 26 }: { size?: number }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" className="logo">
    <rect width="32" height="32" rx="7" fill="#1b1916" />
    <path d="M9 23V13h5V7h9v16z" fill="#faf9f6" />
    <path d="M14 13h9M14 18h9M9 18h5" stroke="#1b1916" strokeWidth="1.4" />
    <path d="M5.5 25.5h21" stroke="#5b8cff" strokeWidth="2.2" strokeLinecap="round" />
  </svg>
);

/** Covers the page while the map loads. index.html shows the same before any of this has arrived. */
export const Splash = () => (
  <div className="splash" role="status">
    <Logo size={52} />
    <strong>{NAME}</strong>
    <span>Loading the map…</span>
    <i />
  </div>
);
