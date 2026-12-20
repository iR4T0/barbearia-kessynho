/** Cria o contexto de áudio (precisa ser chamado num toque do usuário). */
export function createAudio(): AudioContext | null {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctx ? new Ctx() : null;
}

/** "Dim-dom" curto com o Web Audio (não precisa de arquivo de som). */
export function playChime(ctx: AudioContext | null) {
  if (!ctx) return;
  // A TV/celular pode "dormir" o áudio depois de um tempo parado: acorda antes de tocar.
  if (ctx.state !== 'running') {
    ctx.resume().then(() => ring(ctx), () => undefined);
    return;
  }
  ring(ctx);
}

function ring(ctx: AudioContext) {
  try {
    const t0 = ctx.currentTime;
    [880, 659.25].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const start = t0 + i * 0.35;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.9, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 1.1);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 1.15);
    });
  } catch {
    /* ignora */
  }
}

