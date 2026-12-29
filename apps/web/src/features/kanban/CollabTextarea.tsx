import { LOCAL_ORIGIN, applyTextChange } from '@corkloom/shared';
import { type ComponentProps, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type * as Y from 'yjs';
import { Textarea } from '../../components/ui/Input';

/**
 * A textarea bound to a Y.Text. Local typing is applied as a minimal splice;
 * remote edits update the value while shifting the caret/selection by the
 * remote delta, so two people can type in the same description without
 * fighting over the cursor.
 */
export function CollabTextarea({ ytext, ...rest }: { ytext: Y.Text } & Omit<ComponentProps<'textarea'>, 'value' | 'onChange'>) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [value, setValue] = useState(() => ytext.toString());
  const pendingSelection = useRef<[number, number] | null>(null);

  useEffect(() => {
    setValue(ytext.toString());
    const observer = (event: Y.YTextEvent, tr: Y.Transaction) => {
      const el = ref.current;
      if (tr.origin === LOCAL_ORIGIN || !el || document.activeElement !== el) {
        setValue(ytext.toString());
        return;
      }
      let start = el.selectionStart;
      let end = el.selectionEnd;
      let index = 0;
      for (const op of event.delta) {
        if (op.retain) index += op.retain;
        else if (op.insert) {
          const len = typeof op.insert === 'string' ? op.insert.length : 1;
          if (index < start) start += len;
          if (index < end) end += len;
          index += len;
        } else if (op.delete) {
          if (index < start) start -= Math.min(op.delete, start - index);
          if (index < end) end -= Math.min(op.delete, end - index);
        }
      }
      pendingSelection.current = [start, end];
      setValue(ytext.toString());
    };
    ytext.observe(observer);
    return () => ytext.unobserve(observer);
  }, [ytext]);

  useLayoutEffect(() => {
    const sel = pendingSelection.current;
    if (sel && ref.current) {
      ref.current.setSelectionRange(sel[0], sel[1]);
      pendingSelection.current = null;
    }
  }, [value]);

  return (
    <Textarea
      ref={ref}
      value={value}
      onChange={(e) => {
        const next = e.target.value;
        setValue(next);
        ytext.doc?.transact(() => applyTextChange(ytext, next), LOCAL_ORIGIN);
      }}
      {...rest}
    />
  );
}
