import { useEffect, useState } from 'react';
import { Button } from '../Button';
import { noticeTime } from '../NoticeBanner';
import { Card, inputClass } from '../ui';
import type { ShopNotice } from '../../lib/types';

const SUGGESTIONS = ['Volto às 13h', 'Hoje fecho às 17h', 'Atendimento atrasado uns 15 minutos'];
const MAX = 140;

/** Recado do dia: aparece na página do cliente, na tela da senha e na TV. */
export function NoticeCard({
  notice,
  busy,
  onSave,
}: {
  notice: ShopNotice | null;
  busy: 'save' | 'clear' | null;
  onSave: (text: string) => Promise<boolean>;
}) {
  const [text, setText] = useState(notice?.text ?? '');
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setText(notice?.text ?? '');
  }, [notice?.text, dirty]);

  const clean = text.replace(/\s+/g, ' ').trim();
  const valid = clean.length >= 2 && clean.length <= MAX;
  const unchanged = clean === (notice?.text ?? '');

  return (
    <Card>
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-gold-300">Recado do dia</h2>
        {notice ? (
          <span className="text-sm font-semibold text-cream/80" data-testid="notice-status">
            ● No ar desde {noticeTime(notice)}
          </span>
        ) : null}
      </div>
      <p className="mt-1 text-sm text-cream/60">
        Aparece para os clientes na página, na senha e na TV. Some sozinho amanhã.
      </p>

      <label htmlFor="notice-text" className="sr-only">
        Recado
      </label>
      <textarea
        id="notice-text"
        rows={2}
        maxLength={MAX}
        placeholder="Ex.: Volto às 13h"
        className={`${inputClass} mt-3 resize-none`}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setDirty(true);
        }}
      />
      <div className="mt-1 flex flex-wrap items-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className="min-h-9 rounded-full bg-white/8 px-3 text-sm text-cream/80 hover:bg-white/14"
            onClick={() => {
              setText(s);
              setDirty(true);
            }}
          >
            {s}
          </button>
        ))}
        <span className="ml-auto text-xs tabular-nums text-cream/45">
          {clean.length}/{MAX}
        </span>
      </div>

      <div className="mt-3 flex gap-2">
        <Button
          disabled={!valid || unchanged || busy !== null}
          loading={busy === 'save'}
          onClick={async () => {
            if (await onSave(clean)) setDirty(false);
          }}
        >
          {notice ? 'Atualizar recado' : 'Publicar recado'}
        </Button>
        {notice ? (
          <Button
            variant="outline"
            disabled={busy !== null}
            loading={busy === 'clear'}
            onClick={async () => {
              if (await onSave('')) {
                setDirty(false);
                setText('');
              }
            }}
          >
            Apagar
          </Button>
        ) : null}
      </div>
    </Card>
  );
}
