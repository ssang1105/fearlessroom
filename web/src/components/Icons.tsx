import type { Role } from "../types";

type P = { size?: number; className?: string };

const svg = (size: number, className: string | undefined, children: React.ReactNode, title?: string) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2}
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden={title ? undefined : true}
    role={title ? "img" : undefined}
  >
    {title && <title>{title}</title>}
    {children}
  </svg>
);

export const Shield = ({ size = 20, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M12 3l8 3v6c0 4.6-3.3 8.3-8 9.8C7.3 20.3 4 16.6 4 12V6z" />
      <path d="M12 7v10" />
    </>,
  );
export const Lock = ({ size = 12, className }: P) =>
  svg(
    size,
    className,
    <>
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>,
  );
export const Printer = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M7 8V3h10v5" />
      <rect x="3" y="8" width="18" height="9" rx="2" />
      <path d="M7 14h10v7H7z" />
    </>,
  );
export const DocIcon = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" />
      <path d="M8 13h8M8 17h5" />
    </>,
  );
export const LinkIcon = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" />
      <path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" />
    </>,
  );
export const Search = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </>,
  );
export const Undo = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h11a5 5 0 0 1 0 10h-3" />
    </>,
  );
export const ArrowLeft = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M19 12H5" />
      <path d="M11 6l-6 6 6 6" />
    </>,
  );
export const ArrowRight = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M5 12h14" />
      <path d="M13 6l6 6-6 6" />
    </>,
  );
export const ChevronDown = ({ size = 16, className }: P) =>
  svg(size, className, <path d="M6 9l6 6 6-6" />);
export const Branch = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <circle cx="18" cy="8" r="2" />
      <path d="M6 7v10" />
      <path d="M18 10c0 4-6 3-12 7" />
    </>,
  );
export const Alert = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M12 3l10 18H2z" />
      <path d="M12 10v5" />
      <path d="M12 18h.01" />
    </>,
  );
export const Receipt = ({ size = 18, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </>,
  );
export const Share = ({ size = 18, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M12 3v12" />
      <path d="M7 8l5-5 5 5" />
      <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
    </>,
  );
export const Close = ({ size = 16, className }: P) =>
  svg(size, className, <path d="M6 6l12 12M18 6L6 18" />);
export const Check = ({ size = 14, className }: P) =>
  svg(size, className, <path d="M5 12.5l4.5 4.5L19 7" />);
export const Flag = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" />
    </>,
  );
export const Gauge = ({ size = 16, className }: P) =>
  svg(
    size,
    className,
    <>
      <path d="M4 18a8 8 0 1 1 16 0" />
      <path d="M12 18l4-6" />
    </>,
  );

/** Geometric lane emblems drawn from the map itself: no third-party role art. */
export function RoleIcon({ role, size = 14, className }: { role: Role; size?: number; className?: string }) {
  const body = {
    TOP: (
      <>
        <path d="M4 20V4h16" strokeWidth={2.4} />
        <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none" />
      </>
    ),
    JNG: (
      <>
        <path d="M12 3c3 4 6 6 6 11a6 6 0 0 1-12 0c0-5 3-7 6-11z" />
        <path d="M12 9v11" />
      </>
    ),
    MID: (
      <>
        <path d="M4 20L20 4" strokeWidth={2.4} />
        <path d="M4 4h5M4 4v5M20 20h-5M20 20v-5" />
      </>
    ),
    BOT: (
      <>
        <path d="M4 20h16V4" strokeWidth={2.4} />
        <rect x="9" y="9" width="6" height="6" rx="1" fill="currentColor" stroke="none" />
      </>
    ),
    SUP: (
      <>
        <path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z" />
        <path d="M12 8v8M8 12h8" />
      </>
    ),
  }[role];
  return svg(size, className, body, role);
}
