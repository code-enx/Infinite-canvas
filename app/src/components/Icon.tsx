/** Inline SVG icons (no emoji / icon-font dependency, render identically on every distro). */
const PATHS: Record<string, React.ReactNode> = {
  select: <path d="M5 3l14 8-6 1.5L16 19l-2.5 1-3-6.5L6 17z" />,
  hand: <path d="M8 12V5.5a1.5 1.5 0 013 0V11m0-7.5a1.5 1.5 0 013 0V11m0-5.5a1.5 1.5 0 013 0V13m0-3.5a1.5 1.5 0 013 0V15a6 6 0 01-6 6h-2a6 6 0 01-5-2.7L4.5 13a1.5 1.5 0 012.3-1.9L8 12" />,
  text: <path d="M5 6V4h14v2M12 4v16m-3 0h6" />,
  box: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M8 10h8M8 14h5" /></>,
  link: <path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" />,
  rect: <rect x="4" y="6" width="16" height="12" rx="1.5" />,
  ellipse: <ellipse cx="12" cy="12" rx="8" ry="6" />,
  pen: <path d="M4 20l4-1 11-11-3-3L5 16zM14 7l3 3" />,
  eraser: <path d="M7 20h10M5 15l8-8 5 5-5 5H9z" />,
  connector: <><rect x="3" y="4" width="7" height="6" rx="1.5" /><rect x="14" y="14" width="7" height="6" rx="1.5" /><path d="M10 7h4v10M13 15l1 2 1-2" /></>,
  home: <path d="M4 11l8-7 8 7v9h-5v-6h-6v6H4z" />,
  marker: <><path d="M9 15l-4 4H3v-2l4-4M9 15l7-7 3 3-7 7M16 8l2-2 3 3-2 2" /><path d="M3 21h18" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 015 0c0 1.5-2.5 2-2.5 3.5M12 17h.01" /></>,
  chevron: <path d="M7 10l5 5 5-5" />,
  save: <path d="M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6" />,
  folder: <path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  file: <path d="M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h6" />,
  image: <><rect x="4" y="5" width="16" height="14" rx="2" /><circle cx="9" cy="10" r="1.5" /><path d="M20 16l-5-5-8 8" /></>,
  external: <path d="M14 5h5v5M19 5l-8 8M10 7H6v11h11v-4" />,
  copy: <><rect x="9" y="9" width="11" height="11" rx="1.5" /><path d="M5 15V5h10" /></>,
  check: <path d="M5 12.5l4.5 4.5L19 7" />,
  checklist: <><path d="M4 7l1.5 1.5L8 6M4 13l1.5 1.5L8 12M4 19l1.5 1.5L8 18M11 7h9M11 13h9M11 19h9" /></>,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5" /></>,
  moon: <path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" />,
  undo: <path d="M8 7H4v4M4.5 10.5A8 8 0 1112 20" />,
  redo: <path d="M16 7h4v4m-.5-.5A8 8 0 1012 20" />,
  rename: <path d="M4 20l4-1 10-10-3-3L5 16zM13 7l3 3" />,
  duplicate: <><rect x="8" y="8" width="12" height="12" rx="1.5" /><path d="M4 16V4h12" /></>,
  trash: <path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13M10 11v6M14 11v6" />,
  globe: <><circle cx="12" cy="12" r="8" /><path d="M4 12h16M12 4a12 12 0 010 16M12 4a12 12 0 000 16" /></>,
  broken: <><rect x="4" y="5" width="16" height="14" rx="2" /><path d="M4 15l5-5 3 3 3-3 5 5M9 5l2 3-2 2 2 3" /></>,
};

export function Icon({ name, size = 18 }: { name: keyof typeof PATHS | string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden focusable="false">
      {PATHS[name]}
    </svg>
  );
}
