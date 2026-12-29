import { type ComponentProps, forwardRef } from 'react';
import { Tooltip } from './Tooltip';
import { cn } from './cn';

export interface IconButtonProps extends ComponentProps<'button'> {
  label: string;
  shortcut?: string;
  active?: boolean;
  tone?: 'light' | 'dark';
  tooltipSide?: 'top' | 'bottom' | 'left' | 'right';
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, shortcut, active, tone = 'light', className, children, tooltipSide, type = 'button', ...rest },
  ref,
) {
  return (
    <Tooltip label={label} shortcut={shortcut} side={tooltipSide}>
      <button
        ref={ref}
        type={type}
        aria-label={label}
        aria-pressed={active}
        className={cn(
          'inline-flex size-9 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-100 disabled:opacity-40 disabled:pointer-events-none [&_svg]:size-[18px]',
          tone === 'light'
            ? active
              ? 'bg-night text-linen'
              : 'text-ink-soft hover:bg-ink/6 hover:text-ink'
            : active
              ? 'bg-thread text-white'
              : 'text-linen/75 hover:bg-white/10 hover:text-linen',
          className,
        )}
        {...rest}
      >
        {children}
      </button>
    </Tooltip>
  );
});
