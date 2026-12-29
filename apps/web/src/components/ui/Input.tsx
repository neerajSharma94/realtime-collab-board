import { type ComponentProps, forwardRef, type ReactNode, useId } from 'react';
import { cn } from './cn';

export const inputClass =
  'w-full rounded-[10px] border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted/70 shadow-[inset_0_1px_2px_rgb(34_30_47/0.04)] transition focus:border-thread focus:outline-none focus:ring-3 focus:ring-thread/15 disabled:opacity-60';

export const Input = forwardRef<HTMLInputElement, ComponentProps<'input'>>(function Input({ className, ...rest }, ref) {
  return <input ref={ref} className={cn(inputClass, 'h-10', className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, ComponentProps<'textarea'>>(function Textarea({ className, ...rest }, ref) {
  return <textarea ref={ref} className={cn(inputClass, 'py-2 leading-relaxed', className)} {...rest} />;
});

export function Field({ label, error, hint, children }: { label: string; error?: string; hint?: ReactNode; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[13px] font-medium text-ink-soft">
        {label}
      </label>
      {children(id)}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-muted">{hint}</p> : null}
    </div>
  );
}
