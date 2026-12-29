import { IconButton } from '../../components/ui/IconButton';
import { cn } from '../../components/ui/cn';
import { TOOLS, type Tool } from './tools';

export function Toolbar({ tool, onTool, canEdit }: { tool: Tool; onTool: (t: Tool) => void; canEdit: boolean }) {
  const tools = TOOLS.filter((t) => canEdit || !t.edit);
  return (
    <div
      role="toolbar"
      aria-label="Whiteboard tools"
      aria-orientation="vertical"
      className="absolute left-3 top-1/2 z-10 flex -translate-y-1/2 flex-col gap-0.5 rounded-2xl border border-line bg-paper/95 p-1.5 shadow-lift backdrop-blur max-sm:top-auto max-sm:bottom-3 max-sm:left-1/2 max-sm:-translate-x-1/2 max-sm:translate-y-0 max-sm:flex-row max-sm:overflow-x-auto max-sm:max-w-[calc(100vw-24px)]"
    >
      {tools.map((t, i) => (
        <div key={t.id} className={cn(i === 2 && 'mt-1 border-t border-line pt-1 max-sm:mt-0 max-sm:ml-1 max-sm:border-t-0 max-sm:border-l max-sm:pt-0 max-sm:pl-1')}>
          <IconButton label={t.label} shortcut={t.key} active={tool === t.id} onClick={() => onTool(t.id)} tooltipSide="right" data-tool={t.id}>
            <t.icon />
          </IconButton>
        </div>
      ))}
    </div>
  );
}
