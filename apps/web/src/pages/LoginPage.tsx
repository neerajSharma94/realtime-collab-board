import { loginInput } from '@corkloom/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Avatar } from '../components/ui/Avatar';
import { Button } from '../components/ui/Button';
import { Field, Input } from '../components/ui/Input';
import { api, qk } from '../lib/api';
import { AuthLayout } from './AuthLayout';

const DEMO = [
  { name: 'Ava Lindqvist', email: 'ava@example.com', role: 'Owner', color: '#E0A100' },
  { name: 'Leo Okafor', email: 'leo@example.com', role: 'Editor', color: '#0F8B8D' },
  { name: 'Sam Rivera', email: 'sam@example.com', role: 'Viewer', color: '#7B5CD6' },
];
export const DEMO_PASSWORD = 'corkloom-demo';

export function LoginPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const login = useMutation({
    mutationFn: (input: { email: string; password: string }) => api.login(input),
    onSuccess: ({ user }) => {
      qc.setQueryData(qk.me, user);
      const next = params.get('next');
      navigate(next?.startsWith('/') ? next : '/', { replace: true });
    },
    onError: (e) => setError(e.message),
  });

  const submit = (input: { email: string; password: string }) => {
    setError(null);
    const parsed = loginInput.safeParse(input);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Invalid input');
    login.mutate(input);
  };

  return (
    <AuthLayout>
      <h2 className="font-display text-[28px] font-bold tracking-tight">Welcome back</h2>
      <p className="mt-1 text-sm text-muted">Sign in to your boards.</p>
      <form
        className="mt-7 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          submit({ email, password });
        }}
      >
        <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />}</Field>
        <Field label="Password">
          {(id) => <Input id={id} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />}
        </Field>
        {error && (
          <p role="alert" className="rounded-lg bg-danger/8 px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={login.isPending}>
          Sign in <ArrowRight className="size-4" />
        </Button>
      </form>
      <div className="mt-8">
        <div className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-wider text-muted">
          <span className="h-px flex-1 bg-line" /> Try a demo account <span className="h-px flex-1 bg-line" />
        </div>
        <div className="mt-3 grid gap-2">
          {DEMO.map((d) => (
            <button
              key={d.email}
              type="button"
              onClick={() => {
                setEmail(d.email);
                setPassword(DEMO_PASSWORD);
                submit({ email: d.email, password: DEMO_PASSWORD });
              }}
              className="flex items-center gap-3 rounded-xl border border-line bg-paper px-3 py-2 text-left shadow-card transition hover:border-thread/50 hover:bg-white"
            >
              <Avatar name={d.name} color={d.color} size={30} />
              <span className="flex-1">
                <span className="block text-[13px] font-semibold">{d.name}</span>
                <span className="block text-[11.5px] text-muted">{d.email}</span>
              </span>
              <span className="text-[11px] font-semibold text-muted">{d.role}</span>
            </button>
          ))}
        </div>
      </div>
      <p className="mt-8 text-center text-sm text-muted">
        New here?{' '}
        <Link to="/register" className="font-semibold text-thread-deep hover:underline">
          Create an account
        </Link>
      </p>
    </AuthLayout>
  );
}
