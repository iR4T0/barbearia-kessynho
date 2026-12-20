import { useEffect, useState } from 'react';
import { adminGetSettings } from '../../lib/api';
import { DEFAULT_SHOP_SLUG } from '../../lib/supabase';
import { Button } from '../Button';
import { Modal } from '../Modal';
import { QrCode } from '../QrCode';

/** Passo a passo para colocar a tela de senhas na TV da barbearia. */
export function TvSetupDialog({ open, slug, shopId, onClose }: { open: boolean; slug: string; shopId: string; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const [tvCode, setTvCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    adminGetSettings(shopId)
      .then((s) => setTvCode(s.tv_code ?? null))
      .catch(() => setTvCode(null));
  }, [open, shopId]);
  const path = slug === DEFAULT_SHOP_SLUG ? '/tv' : `/b/${slug}/tv`;
  const url = `${window.location.origin}${path}`;
  const short = `${window.location.host}${path}`;

  return (
    <Modal open={open} title="Colocar na TV" onClose={onClose}>
      <p className="text-sm text-cream/70">Digite este endereço no navegador da TV:</p>
      <p className="mt-2 break-all rounded-xl bg-white px-4 py-3 text-center font-display text-xl text-ink" data-testid="tv-address">
        {short}
      </p>

      <ol className="mt-5 space-y-3 text-[15px] text-cream/85">
        <li className="flex gap-3">
          <Num>1</Num>
          <span>Na Smart TV ou TV Box, abra o navegador (Internet, Chrome ou Navegador Web) e digite o endereço acima.</span>
        </li>
        <li className="flex gap-3">
          <Num>2</Num>
          <span>Aperte OK no controle. O som e a tela cheia ligam.</span>
        </li>
        <li className="flex gap-3">
          <Num>3</Num>
          <span>Pronto. A tela se atualiza sozinha e, quando você chamar, mostra o número grande e fala a senha.</span>
        </li>
      </ol>

      {tvCode ? (
        <div className="mt-5 rounded-xl bg-white/5 p-4">
          <p className="text-sm font-semibold text-cream">Código da TV</p>
          <p className="mt-1 font-display text-3xl tracking-[0.15em] text-cream tabular-nums" data-testid="tv-code">
            {tvCode}
          </p>
          <p className="mt-1 text-sm text-cream/65">
            Na TV, aperte "Pesquisar música" e digite este código uma vez. Depois dá para pesquisar e tocar música pelo controle.
          </p>
        </div>
      ) : null}

      <div className="mt-5 flex items-center gap-4 rounded-xl bg-white/5 p-3">
        <QrCode value={url} className="size-24 shrink-0 rounded-lg" title="QR Code da tela da TV" />
        <p className="text-sm text-cream/70">
          TV sem navegador? Aponte a câmera do celular aqui, abra a tela e espelhe para a TV (Chromecast ou "Espelhar tela").
        </p>
      </div>

      <p className="mt-4 text-xs text-cream/50">
        Dica: deixe a TV ligada na tomada e desative o descanso de tela dela, se tiver.
      </p>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button
          variant="outline"
          onClick={() => {
            void navigator.clipboard?.writeText(url).then(() => setCopied(true), () => undefined);
          }}
        >
          {copied ? 'Copiado' : 'Copiar endereço'}
        </Button>
        <a
          href={path}
          target="_blank"
          rel="noopener"
          className="inline-flex min-h-11 items-center justify-center rounded-xl bg-gold-500 px-4 font-semibold text-white hover:bg-gold-600"
        >
          Abrir a tela
        </a>
      </div>
    </Modal>
  );
}

function Num({ children }: { children: string }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-full bg-gold-500 text-sm font-bold text-white">{children}</span>
  );
}
