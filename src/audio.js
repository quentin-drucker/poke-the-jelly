// Every sound is synthesized, so there is nothing to download.
let ctx, out;
export const audio = {
  on: true,
  /** Browsers only allow sound after a gesture, so call this from one. */
  unlock() {
    if (!ctx) {
      ctx = new AudioContext();
      out = ctx.createDynamicsCompressor();
      out.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
  },
  /** A gel "bloop": pitch glides from one frequency to another with a watery wobble. */
  bloop(from, to, length, volume) {
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
    const lfo = ctx.createOscillator(), depth = ctx.createGain();
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    lfo.frequency.value = 13;
    depth.gain.setValueAtTime(from * 0.12, t);
    depth.gain.exponentialRampToValueAtTime(0.5, t + length);
    lfo.connect(depth).connect(osc.frequency);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(out);
    osc.start(t); lfo.start(t); osc.stop(t + length); lfo.stop(t + length);
  },
  /** Wet slap: a short burst of filtered noise. */
  slap(volume) {
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const t = ctx.currentTime, n = ctx.sampleRate * 0.12, buffer = ctx.createBuffer(1, n, ctx.sampleRate), d = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    const src = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    src.buffer = buffer;
    filter.type = 'lowpass'; filter.Q.value = 4;
    filter.frequency.setValueAtTime(1300, t);
    filter.frequency.exponentialRampToValueAtTime(160, t + 0.1);
    gain.gain.value = volume;
    src.connect(filter).connect(gain).connect(out);
    src.start(t);
  },
};
