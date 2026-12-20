import { useEffect, useState } from 'react';
import { canPromptInstall, isIos, isStandalone, promptInstall, subscribeInstall } from '../lib/install';

const KEY = 'install-hint-dismissed';

/** Convite discreto para pôr a fila na tela inicial do celular. Some depois de instalado ou dispensado. */
export function InstallHint() {
  const [, force] = useState(0);
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => subscribeInstall(() => force((x) => x + 1)), []);

  if (dismissed || isStandalone()) return null;
  const android = canPromptInstall();
  const ios = !android && isIos();
  if (!android && !ios) return null;

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(KEY, '1');
    } catch {
      /* sem armazenamento */
    }
  };

  return (
    <div className="flex items-start gap-3 rounded-2xl bg-graphite-700 p-4" data-testid="install-hint">
      <img src="/icon-192.png" alt="" className="size-11 shrink-0 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-cream">Coloque a fila na tela inicial</p>
        <p className="mt-0.5 text-sm text-cream/70">
          {ios ? 'No iPhone: toque em Compartilhar e depois em "Adicionar à Tela de Início".' : 'Abre com um toque, como um aplicativo.'}
        </p>
        <div className="mt-3 flex gap-2">
          {android ? (
            <button
              type="button"
              className="inline-flex min-h-11 items-center rounded-xl bg-gold-500 px-4 text-sm font-semibold text-white hover:bg-gold-600"
              onClick={() => void promptInstall().then((ok) => ok && dismiss())}
            >
              Adicionar
            </button>
          ) : null}
          <button type="button" className="inline-flex min-h-11 items-center rounded-xl px-3 text-sm text-cream/70 hover:text-cream" onClick={dismiss}>
            Agora não
          </button>
        </div>
      </div>
    </div>
  );
}
