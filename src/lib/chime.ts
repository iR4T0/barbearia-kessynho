/** Cria o contexto de áudio (precisa ser chamado num toque do usuário). */
export function createAudio(): AudioContext | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

export type CallSoundType = 'recepcao' | 'dimdom' | 'sino';

export const CALL_SOUNDS: { value: CallSoundType; label: string }[] = [
  { value: 'recepcao', label: 'Campainha de recepção (dois toques)' },
  { value: 'dimdom', label: 'Dim-dom' },
  { value: 'sino', label: 'Sino suave' },
];

/** "Dim-dom" curto com o Web Audio (não precisa de arquivo de som). */
export function playChime(ctx: AudioContext | null) {
  playCallSound(ctx, 'dimdom', 80);
}

/** Som da chamada, no tipo e volume escolhidos nos Ajustes (volume de 0 a 100). */
export function playCallSound(ctx: AudioContext | null, type: CallSoundType = 'recepcao', volume = 70) {
  if (!ctx || volume <= 0) return;
  const play = () => (type === 'dimdom' ? ring(ctx, volume) : bell(ctx, type, volume));
  // A TV/celular pode "dormir" o áudio depois de um tempo parado: acorda antes de tocar.
  if (ctx.state !== 'running') {
    ctx.resume().then(play, () => undefined);
    return;
  }
  play();
}

/** Campainha de balcão: dois toques de sino metálico (fundamental + parciais que somem rápido). */
function bell(ctx: AudioContext, type: CallSoundType, volume: number) {
  try {
    const t0 = ctx.currentTime + 0.02;
    const soft = type === 'sino';
    const base = soft ? 1046.5 : 1760;
    const hits = soft ? [0, 0.55] : [0, 0.42];
    const peak = Math.min(1, volume / 100) * (soft ? 0.7 : 0.55);
    const partials: [number, number, number][] = soft
      ? [[1, 1, 1.6], [2.0, 0.25, 0.8], [3.0, 0.08, 0.4]]
      : [[1, 1, 1.2], [2.76, 0.35, 0.45], [5.4, 0.12, 0.2]];
    hits.forEach((offset, i) => {
      const freq = soft && i === 1 ? base * 0.84 : base;
      for (const [mult, amp, decay] of partials) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * mult;
        const start = t0 + offset;
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * amp), start + 0.005);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + decay);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + decay + 0.05);
      }
    });
  } catch {
    /* ignora */
  }
}

function ring(ctx: AudioContext, volume: number) {
  try {
    const t0 = ctx.currentTime;
    [880, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t0 + i * 0.35;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, 0.9 * Math.min(1, volume / 100)), start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.15);
    });
  } catch {
    /* ignora */
  }
}

