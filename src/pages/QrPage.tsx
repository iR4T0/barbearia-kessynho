import { useEffect, useState } from 'react';
import { QrCode } from '../components/QrCode';
import { getPublicQueue } from '../lib/api';
import { weekdaysText } from '../lib/format';
import type { NotFound, PublicQueue } from '../lib/types';

/** Cartaz para imprimir e deixar no balcão / na porta: QR Code que abre a página da fila. */
export function QrPage({ slug, clientPath }: { slug: string; clientPath: string }) {
  const [data, setData] = useState<PublicQueue | NotFound | null>(null);
  const url = `${window.location.origin}${clientPath}`;
  const shortUrl = url.replace(/^https?:\/\//, '').replace(/\/$/, '');

  useEffect(() => {
    getPublicQueue(slug)
      .then(setData)
      .catch(() => setData(null));
  }, [slug]);

  const shop = data && data.found ? data : null;
  useEffect(() => {
    document.title = `QR Code • ${shop?.shop.name ?? 'Fila'}`;
  }, [shop]);

  return (
    <div className="qr-sheet min-h-dvh bg-white text-[#0b1322]">
      <div className="mx-auto flex max-w-xl flex-col items-center px-6 py-10 text-center print:py-0">
        <p className="text-2xl font-bold">{shop?.shop.name ?? ''}</p>
        <h1 className="mt-6 font-display text-5xl leading-tight">Pegue sua senha pelo celular</h1>
        <p className="mt-3 text-xl text-[#3a4252]">Aponte a câmera para o código e acompanhe a fila de onde estiver.</p>
        <QrCode value={url} className="mt-8 w-full max-w-[360px]" />
        <p className="mt-6 text-xl font-semibold" data-testid="qr-url">
          {shortUrl}
        </p>
        {shop ? <p className="mt-2 text-lg text-[#3a4252]">Fila por senha {weekdaysText(shop.operating_weekdays)}.</p> : null}

        <div className="mt-10 flex flex-col gap-3 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-14 items-center justify-center rounded-xl bg-gold-500 px-8 text-lg font-semibold text-white hover:bg-gold-600"
          >
            Imprimir cartaz
          </button>
          <p className="text-sm text-[#5b6476]">Dica: imprima em folha A4 e cole na porta ou no balcão.</p>
        </div>
      </div>
    </div>
  );
}
