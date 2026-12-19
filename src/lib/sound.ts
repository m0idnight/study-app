let audioCtx: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function tryVibrate(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }
}

export function playSoftChime(kind: 'flip' | 'correct' | 'wrong' | 'gentle' | 'complete', enabled: boolean) {
  if (kind === 'correct') tryVibrate([30, 25, 45]);
  if (kind === 'wrong') tryVibrate(65);
  if (!enabled) return;

  const ctx = getContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const playTone = (
    freq: number,
    offset: number,
    duration: number,
    gainPeak = 0.06,
    wave: OscillatorType = 'sine'
  ) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now + offset);
    gain.gain.setValueAtTime(0.0001, now + offset);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + offset + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + duration + 0.025);
  };

  if (kind === 'flip') {
    playTone(523.25, 0, 0.12, 0.035);
  } else if (kind === 'correct') {
    // Bright cheerful rising buzz-chime (D5 -> G5 -> B5)
    playTone(587.33, 0, 0.14, 0.075, 'triangle');
    playTone(783.99, 0.075, 0.16, 0.08, 'triangle');
    playTone(987.77, 0.15, 0.28, 0.065, 'sine');
  } else if (kind === 'wrong') {
    // Gentle unmistakable soft low double-buzz
    playTone(261.63, 0, 0.15, 0.06, 'triangle');
    playTone(220.0, 0.11, 0.22, 0.055, 'triangle');
  } else if (kind === 'gentle') {
    playTone(392.0, 0, 0.18, 0.04);
    playTone(349.23, 0.09, 0.22, 0.035);
  } else if (kind === 'complete') {
    playTone(523.25, 0, 0.18, 0.055);
    playTone(659.25, 0.1, 0.18, 0.055);
    playTone(783.99, 0.2, 0.3, 0.06);
  }
}
