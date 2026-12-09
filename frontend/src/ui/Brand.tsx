// The product mark and name, used by the sidebar, the sign-in page and the error pages.
// The SVG is shared/design/brand/mark.svg inlined so it renders with no request and in
// both themes; the favicon and the extension/desktop icons are rendered from the same file.
export const BRAND_NAME = 'Replayable';

export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
      <rect width="64" height="64" rx="14" fill="var(--qa-brand-600)" />
      <path d="M44.3 21.7A16 16 0 1 0 47.5 36.1" fill="none" stroke="var(--qa-neutral-0)" strokeWidth="5.5" strokeLinecap="round" />
      <path d="M49.8 26.6L54 37.4 41.6 34z" fill="var(--qa-neutral-0)" stroke="var(--qa-neutral-0)" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M28.5 25v14l11-7z" fill="var(--qa-neutral-0)" stroke="var(--qa-neutral-0)" strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}

export function BrandLockup({ size = 24, className, subtitle }: { size?: number; className?: string; subtitle?: string }) {
  return (
    <div className={`flex items-center gap-2.5 min-w-0 ${className || ''}`}>
      <BrandMark size={size} className="shrink-0" />
      <div className="min-w-0 leading-tight">
        <div className="font-semibold text-ink truncate">{BRAND_NAME}</div>
        {subtitle && <div className="text-[11px] text-subtle truncate">{subtitle}</div>}
      </div>
    </div>
  );
}
