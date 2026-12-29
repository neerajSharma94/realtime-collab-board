import type { TemplateId } from '@corkloom/shared';

const COLS: Record<TemplateId, number> = { blank: 3, sprint: 5, retro: 3, roadmap: 4 };

/** Tiny illustrative thumbnail of a board template. */
export function TemplatePreview({ id }: { id: TemplateId }) {
  const n = COLS[id];
  const w = 200;
  const colW = (w - 16 - (n - 1) * 6) / n;
  const cards = [3, 2, 1, 2, 1];
  return (
    <svg viewBox="0 0 200 110" className="h-full w-full" aria-hidden>
      <rect width="200" height="110" fill="#FBF8F3" />
      {Array.from({ length: n }, (_, i) => {
        const x = 8 + i * (colW + 6);
        return (
          <g key={i}>
            <rect x={x} y={10} width={colW} height={id === 'retro' || id === 'roadmap' ? 56 : 90} rx={5} fill="#EFE8DC" />
            <rect x={x + 4} y={14} width={colW * 0.5} height={4} rx={2} fill={['#6B7280', '#1C7ED6', '#E0A100', '#7B5CD6', '#2F9E44'][i]} />
            {Array.from({ length: id === 'blank' ? 1 : Math.min(cards[i] ?? 1, id === 'retro' || id === 'roadmap' ? 2 : 4) }, (_, j) => (
              <rect key={j} x={x + 4} y={23 + j * 15} width={colW - 8} height={11} rx={3} fill="#FFFDF9" stroke="#E7DFD2" strokeWidth={0.6} />
            ))}
          </g>
        );
      })}
      {id === 'retro' &&
        ['#FFE58F', '#FFC9A8', '#C3F0CA'].map((c, i) => <rect key={c} x={30 + i * 50} y={74} width={36} height={28} fill={c} transform={`rotate(${i - 1} ${48 + i * 50} 88)`} />)}
      {id === 'roadmap' && (
        <g>
          <rect x={30} y={78} width={50} height={22} rx={4} fill="#B8E1FF" />
          <rect x={120} y={78} width={50} height={22} rx={4} fill="#C3F0CA" />
          <path d="M82 89h34" stroke="#1E1B2E" strokeWidth={1.4} markerEnd="url(#ah)" />
          <defs>
            <marker id="ah" viewBox="0 0 6 6" refX="5" refY="3" markerWidth="5" markerHeight="5" orient="auto">
              <path d="M0 0L6 3L0 6z" fill="#1E1B2E" />
            </marker>
          </defs>
        </g>
      )}
    </svg>
  );
}
