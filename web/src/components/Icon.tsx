// Small line icons, drawn here so no icon library is needed.
const PATHS = {
  circle: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16z',
  progress: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4l3 2',
  stop: 'M8 3h8l5 5v8l-5 5H8l-5-5V8zM9 9l6 6M15 9l-6 6',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  doubleCheck: 'M2 12.5l4.5 4.5L16 7.5M11 16l1 1 9.5-9.5',
  building: 'M5 21V4h14v17M3 21h18M9 8h1M14 8h1M9 12h1M14 12h1M10 21v-4h4v4',
  warning: 'M12 4L2.5 20h19zM12 10v5M12 17.5v.5',
  cross: 'M6 6l12 12M18 6L6 18',
  question: 'M9 9a3 3 0 1 1 4.5 2.6c-1 .6-1.5 1.2-1.5 2.4M12 17.5v.5M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  phone: 'M6 3h3l2 5-2.5 1.5a11 11 0 0 0 6 6L16 13l5 2v3a3 3 0 0 1-3 3A15 15 0 0 1 3 6a3 3 0 0 1 3-3z',
  menu: 'M4 7h16M4 12h16M4 17h16',
} as const
export type IconName = keyof typeof PATHS

export default function Icon({ name, className = '' }: { name: IconName; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" className={`size-4 shrink-0 ${className}`}>
      <path d={PATHS[name]} />
    </svg>
  )
}
