import {
  type CardData,
  type ColumnData,
  type LabelData,
  LABEL_COLORS,
  type Member,
  addCard,
  addColumn,
  deleteColumn,
  getCardsByColumn,
  getColumns,
  getLabels,
  moveCard,
  moveColumn,
  updateColumn,
} from '@corkloom/shared';
import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  type DragOverEvent,
  DragOverlay,
  type DragStartEvent,
  KeyboardSensor,
  PointerSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, CalendarDays, CheckSquare, MessageSquare, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import { memo, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { AvatarStack } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from '../../components/ui/Menu';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { type RemotePeer, useBoard, useDocSelector, useRemotePeers } from '../../lib/collab/hooks';
import { formatDue } from '../../lib/time';

type Items = Record<string, string[]>;

interface KanbanData {
  columns: ColumnData[];
  byColumn: Map<string, CardData[]>;
  labels: LabelData[];
}

const EMPTY: KanbanData = { columns: [], byColumn: new Map(), labels: [] };

export function useBoardMembers(boardId: string) {
  return useQuery({ queryKey: qk.boardMembers(boardId), queryFn: () => api.boardMembers(boardId), staleTime: 60_000 });
}

export function KanbanView() {
  const { session, canEdit, boardId } = useBoard();
  const doc = session.doc;
  const data = useDocSelector(doc, (d) => ({ columns: getColumns(d), byColumn: getCardsByColumn(d), labels: getLabels(d) }), EMPTY);
  const peers = useRemotePeers(session.awareness);
  const members = useBoardMembers(boardId);
  const memberMap = useMemo(() => new Map((members.data?.members ?? []).map((m) => [m.userId, m])), [members.data]);
  const labelMap = useMemo(() => new Map(data.labels.map((l) => [l.id, l])), [data.labels]);
  const cardMap = useMemo(() => new Map([...data.byColumn.values()].flat().map((c) => [c.id, c])), [data.byColumn]);

  const [drag, setDrag] = useState<{ activeId: string; items: Items } | null>(null);
  const docItems = useMemo<Items>(() => Object.fromEntries(data.columns.map((c) => [c.id, (data.byColumn.get(c.id) ?? []).map((card) => card.id)])), [data]);
  const items = drag?.items ?? docItems;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, keyboardCodes: { start: ['Space'], cancel: ['Escape'], end: ['Space', 'Enter'] } }),
  );

  const findColumn = (id: string, src: Items): string | undefined => (id in src ? id : Object.keys(src).find((col) => src[col]!.includes(id)));
  const columnTitle = (id: string | undefined) => data.columns.find((c) => c.id === id)?.title ?? 'a column';
  const cardTitle = (id: string | number) => cardMap.get(String(id))?.title ?? 'card';

  const announcements: Announcements = {
    onDragStart: ({ active }) => `Picked up card ${cardTitle(active.id)}. Use arrow keys to move, space to drop, escape to cancel.`,
    onDragOver: ({ active, over }) => (over ? `Card ${cardTitle(active.id)} is over ${columnTitle(findColumn(String(over.id), items))}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `Dropped card ${cardTitle(active.id)} in ${columnTitle(findColumn(String(over.id), items))}.` : `Dropped card ${cardTitle(active.id)}.`),
    onDragCancel: ({ active }) => `Cancelled moving card ${cardTitle(active.id)}.`,
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    setDrag({ activeId: String(active.id), items: structuredClone(docItems) });
    session.setPresence({ draggingCardId: String(active.id) });
  };

  const onDragOver = ({ active, over }: DragOverEvent) => {
    if (!over || !drag) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    const from = findColumn(activeId, drag.items);
    const to = findColumn(overId, drag.items);
    if (!from || !to || from === to) return;
    setDrag((d) => {
      if (!d) return d;
      const next = { ...d.items, [from]: d.items[from]!.filter((id) => id !== activeId) };
      const target = [...d.items[to]!.filter((id) => id !== activeId)];
      const overIndex = target.indexOf(overId);
      target.splice(overIndex >= 0 ? overIndex : target.length, 0, activeId);
      next[to] = target;
      return { ...d, items: next };
    });
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    session.setPresence({ draggingCardId: null });
    const current = drag?.items;
    setDrag(null);
    if (!over || !current || !canEdit) return;
    const activeId = String(active.id);
    const to = findColumn(String(over.id), current);
    if (!to || !cardMap.has(activeId)) return;
    const overId = String(over.id);
    let list = [...current[to]!];
    if (!list.includes(activeId)) {
      const at = list.indexOf(overId);
      list.splice(at >= 0 ? at : list.length, 0, activeId);
    }
    const oldIndex = list.indexOf(activeId);
    const overIndex = list.indexOf(overId);
    if (overIndex >= 0) list = arrayMove(list, oldIndex, overIndex);
    const index = list.indexOf(activeId);
    moveCard(doc, activeId, to, index);
  };

  const activeCard = drag ? cardMap.get(drag.activeId) : undefined;

  return (
    <div className="h-full overflow-x-auto overflow-y-hidden scroll-thin">
      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setDrag(null);
          session.setPresence({ draggingCardId: null });
        }}
        accessibility={{ announcements, screenReaderInstructions: { draggable: 'To pick up a card, press space. Use the arrow keys to move it between and within columns. Press space again to drop, or escape to cancel. Press enter to open the card.' } }}
      >
        <div className="flex h-full items-start gap-4 p-4 sm:p-6" data-testid="kanban">
          {data.columns.map((col, i) => (
            <Column
              key={col.id}
              column={col}
              index={i}
              total={data.columns.length}
              cardIds={items[col.id] ?? []}
              cardMap={cardMap}
              labelMap={labelMap}
              memberMap={memberMap}
              peers={peers}
              canEdit={canEdit}
            />
          ))}
          {canEdit && <AddColumn />}
          {data.columns.length === 0 && !canEdit && <p className="p-6 text-sm text-muted">This board has no columns yet.</p>}
        </div>
        <DragOverlay dropAnimation={{ duration: 160, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' }}>
          {activeCard && <CardTileView card={activeCard} labelMap={labelMap} memberMap={memberMap} peers={[]} overlay />}
        </DragOverlay>
      </DndContext>
    </div>
  );
}

function Column({
  column,
  index,
  total,
  cardIds,
  cardMap,
  labelMap,
  memberMap,
  peers,
  canEdit,
}: {
  column: ColumnData;
  index: number;
  total: number;
  cardIds: string[];
  cardMap: Map<string, CardData>;
  labelMap: Map<string, LabelData>;
  memberMap: Map<string, Member>;
  peers: RemotePeer[];
  canEdit: boolean;
}) {
  const { session } = useBoard();
  const { setNodeRef, isOver } = useDroppable({ id: column.id });
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(column.title);
  const commit = () => {
    setEditing(false);
    if (title.trim() && title.trim() !== column.title) updateColumn(session.doc, column.id, { title: title.trim() });
    else setTitle(column.title);
  };

  return (
    <section
      aria-label={`${column.title} column`}
      data-testid="column"
      className={cn('flex max-h-full w-[290px] shrink-0 flex-col rounded-panel bg-linen-deep/70 ring-1 ring-line/70 transition', isOver && 'ring-2 ring-thread/40')}
    >
      <header className="flex items-center gap-2 px-3 pt-3">
        <span className="size-2.5 shrink-0 rounded-full" style={{ background: column.color }} />
        {editing ? (
          <input
            autoFocus
            aria-label="Column name"
            className="min-w-0 flex-1 rounded-md border border-thread bg-paper px-1.5 py-0.5 text-sm font-semibold focus:outline-none"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') {
                setTitle(column.title);
                setEditing(false);
              }
            }}
          />
        ) : (
          <h2 className="min-w-0 flex-1 truncate font-display text-[14px] font-semibold text-ink" onDoubleClick={() => canEdit && setEditing(true)}>
            {column.title}
          </h2>
        )}
        <span className="rounded-md bg-paper/80 px-1.5 text-[11px] font-semibold tabular-nums text-muted">{cardIds.length}</span>
        {canEdit && (
          <Menu>
            <MenuTrigger asChild>
              <button type="button" aria-label={`${column.title} column actions`} className="rounded-md p-1 text-muted hover:bg-ink/6 hover:text-ink">
                <MoreHorizontal className="size-4" />
              </button>
            </MenuTrigger>
            <MenuContent>
              <MenuItem icon={<Pencil />} onSelect={() => setEditing(true)}>
                Rename
              </MenuItem>
              <MenuItem icon={<ArrowLeft />} disabled={index === 0} onSelect={() => moveColumn(session.doc, column.id, index - 1)}>
                Move left
              </MenuItem>
              <MenuItem icon={<ArrowRight />} disabled={index === total - 1} onSelect={() => moveColumn(session.doc, column.id, index + 1)}>
                Move right
              </MenuItem>
              <div className="flex gap-1.5 px-2.5 py-2">
                {LABEL_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={`Colour ${c}`}
                    onClick={() => updateColumn(session.doc, column.id, { color: c })}
                    className={cn('size-5 rounded-full ring-offset-2 ring-offset-paper', column.color === c && 'ring-2 ring-ink')}
                    style={{ background: c }}
                  />
                ))}
              </div>
              <MenuSeparator />
              <MenuItem
                icon={<Trash2 />}
                danger
                onSelect={() => {
                  if (cardIds.length === 0 || confirm(`Delete “${column.title}” and its ${cardIds.length} card(s)?`)) deleteColumn(session.doc, column.id);
                }}
              >
                Delete column
              </MenuItem>
            </MenuContent>
          </Menu>
        )}
      </header>
      <div ref={setNodeRef} className="min-h-12 flex-1 space-y-2 overflow-y-auto px-2 pt-2.5 pb-2 scroll-thin">
        <SortableContext id={column.id} items={cardIds} strategy={verticalListSortingStrategy}>
          {cardIds.map((id) => {
            const card = cardMap.get(id);
            return card ? <SortableCard key={id} card={card} labelMap={labelMap} memberMap={memberMap} peers={peers} disabled={!canEdit} /> : null;
          })}
        </SortableContext>
        {cardIds.length === 0 && <div className="rounded-card border border-dashed border-line-strong/70 py-6 text-center text-xs text-muted">No cards</div>}
      </div>
      {canEdit && <AddCard columnId={column.id} />}
    </section>
  );
}

function SortableCard(props: { card: CardData; labelMap: Map<string, LabelData>; memberMap: Map<string, Member>; peers: RemotePeer[]; disabled: boolean }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.card.id, disabled: props.disabled });
  const [, setParams] = useSearchParams();
  const open = () =>
    setParams(
      (p) => {
        p.set('card', props.card.id);
        return p;
      },
      { replace: false },
    );
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-roledescription="draggable card"
      aria-label={props.card.title}
      data-testid="card"
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          open();
          return;
        }
        listeners?.onKeyDown?.(e);
      }}
      className={cn('rounded-card focus-visible:outline-2 focus-visible:outline-thread', isDragging && 'opacity-35')}
    >
      <CardTileView {...props} />
    </div>
  );
}

const CardTileView = memo(function CardTileView({
  card,
  labelMap,
  memberMap,
  peers,
  overlay,
}: {
  card: CardData;
  labelMap: Map<string, LabelData>;
  memberMap: Map<string, Member>;
  peers: RemotePeer[];
  overlay?: boolean;
}) {
  const viewers = peers.filter((p) => p.state.cardId === card.id || p.state.draggingCardId === card.id);
  const highlight = viewers[0]?.state.user.color;
  const done = card.checklist.filter((i) => i.done).length;
  const due = card.dueDate ? formatDue(card.dueDate) : null;
  const assignees = card.assignees.map((id) => memberMap.get(id)).filter((m): m is Member => !!m);
  return (
    <article
      className={cn(
        'group relative cursor-pointer select-none rounded-card border border-line bg-paper p-3 shadow-card transition-shadow hover:border-line-strong hover:shadow-lift',
        overlay && 'rotate-[1.5deg] cursor-grabbing shadow-pop',
      )}
      style={highlight ? { boxShadow: `0 0 0 2px ${highlight}` } : undefined}
    >
      {viewers.length > 0 && (
        <span className="absolute -top-2.5 right-2 flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold text-white" style={{ background: highlight }}>
          {viewers[0]!.state.user.name.split(' ')[0]}
          {viewers[0]!.state.draggingCardId === card.id ? ' is moving' : ' is here'}
        </span>
      )}
      {card.labels.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1">
          {card.labels.map((id) => {
            const l = labelMap.get(id);
            return l ? (
              <span key={id} className="rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold" style={{ background: `${l.color}1f`, color: l.color }}>
                {l.name}
              </span>
            ) : null;
          })}
        </div>
      )}
      <h3 className="text-[13.5px] font-medium leading-snug text-ink">{card.title || <span className="text-muted">Untitled</span>}</h3>
      {(due || card.checklist.length > 0 || card.commentCount > 0 || assignees.length > 0 || card.description) && (
        <div className="mt-2.5 flex items-center gap-2.5 text-[11.5px] text-muted">
          {due && (
            <span
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 font-medium',
                due.tone === 'overdue' ? 'bg-danger/10 text-danger' : due.tone === 'soon' ? 'bg-warn/15 text-[#8a6400]' : 'bg-ink/5',
              )}
            >
              <CalendarDays className="size-3" /> {due.label}
            </span>
          )}
          {card.checklist.length > 0 && (
            <span className={cn('inline-flex items-center gap-1', done === card.checklist.length && 'font-semibold text-success')}>
              <CheckSquare className="size-3" /> {done}/{card.checklist.length}
            </span>
          )}
          {card.commentCount > 0 && (
            <span className="inline-flex items-center gap-1" aria-label={`${card.commentCount} comments`}>
              <MessageSquare className="size-3" /> {card.commentCount}
            </span>
          )}
          <span className="ml-auto">{assignees.length > 0 && <AvatarStack people={assignees.map((a) => ({ id: a.userId, name: a.name, color: a.color }))} size={22} max={3} />}</span>
        </div>
      )}
    </article>
  );
});

function AddCard({ columnId }: { columnId: string }) {
  const { session, me } = useBoard();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    if (!title.trim()) return;
    addCard(session.doc, { columnId, title: title.trim(), createdBy: me.id });
    setTitle('');
    ref.current?.focus();
  };
  if (!open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className="m-2 mt-0 flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] font-medium text-muted hover:bg-paper/70 hover:text-ink">
        <Plus className="size-4" /> Add card
      </button>
    );
  }
  return (
    <div className="space-y-2 p-2 pt-0">
      <textarea
        ref={ref}
        autoFocus
        rows={2}
        aria-label="New card title"
        placeholder="What needs doing?"
        className="w-full resize-none rounded-card border border-thread bg-paper p-2.5 text-[13.5px] shadow-card focus:outline-none"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            submit();
          }
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <div className="flex items-center gap-1.5">
        <Button size="sm" variant="primary" onClick={submit}>
          Add card
        </Button>
        <button type="button" aria-label="Cancel" onClick={() => setOpen(false)} className="rounded-md p-1.5 text-muted hover:bg-ink/6">
          <X className="size-4" />
        </button>
      </div>
    </div>
  );
}

function AddColumn() {
  const { session } = useBoard();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const submit = () => {
    if (!title.trim()) return;
    addColumn(session.doc, { title: title.trim(), color: LABEL_COLORS[Math.floor(Math.random() * LABEL_COLORS.length)] });
    setTitle('');
  };
  return open ? (
    <div className="w-[290px] shrink-0 space-y-2 rounded-panel bg-linen-deep/70 p-3 ring-1 ring-line/70">
      <input
        autoFocus
        aria-label="New column name"
        placeholder="Column name"
        className="h-9 w-full rounded-lg border border-thread bg-paper px-2.5 text-sm focus:outline-none"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') setOpen(false);
        }}
      />
      <div className="flex gap-1.5">
        <Button size="sm" variant="primary" onClick={submit}>
          Add column
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  ) : (
    <button
      type="button"
      onClick={() => setOpen(true)}
      className="flex h-11 w-[290px] shrink-0 items-center gap-2 rounded-panel border border-dashed border-line-strong px-4 text-sm font-medium text-muted hover:border-thread/50 hover:bg-paper/50 hover:text-ink"
    >
      <Plus className="size-4" /> Add column
    </button>
  );
}

