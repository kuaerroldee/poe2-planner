import type { ReactElement } from "react";

const ICON_PATHS = {
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  next: "m9 5 7 7-7 7",
  back: "m11 5-7 7 7 7M4 12h16",
  down: "m6 9 6 6 6-6",
  up: "m6 15 6-6 6 6",
  plus: "M5 12h14M12 5v14",
  sync: "M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4l2-2m0 5v-5h-5",
  filter: "M3 7h9m4 0h5M3 17h4m4 0h10M16 7a2 2 0 1 0-4 0 2 2 0 1 0 4 0M11 17a2 2 0 1 0-4 0 2 2 0 1 0 4 0",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 15v2",
  close: "M5 5l14 14M19 5 5 19",
  check: "m4 12 5 5 11-11",
  book: "M12 6C9 4 6 4 2 5v14c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v14",
  external: "M14 4h6v6M10 14 20 4M18 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h5",
  copy: "M9 9h10v10H9zM5 15V5h10"
} as const;

export type IconName = keyof typeof ICON_PATHS;

export function Icon({ name, className = "icon" }: { name: IconName; className?: string }): ReactElement {
  return (
    <svg className={className} aria-hidden="true" viewBox="0 0 24 24">
      <path d={ICON_PATHS[name]} />
    </svg>
  );
}

export function BrandMark(): ReactElement {
  return (
    <svg className="mark" aria-hidden="true" viewBox="0 0 36 42" fill="none" stroke="currentColor">
      <circle cx="18" cy="21" r="13.75" />
      <path d="M18 1 24 15 35 21 24 26 18 41 12 26 1 21 12 15Z" strokeWidth="1.4" />
      <path d="m18 2 1 16 15 3-14 1-2 18-1-17-15-2 14-2Z" fill="currentColor" />
      <path d="M18 12 23 21 18 30 13 21Z" strokeWidth="1.3" fill="#14171c" />
      <path d="M18 17 20 21 18 25 16 21Z" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function OrbitLines(): ReactElement {
  return (
    <svg className="orbits" viewBox="-170 -170 340 340" fill="none" stroke="currentColor" aria-hidden="true">
      <g opacity=".22" strokeWidth=".8">
        <circle r="86" />
        <circle r="94" />
        <circle r="131" />
        <circle r="90" strokeDasharray="1 7.57" strokeWidth="3" />
        <path d="M-158 0h316M0-170v340M-97-97 97 97M97-97-97 97" opacity=".6" />
      </g>
      <g fill="currentColor" stroke="none" opacity=".65">
        <path d="M-94-6l4 6-4 6-4-6zm188 0 4 6-4 6-4-6zM0-100l4 6-4 6-4-6zM0 88l4 6-4 6-4-6z" />
        <circle cx="-66.5" cy="-66.5" r="2" />
        <circle cx="66.5" cy="66.5" r="2" />
        <circle cx="-66.5" cy="66.5" r="2" />
        <circle cx="66.5" cy="-66.5" r="2" />
      </g>
    </svg>
  );
}
