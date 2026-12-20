import { useEffect, useState } from 'react';
import { Button } from '../Button';
import { noticeTime } from '../NoticeBanner';
import { Card, inputClass, StatusDot } from '../ui';
import type { ShopNotice } from '../../lib/types';

const SUGGESTIONS = ['Volto às 13h', 'Hoje fecho às 17h', 'Atrasado uns 15 min'];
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
    <Card flat>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-base font-semibold text-cream">Recado do dia</h2>
        {notice ? (
          <StatusDot testId="notice-status" tone="accent">
            No ar desde {noticeTime(notice)}
          </StatusDot>
        ) : null}
      </div>

      <label htmlFor="notice-text" className="sr-only">
        Recado
      </label>
      <textarea
        id="notice-text"
        rows={2}
        maxLength={MAX}
        placeholder="Aviso para os clientes (some amanhã)"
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
        {clean.length > MAX - 30 ? (
          <span className="ml-auto text-xs tabular-nums text-cream/45">
            {clean.length}/{MAX}
          </span>
        ) : null}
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
