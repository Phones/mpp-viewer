export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="var(--accent)" />
      <rect x="7" y="9" width="11" height="3.2" rx="1.6" fill="var(--accent-fg)" />
      <rect x="12" y="14.4" width="13" height="3.2" rx="1.6" fill="var(--accent-fg)" opacity="0.75" />
      <rect x="9" y="19.8" width="9" height="3.2" rx="1.6" fill="var(--accent-fg)" opacity="0.5" />
    </svg>
  )
}
