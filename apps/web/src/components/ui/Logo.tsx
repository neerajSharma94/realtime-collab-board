import { cn } from './cn';

/** The Corkloom mark: a vermilion thread woven under, over and under three warp threads. */
export function LogoMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} className={className} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#211B2E" />
      <g fill="none" strokeLinecap="round">
        <path d="M7.5 16h17" stroke="#F7F3EC" strokeWidth="3.4" />
        <path d="M12.5 6l7 20" stroke="#E8622C" strokeWidth="3.4" />
        <path d="M7.5 10.5h17M7.5 21.5h17" stroke="#211B2E" strokeWidth="7.4" />
        <path d="M7.5 10.5h17M7.5 21.5h17" stroke="#F7F3EC" strokeWidth="3.4" />
        <path d="M14.8 12.6l2.4 6.8" stroke="#211B2E" strokeWidth="7.4" strokeLinecap="butt" />
        <path d="M14.6 12l2.8 8" stroke="#E8622C" strokeWidth="3.4" strokeLinecap="butt" />
      </g>
    </svg>
  );
}

export function Logo({ light, className }: { light?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className={cn('font-display text-[19px] font-bold tracking-tight', light ? 'text-linen' : 'text-ink')}>corkloom</span>
    </span>
  );
}
