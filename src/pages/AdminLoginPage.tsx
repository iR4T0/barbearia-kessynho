import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { ShopHeader } from '../components/ShopHeader';
import { ErrorBox, Field, inputClass } from '../components/ui';
import { useAuth } from '../hooks/useAuth';
import { friendlyMessage } from '../lib/errors';
import { Link, navigate } from '../lib/router';

export function AdminLoginPage() {
  const { loading, session, signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = 'Acesso do barbeiro';
  }, []);

  useEffect(() => {
    if (session) navigate('/admin', { replace: true });
  }, [session]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      navigate('/admin', { replace: true });
    } catch (err) {
      setError(friendlyMessage(err));
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-sm flex-col gap-6 px-4 pb-10">
      <ShopHeader shop={null} subtitle="Acesso do barbeiro" />
      <form onSubmit={submit} className="space-y-4 rounded-2xl border border-white/10 bg-graphite-800 p-5">
        <Field label="E-mail" htmlFor="login-email">
          <input id="login-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        </Field>
        <Field label="Senha" htmlFor="login-password">
          <input id="login-password" type="password" className={inputClass} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </Field>
        {error ? <ErrorBox message={error} /> : null}
        <Button type="submit" size="lg" full loading={busy || loading}>
          Entrar
        </Button>
      </form>
      <Link to="/" className="text-center text-sm text-cream/60 underline underline-offset-4">
        Voltar para a página do cliente
      </Link>
    </main>
  );
}
