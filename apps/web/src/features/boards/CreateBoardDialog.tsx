import { TEMPLATES, type TemplateId, type Workspace, canEdit } from '@corkloom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Field, Input, inputClass } from '../../components/ui/Input';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { TemplatePreview } from './TemplatePreview';

export function CreateBoardDialog({ open, onOpenChange, workspaceId }: { open: boolean; onOpenChange: (o: boolean) => void; workspaceId?: string }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const workspaces = useQuery({ queryKey: qk.workspaces, queryFn: api.workspaces });
  const editable = (workspaces.data?.workspaces ?? []).filter((w: Workspace) => canEdit(w.role));
  const [name, setName] = useState('');
  const [template, setTemplate] = useState<TemplateId>('sprint');
  const [target, setTarget] = useState(workspaceId ?? '');

  useEffect(() => {
    if (open) setTarget(workspaceId ?? editable[0]?.id ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspaceId, workspaces.data]);

  const create = useMutation({
    mutationFn: () => api.createBoard(target, { name: name.trim(), template }),
    onSuccess: ({ board }) => {
      void qc.invalidateQueries({ queryKey: qk.allBoards });
      void qc.invalidateQueries({ queryKey: qk.workspaces });
      onOpenChange(false);
      setName('');
      navigate(`/b/${board.id}`);
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Create a board" description="Every board has a kanban view and an infinite whiteboard." className="max-w-2xl">
      <form
        className="space-y-5 px-6 pb-6 pt-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && target) create.mutate();
        }}
      >
        <div className="grid gap-4 sm:grid-cols-[1fr_200px]">
          <Field label="Board name">{(id) => <Input id={id} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Website relaunch" maxLength={80} />}</Field>
          <Field label="Workspace">
            {(id) => (
              <select id={id} className={cn(inputClass, 'h-10')} value={target} onChange={(e) => setTarget(e.target.value)}>
                {editable.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
        <fieldset>
          <legend className="mb-2 text-[13px] font-medium text-ink-soft">Start from a template</legend>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="radiogroup">
            {Object.values(TEMPLATES).map((t) => (
              <button
                key={t.id}
                type="button"
                role="radio"
                aria-checked={template === t.id}
                onClick={() => setTemplate(t.id)}
                className={cn(
                  'group relative overflow-hidden rounded-xl border text-left transition',
                  template === t.id ? 'border-thread ring-3 ring-thread/15' : 'border-line hover:border-line-strong',
                )}
              >
                <div className="aspect-[200/110] border-b border-line">
                  <TemplatePreview id={t.id} />
                </div>
                <div className="p-2.5">
                  <div className="text-[13px] font-semibold text-ink">{t.name}</div>
                  <div className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-muted">{t.description}</div>
                </div>
                {template === t.id && (
                  <span className="absolute right-2 top-2 grid size-5 place-items-center rounded-full bg-thread text-white">
                    <Check className="size-3" />
                  </span>
                )}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={create.isPending} disabled={!name.trim() || !target}>
            Create board
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
