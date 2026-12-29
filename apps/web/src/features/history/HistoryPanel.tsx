import { type Version, docFromUpdate, exportBoard } from '@corkloom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { History, RotateCcw, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input } from '../../components/ui/Input';
import { Spinner } from '../../components/ui/Spinner';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { useBoard } from '../../lib/collab/hooks';
import { timeAgo } from '../../lib/time';
import { whiteboardToPng } from '../whiteboard/exportPng';

const KIND: Record<Version['kind'], { label: string; className: string }> = {
  manual: { label: 'Saved', className: 'bg-thread-soft text-thread-deep' },
  auto: { label: 'Autosave', className: 'bg-linen-deep text-ink-soft' },
  'pre-restore': { label: 'Before restore', className: 'bg-lagoon-soft text-lagoon' },
};

export function HistoryPanel() {
  const { boardId, canEdit } = useBoard();
  const qc = useQueryClient();
  const versions = useQuery({ queryKey: qk.versions(boardId), queryFn: () => api.versions(boardId), refetchInterval: 15_000 });
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<Version | null>(null);
  const save = useMutation({
    mutationFn: () => api.createVersion(boardId, name.trim() || `Version ${new Date().toLocaleString()}`),
    onSuccess: () => {
      setName('');
      void qc.invalidateQueries({ queryKey: qk.versions(boardId) });
      toast.success('Version saved');
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <History className="size-4 text-thread" />
        <h2 className="font-display text-[15px] font-semibold">Version history</h2>
      </div>
      {canEdit && (
        <form
          className="flex gap-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <Input className="h-8 text-[13px]" placeholder="Name this version…" value={name} onChange={(e) => setName(e.target.value)} aria-label="Version name" />
          <Button type="submit" size="sm" variant="primary" loading={save.isPending}>
            <Save className="size-3.5" /> Save
          </Button>
        </form>
      )}
      <ol className="flex-1 overflow-y-auto p-2 scroll-thin">
        {versions.data?.versions.map((v) => (
          <li key={v.id}>
            <button type="button" onClick={() => setPreview(v)} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-ink/4">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">{v.name}</span>
                <Badge className={KIND[v.kind].className}>{KIND[v.kind].label}</Badge>
              </div>
              <div className="mt-0.5 text-[11.5px] text-muted">
                {timeAgo(v.createdAt)}
                {v.createdBy ? ` · ${v.createdBy.name}` : ''} · {v.stats.cards} cards · {v.stats.shapes} shapes
              </div>
            </button>
          </li>
        ))}
      </ol>
      <p className="border-t border-line px-4 py-2.5 text-[11px] leading-snug text-muted">
        Autosaves are taken while people edit. Restoring applies CRDT operations, so it merges cleanly with anyone editing right now.
      </p>
      {preview && <VersionPreview version={preview} onClose={() => setPreview(null)} />}
    </div>
  );
}

function VersionPreview({ version, onClose }: { version: Version; onClose: () => void }) {
  const { boardId, canEdit } = useBoard();
  const qc = useQueryClient();
  const state = useQuery({ queryKey: ['version-state', version.id], queryFn: () => api.versionState(boardId, version.id), staleTime: Infinity });
  const [image, setImage] = useState<string | null>(null);
  const data = state.data ? exportBoard(docFromUpdate(state.data), version.name) : null;
  useEffect(() => {
    if (!state.data) return;
    let url: string | null = null;
    void whiteboardToPng(docFromUpdate(state.data), 1).then((blob) => {
      if (blob) {
        url = URL.createObjectURL(blob);
        setImage(url);
      }
    });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [state.data]);
  const restore = useMutation({
    mutationFn: () => api.restoreVersion(boardId, version.id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: qk.versions(boardId) });
      toast.success(`Restored “${version.name}”`, { description: 'A “Before restore” snapshot was saved in case you need to go back.' });
      onClose();
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={version.name} description={`${KIND[version.kind].label} · ${new Date(version.createdAt).toLocaleString()}`} className="max-w-3xl">
      <div className="space-y-4 px-6 pb-6 pt-4">
        {!data ? (
          <div className="grid h-48 place-items-center text-muted">
            <Spinner className="size-5" />
          </div>
        ) : (
          <>
            <div className="flex gap-3 overflow-x-auto pb-1 scroll-thin">
              {data.columns.map((c) => (
                <div key={c.id} className="w-44 shrink-0 rounded-xl bg-linen-deep/70 p-2">
                  <div className="mb-1.5 flex items-center gap-1.5 px-1 text-xs font-semibold">
                    <span className="size-2 rounded-full" style={{ background: c.color }} />
                    {c.title}
                    <span className="ml-auto text-muted">{c.cards.length}</span>
                  </div>
                  <div className="space-y-1">
                    {c.cards.slice(0, 6).map((card) => (
                      <div key={card.id} className="truncate rounded-md border border-line bg-paper px-2 py-1 text-[11.5px]">
                        {card.title}
                      </div>
                    ))}
                    {c.cards.length > 6 && <div className="px-1 text-[11px] text-muted">+{c.cards.length - 6} more</div>}
                  </div>
                </div>
              ))}
            </div>
            <div className={cn('grid min-h-24 place-items-center overflow-hidden rounded-xl border border-line bg-canvas')}>
              {image ? <img src={image} alt="Whiteboard at this version" className="max-h-64 w-auto" /> : <span className="py-8 text-xs text-muted">Empty whiteboard</span>}
            </div>
          </>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          {canEdit && (
            <Button variant="primary" onClick={() => restore.mutate()} loading={restore.isPending} disabled={!data}>
              <RotateCcw className="size-4" /> Restore this version
            </Button>
          )}
        </div>
      </div>
    </Dialog>
  );
}
