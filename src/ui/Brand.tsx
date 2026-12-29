/** The name in one place, so it is easy to change. */
export const NAME = 'Setback';

/** Three floors stepping back along the legal slope. One colour: it takes the colour of the text around it. */
export const Logo = ({ size = 26 }: { size?: number }) => (
  <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true" className="logo">
    <path fill="currentColor" d="M4 3h8l4 7H4zM4 12.5h13.4l4 7H4zM4 22h18.9l4 7H4z" />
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
