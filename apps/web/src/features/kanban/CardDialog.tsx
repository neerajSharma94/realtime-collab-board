import {
  type Comment,
  LABEL_COLORS,
  type Member,
  addChecklistItem,
  deleteCard,
  deleteLabel,
  getCard,
  getCardDescription,
  getColumns,
  getLabels,
  removeChecklistItem,
  toggleCardAssignee,
  toggleCardLabel,
  updateCard,
  updateChecklistItem,
  upsertLabel,
} from '@corkloom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarDays, Check, CheckSquare, Eye, Plus, Tag, Trash2, Users, X } from 'lucide-react';
import { Dialog as D } from 'radix-ui';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { toast } from 'sonner';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Input, Textarea } from '../../components/ui/Input';
import { Popover, PopoverContent, PopoverTrigger } from '../../components/ui/Popover';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';
import { useBoard, useDocSelector, useRemotePeers } from '../../lib/collab/hooks';
import { renderMarkdown } from '../../lib/markdown';
import { formatDue, timeAgo } from '../../lib/time';
import { CollabTextarea } from './CollabTextarea';
import { useBoardMembers } from './KanbanView';

export function CardDialogHost() {
  const [params, setParams] = useSearchParams();
  const cardId = params.get('card');
  const { session } = useBoard();
  useEffect(() => {
    session.setPresence({ cardId });
  }, [cardId, session]);
  const close = () =>
    setParams((p) => {
      p.delete('card');
      return p;
    });
  return (
    <D.Root open={!!cardId} onOpenChange={(o) => !o && close()}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-night/45 backdrop-blur-[2px] animate-fade-in" />
        <D.Content
          className="fixed left-1/2 top-[5vh] z-50 flex max-h-[90vh] w-[calc(100vw-20px)] max-w-[880px] -translate-x-1/2 flex-col overflow-hidden rounded-panel border border-line bg-paper shadow-pop animate-pop-in focus:outline-none"
          aria-describedby={undefined}
        >
          {cardId && <CardDetails cardId={cardId} onClose={close} />}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}

function CardDetails({ cardId, onClose }: { cardId: string; onClose: () => void }) {
  const { session, canEdit, boardId } = useBoard();
  const doc = session.doc;
  const card = useDocSelector(doc, (d) => getCard(d, cardId), null);
  const column = useDocSelector(doc, (d) => getColumns(d).find((c) => c.id === card?.columnId) ?? getColumns(d)[0], undefined);
  const labels = useDocSelector(doc, getLabels, []);
  const ytext = useMemo(() => getCardDescription(doc, cardId), [doc, cardId, card === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const members = useBoardMembers(boardId);
  const memberMap = useMemo(() => new Map((members.data?.members ?? []).map((m) => [m.userId, m])), [members.data]);
  const peers = useRemotePeers(session.awareness).filter((p) => p.state.cardId === cardId);
  const [tab, setTab] = useState<'write' | 'preview'>(() => (canEdit && (ytext?.length ?? 0) === 0 ? 'write' : 'preview'));
  const [title, setTitle] = useState(card?.title ?? '');
  const focused = useRef(false);

  useEffect(() => {
    if (!focused.current && card) setTitle(card.title);
  }, [card?.title]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!card) {
    return (
      <div className="p-10 text-center">
        <D.Title className="font-display text-lg font-semibold">Card not found</D.Title>
        <p className="mt-1 text-sm text-muted">It may have been deleted by someone else.</p>
        <Button className="mt-4" onClick={onClose}>
          Close
        </Button>
      </div>
    );
  }
  const creator = memberMap.get(card.createdBy);
  const done = card.checklist.filter((i) => i.done).length;

  return (
    <>
      <div className="flex items-center gap-3 border-b border-line px-5 py-3">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-linen-deep px-2 py-0.5 text-xs font-semibold text-ink-soft">
          <span className="size-2 rounded-full" style={{ background: column?.color }} /> {column?.title}
        </span>
        {peers.length > 0 && (
          <span className="inline-flex items-center gap-1.5 text-xs text-muted">
            <Eye className="size-3.5" />
            {peers.map((p) => (
              <Avatar key={p.clientId} name={p.state.user.name} color={p.state.user.color} size={20} />
            ))}
            <span>also viewing</span>
          </span>
        )}
        <D.Close className="ml-auto rounded-lg p-1.5 text-muted hover:bg-ink/5 hover:text-ink" aria-label="Close">
          <X className="size-4" />
        </D.Close>
      </div>
      <div className="grid min-h-0 flex-1 overflow-y-auto scroll-thin md:grid-cols-[1fr_250px]">
        <div className="space-y-6 p-5 md:p-6">
          <D.Title asChild>
            <textarea
              aria-label="Card title"
              rows={1}
              readOnly={!canEdit}
              value={title}
              onFocus={() => (focused.current = true)}
              onBlur={() => {
                focused.current = false;
                if (title.trim() && title !== card.title) updateCard(doc, cardId, { title: title.trim() });
                else setTitle(card.title);
              }}
              onChange={(e) => {
                setTitle(e.target.value);
                if (e.target.value.trim()) updateCard(doc, cardId, { title: e.target.value });
              }}
              onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), (e.target as HTMLTextAreaElement).blur())}
              className="field-sizing-content w-full resize-none rounded-lg bg-transparent px-1 py-0.5 font-display text-[22px] font-semibold leading-tight text-ink hover:bg-ink/4 focus:bg-paper focus:outline-none focus:ring-2 focus:ring-thread/30"
            />
          </D.Title>

          <section>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-[13px] font-semibold text-ink-soft">Description</h3>
              <div className="flex rounded-lg bg-ink/5 p-0.5 text-xs">
                {canEdit && (
                  <button type="button" onClick={() => setTab('write')} className={cn('rounded-md px-2 py-0.5 font-medium', tab === 'write' ? 'bg-paper shadow-card' : 'text-muted')}>
                    Write
                  </button>
                )}
                <button type="button" onClick={() => setTab('preview')} className={cn('rounded-md px-2 py-0.5 font-medium', tab === 'preview' ? 'bg-paper shadow-card' : 'text-muted')}>
                  Preview
                </button>
              </div>
            </div>
            {tab === 'write' && ytext ? (
              <CollabTextarea ytext={ytext} rows={7} placeholder="Add details in **markdown**…" aria-label="Description (markdown)" className="font-mono text-[13px]" />
            ) : card.description ? (
              <div className="markdown rounded-lg border border-line bg-canvas/60 px-4 py-2" dangerouslySetInnerHTML={{ __html: renderMarkdown(card.description) }} />
            ) : (
              <p className="rounded-lg border border-dashed border-line px-4 py-5 text-center text-sm text-muted">No description.</p>
            )}
          </section>

          <section>
            <div className="mb-2 flex items-center gap-3">
              <h3 className="text-[13px] font-semibold text-ink-soft">Checklist</h3>
              {card.checklist.length > 0 && (
                <>
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-linen-deep">
                    <div className="h-full rounded-full bg-success transition-all" style={{ width: `${(done / card.checklist.length) * 100}%` }} />
                  </div>
                  <span className="text-xs font-semibold tabular-nums text-muted">
                    {done}/{card.checklist.length}
                  </span>
                </>
              )}
            </div>
            <ul className="space-y-1">
              {card.checklist.map((item) => (
                <ChecklistRow key={item.id} cardId={cardId} item={item} canEdit={canEdit} />
              ))}
            </ul>
            {canEdit && <AddChecklistItem cardId={cardId} />}
          </section>

          <Comments cardId={cardId} cardTitle={card.title} commentCount={card.commentCount} members={members.data?.members ?? []} />
        </div>

        <aside className="space-y-5 border-t border-line bg-canvas/50 p-5 md:border-l md:border-t-0">
          <SideField icon={<Tag />} label="Labels">
            <div className="flex flex-wrap gap-1">
              {card.labels.map((id) => {
                const l = labels.find((x) => x.id === id);
                return l ? (
                  <span key={id} className="rounded-md px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: `${l.color}1f`, color: l.color }}>
                    {l.name}
                  </span>
                ) : null;
              })}
              {canEdit && <LabelPicker cardId={cardId} selected={card.labels} />}
            </div>
          </SideField>
          <SideField icon={<Users />} label="Assignees">
            <div className="space-y-1.5">
              {card.assignees.map((id) => {
                const m = memberMap.get(id);
                return m ? (
                  <div key={id} className="flex items-center gap-2 text-[13px]">
                    <Avatar name={m.name} color={m.color} size={22} /> {m.name}
                  </div>
                ) : null;
              })}
              {canEdit && <AssigneePicker cardId={cardId} selected={card.assignees} members={members.data?.members ?? []} />}
              {!canEdit && card.assignees.length === 0 && <span className="text-xs text-muted">Nobody</span>}
            </div>
          </SideField>
          <SideField icon={<CalendarDays />} label="Due date">
            {canEdit ? (
              <div className="flex items-center gap-1">
                <Input
                  type="date"
                  aria-label="Due date"
                  className="h-8 text-[13px]"
                  value={card.dueDate ?? ''}
                  onChange={(e) => updateCard(doc, cardId, { dueDate: e.target.value || null })}
                />
                {card.dueDate && (
                  <button type="button" aria-label="Clear due date" className="rounded-md p-1 text-muted hover:bg-ink/6" onClick={() => updateCard(doc, cardId, { dueDate: null })}>
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <span className="text-[13px]">{card.dueDate ? formatDue(card.dueDate).label : 'None'}</span>
            )}
          </SideField>
          <div className="space-y-1 border-t border-line pt-4 text-[11.5px] text-muted">
            <p>Created {card.createdAt ? timeAgo(card.createdAt) : ''}{creator ? ` by ${creator.name}` : ''}</p>
            <p>Synced live with everyone on this board.</p>
          </div>
          {canEdit && (
            <Button
              variant="ghost"
              size="sm"
              className="w-full justify-start text-danger hover:bg-danger/8 hover:text-danger"
              onClick={() => {
                deleteCard(doc, cardId);
                onClose();
                toast('Card deleted', { action: { label: 'Undo', onClick: () => session.undo.undo() } });
              }}
            >
              <Trash2 className="size-4" /> Delete card
            </Button>
          )}
        </aside>
      </div>
    </>
  );
}

function SideField({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div>
      <h3 className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted [&_svg]:size-3.5">
        {icon}
        {label}
      </h3>
      {children}
    </div>
  );
}

function ChecklistRow({ cardId, item, canEdit }: { cardId: string; item: { id: string; text: string; done: boolean }; canEdit: boolean }) {
  const { session } = useBoard();
  const [text, setText] = useState(item.text);
  useEffect(() => setText(item.text), [item.text]);
  return (
    <li className="group flex items-center gap-2 rounded-lg px-1 py-0.5 hover:bg-ink/3">
      <button
        type="button"
        role="checkbox"
        aria-checked={item.done}
        aria-label={item.text}
        disabled={!canEdit}
        onClick={() => updateChecklistItem(session.doc, cardId, item.id, { done: !item.done })}
        className={cn('grid size-[18px] shrink-0 place-items-center rounded-[5px] border transition', item.done ? 'border-success bg-success text-white' : 'border-line-strong bg-paper')}
      >
        {item.done && <Check className="size-3" strokeWidth={3} />}
      </button>
      <input
        aria-label="Checklist item"
        readOnly={!canEdit}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => text.trim() && text !== item.text && updateChecklistItem(session.doc, cardId, item.id, { text: text.trim() })}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        className={cn('min-w-0 flex-1 rounded bg-transparent px-1 py-0.5 text-[13.5px] focus:bg-paper focus:outline-none', item.done && 'text-muted line-through')}
      />
      {canEdit && (
        <button type="button" aria-label="Remove item" onClick={() => removeChecklistItem(session.doc, cardId, item.id)} className="rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100 focus:opacity-100">
          <X className="size-3.5" />
        </button>
      )}
    </li>
  );
}

function AddChecklistItem({ cardId }: { cardId: string }) {
  const { session } = useBoard();
  const [text, setText] = useState('');
  return (
    <form
      className="mt-1.5 flex items-center gap-2 px-1"
      onSubmit={(e) => {
        e.preventDefault();
        if (!text.trim()) return;
        addChecklistItem(session.doc, cardId, text.trim());
        setText('');
      }}
    >
      <CheckSquare className="size-[18px] text-line-strong" />
      <input aria-label="Add checklist item" placeholder="Add an item…" value={text} onChange={(e) => setText(e.target.value)} className="min-w-0 flex-1 bg-transparent py-1 text-[13.5px] placeholder:text-muted/70 focus:outline-none" />
    </form>
  );
}

function LabelPicker({ cardId, selected }: { cardId: string; selected: string[] }) {
  const { session } = useBoard();
  const labels = useDocSelector(session.doc, getLabels, []);
  const [name, setName] = useState('');
  const [color, setColor] = useState<string>(LABEL_COLORS[0]);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" aria-label="Edit labels" className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-[11px] font-medium text-muted hover:text-ink">
          <Plus className="size-3" /> Label
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-64">
        <ul className="max-h-56 space-y-0.5 overflow-y-auto">
          {labels.map((l) => (
            <li key={l.id} className="group flex items-center">
              <button type="button" onClick={() => toggleCardLabel(session.doc, cardId, l.id)} className="flex flex-1 items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-ink/5">
                <span className="size-3 rounded-full" style={{ background: l.color }} />
                <span className="flex-1">{l.name}</span>
                {selected.includes(l.id) && <Check className="size-3.5 text-thread" />}
              </button>
              <button type="button" aria-label={`Delete label ${l.name}`} onClick={() => deleteLabel(session.doc, l.id)} className="rounded p-1 text-muted opacity-0 hover:text-danger group-hover:opacity-100">
                <Trash2 className="size-3" />
              </button>
            </li>
          ))}
        </ul>
        <form
          className="mt-2 space-y-2 border-t border-line pt-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            const id = upsertLabel(session.doc, { name: name.trim(), color });
            toggleCardLabel(session.doc, cardId, id, true);
            setName('');
          }}
        >
          <Input className="h-8 text-[13px]" placeholder="New label" aria-label="New label name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="flex gap-1.5">
            {LABEL_COLORS.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} onClick={() => setColor(c)} className={cn('size-5 rounded-full ring-offset-1', color === c && 'ring-2 ring-ink')} style={{ background: c }} />
            ))}
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function AssigneePicker({ cardId, selected, members }: { cardId: string; selected: string[]; members: Member[] }) {
  const { session } = useBoard();
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="inline-flex items-center gap-1 rounded-md border border-dashed border-line-strong px-1.5 py-0.5 text-[11px] font-medium text-muted hover:text-ink">
          <Plus className="size-3" /> Assign
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-60">
        {members.map((m) => (
          <button key={m.userId} type="button" onClick={() => toggleCardAssignee(session.doc, cardId, m.userId)} className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] hover:bg-ink/5">
            <Avatar name={m.name} color={m.color} size={22} />
            <span className="flex-1">{m.name}</span>
            {selected.includes(m.userId) && <Check className="size-3.5 text-thread" />}
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}

function CommentBody({ body }: { body: string }) {
  const parts = body.split(/(@[a-z0-9][a-z0-9_.-]{1,31})/gi);
  return (
    <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-ink-soft">
      {parts.map((p, i) =>
        p.startsWith('@') ? (
          <span key={i} className="rounded bg-thread-soft px-1 font-medium text-thread-deep">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </p>
  );
}

function Comments({ cardId, cardTitle, commentCount, members }: { cardId: string; cardTitle: string; commentCount: number; members: Member[] }) {
  const { boardId, canEdit } = useBoard();
  const me = useCurrentUser();
  const qc = useQueryClient();
  const key = qk.comments(boardId, cardId);
  const comments = useQuery({ queryKey: key, queryFn: () => api.comments(boardId, cardId) });
  // The server bumps commentCount in the CRDT; refetch when it changes.
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: key });
  }, [commentCount]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteComment(boardId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: key }),
  });
  const canDelete = (c: Comment) => c.author.id === me.id;

  return (
    <section>
      <h3 className="mb-3 text-[13px] font-semibold text-ink-soft">
        Comments {comments.data && comments.data.comments.length > 0 && <span className="text-muted">· {comments.data.comments.length}</span>}
      </h3>
      <ul className="space-y-4">
        {comments.data?.comments.map((c) => (
          <li key={c.id} className="group flex gap-3">
            <Avatar name={c.author.name} color={c.author.color} size={28} />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="text-[13px] font-semibold">{c.author.name}</span>
                <span className="text-[11px] text-muted">{timeAgo(c.createdAt)}</span>
                {canDelete(c) && (
                  <button type="button" className="ml-auto text-[11px] text-muted opacity-0 hover:text-danger group-hover:opacity-100" onClick={() => remove.mutate(c.id)}>
                    Delete
                  </button>
                )}
              </div>
              <CommentBody body={c.body} />
            </div>
          </li>
        ))}
      </ul>
      {canEdit ? (
        <CommentComposer cardId={cardId} cardTitle={cardTitle} members={members} />
      ) : (
        <p className="mt-3 text-xs text-muted">Viewers can read comments but not post them.</p>
      )}
    </section>
  );
}

function CommentComposer({ cardId, cardTitle, members }: { cardId: string; cardTitle: string; members: Member[] }) {
  const { boardId } = useBoard();
  const me = useCurrentUser();
  const qc = useQueryClient();
  const [body, setBody] = useState('');
  const [mention, setMention] = useState<{ query: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLTextAreaElement>(null);
  const post = useMutation({
    mutationFn: () => api.addComment(boardId, cardId, body.trim()),
    onSuccess: () => {
      setBody('');
      void qc.invalidateQueries({ queryKey: qk.comments(boardId, cardId) });
    },
    onError: (e) => toast.error(e.message),
  });
  const matches = mention ? members.filter((m) => m.userId !== me.id && (m.handle.startsWith(mention.query.toLowerCase()) || m.name.toLowerCase().includes(mention.query.toLowerCase()))).slice(0, 5) : [];

  const detect = (value: string, caret: number) => {
    const m = /(^|\s)@([a-z0-9_.-]*)$/i.exec(value.slice(0, caret));
    setMention(m ? { query: m[2]!, start: caret - m[2]!.length - 1 } : null);
    setActive(0);
  };
  const insert = (m: Member) => {
    if (!mention) return;
    const caret = ref.current?.selectionStart ?? body.length;
    const next = `${body.slice(0, mention.start)}@${m.handle} ${body.slice(caret)}`;
    setBody(next);
    setMention(null);
    requestAnimationFrame(() => {
      const pos = mention.start + m.handle.length + 2;
      ref.current?.setSelectionRange(pos, pos);
      ref.current?.focus();
    });
  };

  return (
    <form
      className="relative mt-4 flex gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (body.trim()) post.mutate();
      }}
    >
      <Avatar name={me.name} color={me.color} size={28} />
      <div className="flex-1">
        <Textarea
          ref={ref}
          rows={2}
          value={body}
          aria-label={`Comment on ${cardTitle}`}
          placeholder="Write a comment… use @ to mention"
          onChange={(e) => {
            setBody(e.target.value);
            detect(e.target.value, e.target.selectionStart);
          }}
          onKeyDown={(e) => {
            if (mention && matches.length) {
              if (e.key === 'ArrowDown') return e.preventDefault(), setActive((a) => (a + 1) % matches.length);
              if (e.key === 'ArrowUp') return e.preventDefault(), setActive((a) => (a - 1 + matches.length) % matches.length);
              if (e.key === 'Enter' || e.key === 'Tab') return e.preventDefault(), insert(matches[active]!);
              if (e.key === 'Escape') return e.stopPropagation(), setMention(null);
            }
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && body.trim()) post.mutate();
          }}
        />
        {mention && matches.length > 0 && (
          <ul role="listbox" className="absolute bottom-full left-10 z-10 mb-1 w-64 rounded-xl border border-line bg-paper p-1 shadow-lift">
            {matches.map((m, i) => (
              <li key={m.userId} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    insert(m);
                  }}
                  className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px]', i === active && 'bg-ink/5')}
                >
                  <Avatar name={m.name} color={m.color} size={20} />
                  <span className="font-medium">{m.name}</span>
                  <span className="text-muted">@{m.handle}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[11px] text-muted">⌘↵ to send · mentions notify people instantly</span>
          <Button type="submit" size="sm" variant="primary" loading={post.isPending} disabled={!body.trim()}>
            Comment
          </Button>
        </div>
      </div>
    </form>
  );
}
