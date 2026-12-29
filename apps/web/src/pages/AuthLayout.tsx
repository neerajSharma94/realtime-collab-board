import { Cloud, MousePointer2, Users, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Logo } from '../components/ui/Logo';

const POINTS = [
  { icon: Users, title: 'Multiplayer by default', text: 'Live cursors, presence and follow mode on every board.' },
  { icon: WifiOff, title: 'Works offline', text: 'Keep editing on a plane; changes merge when you land.' },
  { icon: MousePointer2, title: 'Board + canvas', text: 'Plan in columns, sketch on an infinite whiteboard.' },
  { icon: Cloud, title: 'Never lose work', text: 'Per-user undo and restorable version history.' },
];

/** Decorative woven illustration with "live cursors". */
function Loom() {
  return (
    <svg viewBox="0 0 420 260" className="w-full max-w-md" aria-hidden>
      {Array.from({ length: 9 }, (_, i) => (
        <path key={`v${i}`} d={`M${30 + i * 45} 10v240`} stroke="#E8622C" strokeOpacity={0.85 - i * 0.06} strokeWidth="7" strokeLinecap="round" />
      ))}
      {Array.from({ length: 5 }, (_, j) => (
        <g key={`h${j}`}>
          <path d={`M10 ${40 + j * 45}h400`} stroke="#211B2E" strokeWidth="13" strokeLinecap="round" />
          <path d={`M10 ${40 + j * 45}h400`} stroke="#F7F3EC" strokeOpacity={0.9 - j * 0.1} strokeWidth="7" strokeLinecap="round" />
          {Array.from({ length: 9 }, (_, i) =>
            (i + j) % 2 === 0 ? (
              <g key={i}>
                <path d={`M${30 + i * 45} ${30 + j * 45}v20`} stroke="#211B2E" strokeWidth="13" />
                <path d={`M${30 + i * 45} ${29 + j * 45}v22`} stroke="#E8622C" strokeOpacity={0.85 - i * 0.06} strokeWidth="7" />
              </g>
            ) : null,
          )}
        </g>
      ))}
      <g transform="translate(250 150)">
        <path d="M0 0l0 20l5-5l4 9l3-1.5l-4-9l7 0z" fill="#0F8B8D" stroke="#fff" strokeWidth="1.5" />
        <rect x="12" y="20" width="44" height="18" rx="9" fill="#0F8B8D" />
        <text x="34" y="32.5" textAnchor="middle" fontSize="10" fontWeight="600" fill="#fff" fontFamily="Instrument Sans Variable, sans-serif">
          Leo
        </text>
      </g>
      <g transform="translate(110 70)">
        <path d="M0 0l0 20l5-5l4 9l3-1.5l-4-9l7 0z" fill="#7B5CD6" stroke="#fff" strokeWidth="1.5" />
        <rect x="12" y="20" width="44" height="18" rx="9" fill="#7B5CD6" />
        <text x="34" y="32.5" textAnchor="middle" fontSize="10" fontWeight="600" fill="#fff" fontFamily="Instrument Sans Variable, sans-serif">
          Mia
        </text>
      </g>
    </svg>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      <section className="weave-bg relative hidden flex-col justify-between overflow-hidden p-12 text-linen lg:flex">
        <Logo light />
        <div className="space-y-8">
          <Loom />
          <div>
            <h1 className="max-w-md font-display text-[40px] font-bold leading-[1.05] tracking-tight">
              Plan it on the board. <span className="text-thread">Sketch it</span> on the canvas.
            </h1>
            <p className="mt-3 max-w-md text-[15px] text-linen/65">One shared space for your team’s work, synced in real time with conflict-free merging.</p>
          </div>
          <ul className="grid max-w-lg grid-cols-2 gap-x-6 gap-y-4">
            {POINTS.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg bg-white/8 text-thread">
                  <Icon className="size-4" />
                </span>
                <span>
                  <span className="block text-[13.5px] font-semibold">{title}</span>
                  <span className="block text-[12.5px] leading-snug text-linen/55">{text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-linen/35">Open-source portfolio project · MIT licensed</p>
      </section>
      <section className="flex items-center justify-center px-5 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </section>
    </div>
  );
}
