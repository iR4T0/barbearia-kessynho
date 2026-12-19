import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ApiError, toApiError } from '../lib/errors';
import { supabase } from '../lib/supabase';

interface AuthState {
  loading: boolean;
  session: Session | null;
}

export function useAuth() {
  const [state, setState] = useState<AuthState>({ loading: true, session: null });

  useEffect(() => {
    if (!supabase) {
      setState({ loading: false, session: null });
      return;
    }
    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (active) setState({ loading: false, session: data.session });
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (active) setState({ loading: false, session });
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new ApiError('NOT_CONFIGURED');
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) {
      // Mensagem genérica: não revela se o e-mail existe.
      if (/invalid login|invalid credentials|email not confirmed/i.test(error.message)) {
        throw new ApiError('INVALID_LOGIN', 'E-mail ou senha incorretos.');
      }
      throw toApiError(error);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (supabase) await supabase.auth.signOut();
  }, []);

  return { ...state, signIn, signOut };
}
