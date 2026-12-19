import type { ReactNode } from 'react';
import { ToastProvider } from './components/Toast';
import { Link, matchRoute, usePath } from './lib/router';
import { DEFAULT_SHOP_SLUG, isSupabaseConfigured } from './lib/supabase';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminPage } from './pages/AdminPage';
import { HomePage } from './pages/HomePage';
import { TicketPage } from './pages/TicketPage';
import { TvPage } from './pages/TvPage';
import { QrPage } from './pages/QrPage';
import { ShopHeader } from './components/ShopHeader';
import { Card } from './components/ui';

export function App() {
  const route = matchRoute(usePath());

  return (
    <ToastProvider>
      {!isSupabaseConfigured ? (
        <ConfigMissing />
      ) : route.name === 'home' ? (
        DEFAULT_SHOP_SLUG ? <HomePage key={DEFAULT_SHOP_SLUG} slug={DEFAULT_SHOP_SLUG} /> : <NoDefaultShop />
      ) : route.name === 'shop' ? (
        <HomePage key={route.slug} slug={route.slug} />
      ) : route.name === 'ticket' ? (
        <TicketPage key={route.token} token={route.token} />
      ) : route.name === 'tv' ? (
        route.slug ? (
          <TvPage key={route.slug} slug={route.slug} clientPath={route.slug === DEFAULT_SHOP_SLUG ? '/' : `/b/${route.slug}`} />
        ) : DEFAULT_SHOP_SLUG ? (
          <TvPage key={DEFAULT_SHOP_SLUG} slug={DEFAULT_SHOP_SLUG} clientPath="/" />
        ) : (
          <NoDefaultShop />
        )
      ) : route.name === 'qr' ? (
        route.slug || DEFAULT_SHOP_SLUG ? (
          <QrPage
            slug={(route.slug ?? DEFAULT_SHOP_SLUG) as string}
            clientPath={!route.slug || route.slug === DEFAULT_SHOP_SLUG ? '/' : `/b/${route.slug}`}
          />
        ) : (
          <NoDefaultShop />
        )
      ) : route.name === 'admin' ? (
        <AdminPage />
      ) : route.name === 'adminLogin' ? (
        <AdminLoginPage />
      ) : (
        <NotFound />
      )}
    </ToastProvider>
  );
}

function Page({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 px-4 pb-10">
      <ShopHeader shop={null} />
      {children}
    </main>
  );
}

function ConfigMissing() {
  return (
    <Page>
      <Card>
        <h2 className="font-display text-xl font-semibold text-gold-300">Configuração pendente</h2>
        <p className="mt-2 text-sm text-cream/80">
          Faltam as variáveis <code className="text-gold-300">VITE_SUPABASE_URL</code> e{' '}
          <code className="text-gold-300">VITE_SUPABASE_ANON_KEY</code>. Cadastre-as no arquivo <code>.env.local</code>{' '}
          (desenvolvimento) ou nas variáveis de ambiente do Vercel (produção) e publique novamente.
        </p>
      </Card>
    </Page>
  );
}

function NoDefaultShop() {
  return (
    <Page>
      <Card>
        <p className="text-sm text-cream/80">
          Defina <code className="text-gold-300">VITE_DEFAULT_SHOP_SLUG</code> com o endereço (slug) da barbearia, ou
          acesse <code className="text-gold-300">/b/seu-slug</code>.
        </p>
      </Card>
    </Page>
  );
}

function NotFound() {
  return (
    <Page>
      <Card className="text-center">
        <h2 className="font-display text-2xl font-semibold text-gold-300">Página não encontrada</h2>
        <p className="mt-2 text-sm text-cream/75">O endereço que você abriu não existe ou o link está incompleto.</p>
        <Link to="/" className="mt-4 inline-block font-semibold text-gold-300 underline underline-offset-4">
          Ir para o início
        </Link>
      </Card>
    </Page>
  );
}
