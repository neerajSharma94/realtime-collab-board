import { ROLES, type Role, canManage } from '@corkloom/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { Avatar } from '../../components/ui/Avatar';
import { RoleBadge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Dialog } from '../../components/ui/Dialog';
import { Input, inputClass } from '../../components/ui/Input';
import { cn } from '../../components/ui/cn';
import { api, qk } from '../../lib/api';
import { useCurrentUser } from '../../lib/auth';

const ROLE_HELP: Record<Role, string> = {
  owner: 'Manage members and delete boards',
  editor: 'Edit boards, comment, restore versions',
  viewer: 'Read-only, live updates',
};

export function MembersDialog({ open, onOpenChange, workspaceId, myRole }: { open: boolean; onOpenChange: (o: boolean) => void; workspaceId: string; myRole: Role }) {
  const me = useCurrentUser();
  const qc = useQueryClient();
  const members = useQuery({ queryKey: qk.members(workspaceId), queryFn: () => api.members(workspaceId), enabled: open });
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const manage = canManage(myRole);
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: qk.members(workspaceId) });
    void qc.invalidateQueries({ queryKey: qk.workspaces });
  };
  const add = useMutation({
    mutationFn: () => api.addMember(workspaceId, email.trim(), role),
    onSuccess: () => {
      setEmail('');
      refresh();
      toast.success('Member added');
    },
    onError: (e) => toast.error(e.message),
  });
  const update = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: Role }) => api.updateMember(workspaceId, userId, role),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });
  const remove = useMutation({
    mutationFn: (userId: string) => api.removeMember(workspaceId, userId),
    onSuccess: refresh,
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange} title="Share workspace" description="Roles apply to every board in this workspace and are enforced on the server.">
      <div className="space-y-5 px-6 pb-6 pt-4">
        {manage && (
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim()) add.mutate();
            }}
          >
            <Input type="email" placeholder="teammate@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
            <select className={cn(inputClass, 'h-10 w-28')} value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Role">
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {r[0]!.toUpperCase() + r.slice(1)}
                </option>
              ))}
            </select>
            <Button type="submit" variant="primary" className="h-10" loading={add.isPending} disabled={!email.trim()}>
              Invite
            </Button>
          </form>
        )}
        <ul className="divide-y divide-line rounded-xl border border-line">
          {members.data?.members.map((m) => (
            <li key={m.userId} className="flex items-center gap-3 px-3 py-2.5">
              <Avatar name={m.name} color={m.color} size={32} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">
                  {m.name} {m.userId === me.id && <span className="text-muted">(you)</span>}
                </div>
                <div className="truncate text-xs text-muted">
                  @{m.handle} · {m.email}
                </div>
              </div>
              {manage && m.userId !== me.id ? (
                <>
                  <select
                    aria-label={`Role for ${m.name}`}
                    className={cn(inputClass, 'h-8 w-24 text-[13px]')}
                    value={m.role}
                    onChange={(e) => update.mutate({ userId: m.userId, role: e.target.value as Role })}
                  >
                    {ROLES.map((r) => (
                      <option key={r} value={r}>
                        {r[0]!.toUpperCase() + r.slice(1)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-danger/8 hover:text-danger" aria-label={`Remove ${m.name}`} onClick={() => remove.mutate(m.userId)}>
                    <Trash2 className="size-4" />
                  </button>
                </>
              ) : (
                <RoleBadge role={m.role} />
              )}
            </li>
          ))}
        </ul>
        <dl className="grid gap-1.5 text-xs text-muted">
          {ROLES.map((r) => (
            <div key={r} className="flex gap-2">
              <dt className="w-14 font-semibold capitalize text-ink-soft">{r}</dt>
              <dd>{ROLE_HELP[r]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Dialog>
  );
}
