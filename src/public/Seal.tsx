// A moon gate and the strokes of 止, drawn at both masthead and footer sizes.
export function Seal() {
  return (
    <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true" className="brand-seal">
      <rect x="1" y="1" width="38" height="38" rx="3" fill="currentColor" />
      <g stroke="var(--paper)" strokeWidth="1.7" fill="none" strokeLinecap="square">
        <path d="M6 6h28v28H6z M8 27h24 M14 18v9 M20 11v16m1-10h6" />
        <path d="M11 27a11.5 11.5 0 1 1 18 0" />
      </g>
    </svg>
  );
}
