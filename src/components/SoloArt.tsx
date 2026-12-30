/** A drawn SumUp Solo: light touch screen with the contactless sign, in its bumper. Dimmed when offline. */
export function SoloArt({ online }: { online: boolean | null }) {
  return (
    <svg className={`soloart ${online === false ? "off" : ""}`} viewBox="0 0 120 128" aria-hidden="true">
      <rect x="4" y="6" width="112" height="116" rx="18" className="bumper" />
      <rect x="14" y="16" width="92" height="96" rx="6" className="screen" />
      <g className="ink" fill="none" strokeWidth="3" strokeLinecap="round">
        <ellipse cx="60" cy="68" rx="27" ry="17" strokeWidth="1.5" />
        <path d="M44 62a9 9 0 0 1 0 12" />
        <path d="M50 58a15 15 0 0 1 0 20" />
        <path d="M56 54a21 21 0 0 1 0 28" />
        <rect x="63" y="60" width="13" height="9" rx="2" transform="rotate(20 69 64)" />
        <path d="M70 72l14 6M76 62l12 16" />
      </g>
      <g className="dots">
        <circle cx="33" cy="102" r="2.4" />
        <circle cx="51" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
        <circle cx="69" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
        <circle cx="87" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
      </g>
    </svg>
  );
}
