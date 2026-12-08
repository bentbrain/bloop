let context: AudioContext | null = null

/**
 * Plays a short synthesized "bloop": a sine sweep upward with a quick
 * envelope, followed by a smaller blip. Browsers keep audio suspended until
 * the page gets a click, so the first pops after a fresh load may be silent.
 */
export function playBloop(volume = 0.22) {
  try {
    context ??= new AudioContext()
    if (context.state === "suspended") void context.resume()
    const now = context.currentTime
    blip(context, now, 260, 880, 0.11, volume)
    blip(context, now + 0.075, 520, 1240, 0.07, volume * 0.45)
  } catch {
    // Audio is optional decoration; ignore failures.
  }
}

function blip(ctx: AudioContext, at: number, from: number, to: number, length: number, volume: number) {
  const osc = ctx.createOscillator()
  const gain = ctx.createGain()
  osc.type = "sine"
  osc.frequency.setValueAtTime(from, at)
  osc.frequency.exponentialRampToValueAtTime(to, at + length)
  gain.gain.setValueAtTime(0.0001, at)
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.012)
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length + 0.05)
  osc.connect(gain).connect(ctx.destination)
  osc.start(at)
  osc.stop(at + length + 0.06)
}
