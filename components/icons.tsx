// Ikony v štýle Filmy (stroke, zaoblené konce, currentColor)

type IconProps = { size?: number; strokeWidth?: number };

function Svg({ size = 18, strokeWidth = 1.8, children }: IconProps & { children: React.ReactNode }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={strokeWidth}
      viewBox="0 0 24 24"
      width={size}
    >
      {children}
    </svg>
  );
}

export function LogoIcon(p: IconProps) {
  return (
    <Svg size={22} strokeWidth={1.7} {...p}>
      <rect height="18" rx="4" width="18" x="3" y="3" />
      <path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4" />
      <path d="m10 8 5 4-5 4z" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function SearchIcon(p: IconProps) {
  return (
    <Svg size={16} strokeWidth={2} {...p}>
      <circle cx="11" cy="11" r="7" />
      <line x1="16.5" x2="21" y1="16.5" y2="21" />
    </Svg>
  );
}

export function CloseIcon(p: IconProps) {
  return (
    <Svg strokeWidth={2} {...p}>
      <line x1="5" x2="19" y1="5" y2="19" />
      <line x1="19" x2="5" y1="5" y2="19" />
    </Svg>
  );
}

export function GearIcon(p: IconProps) {
  return (
    <Svg strokeWidth={2} {...p}>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </Svg>
  );
}

export function UploadIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="17 8 12 3 7 8" />
      <line x1="12" x2="12" y1="3" y2="15" />
    </Svg>
  );
}

export function StopIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect height="12" rx="2" width="12" x="6" y="6" />
    </Svg>
  );
}

export function ExternalIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
      <polyline points="15 3 21 3 21 9" />
      <line x1="10" x2="21" y1="14" y2="3" />
    </Svg>
  );
}

/** Bez smeru = podľa stĺpca sa dá radiť, ale teraz sa neradí. */
export function SortIcon({ dir, ...p }: IconProps & { dir?: "asc" | "desc" }) {
  return (
    <Svg size={13} strokeWidth={2.4} {...p}>
      <path d="M12 4v16" />
      {dir === "desc" ? null : <path d="m7 9 5-5 5 5" />}
      {dir === "asc" ? null : <path d="m7 15 5 5 5-5" />}
    </Svg>
  );
}

export function ChevronIcon(p: IconProps) {
  return (
    <Svg strokeWidth={2} {...p}>
      <path d="m6 9 6 6 6-6" />
    </Svg>
  );
}

export function CheckIcon(p: IconProps) {
  return (
    <Svg strokeWidth={2.4} {...p}>
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </Svg>
  );
}

export function WarnIcon(p: IconProps) {
  return (
    <Svg strokeWidth={2.4} {...p}>
      <path d="M12 5v8.5M12 18.5h.01" />
    </Svg>
  );
}
