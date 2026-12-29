import { registerInput } from '@corkloom/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Button } from '../components/ui/Button';
import { Field, Input } from '../components/ui/Input';
import { api, qk } from '../lib/api';
import { AuthLayout } from './AuthLayout';

export function RegisterPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [form, setForm] = useState({ name: '', email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const register = useMutation({
    mutationFn: () => api.register(form),
    onSuccess: ({ user }) => {
      qc.setQueryData(qk.me, user);
      navigate('/', { replace: true });
    },
    onError: (e) => setErrors({ form: e.message }),
  });
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <AuthLayout>
      <h2 className="font-display text-[28px] font-bold tracking-tight">Create your account</h2>
      <p className="mt-1 text-sm text-muted">You’ll get a personal workspace to start in.</p>
      <form
        className="mt-7 space-y-4"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          const parsed = registerInput.safeParse(form);
          if (!parsed.success) {
            setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
            return;
          }
          setErrors({});
          register.mutate();
        }}
      >
        <Field label="Full name" error={errors.name}>
          {(id) => <Input id={id} autoComplete="name" value={form.name} onChange={set('name')} />}
        </Field>
        <Field label="Email" error={errors.email}>
          {(id) => <Input id={id} type="email" autoComplete="email" value={form.email} onChange={set('email')} />}
        </Field>
        <Field label="Password" error={errors.password} hint="At least 8 characters. Stored as an Argon2id hash.">
          {(id) => <Input id={id} type="password" autoComplete="new-password" value={form.password} onChange={set('password')} />}
        </Field>
        {errors.form && (
          <p role="alert" className="rounded-lg bg-danger/8 px-3 py-2 text-[13px] text-danger">
            {errors.form}
          </p>
        )}
        <Button type="submit" variant="primary" size="lg" className="w-full" loading={register.isPending}>
          Create account
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-muted">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-thread-deep hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
