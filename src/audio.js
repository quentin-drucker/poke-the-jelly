// Every sound is synthesized, so there is nothing to download.
let ctx, out, motor;
function noise(seconds) {
  const n = Math.ceil(ctx.sampleRate * seconds), buffer = ctx.createBuffer(1, n, ctx.sampleRate), d = buffer.getChannelData(0), src = ctx.createBufferSource();
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  src.buffer = buffer;
  return src;
}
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
  /** A gel "bloop": pitch glides once from one frequency to another. Slightly different every time. */
  bloop(from, to, length, volume) {
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const t = ctx.currentTime, osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.detune.value = Math.random() * 160 - 80;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(gain).connect(out);
    osc.start(t); osc.stop(t + length);
  },
  /** Rushing air: noise through a band that glides from one pitch to another. */
  air(from, to, length, volume) {
    if (!ctx || !this.on || ctx.state !== 'running') return;
    const t = ctx.currentTime, src = noise(length), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    filter.type = 'bandpass'; filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + length);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + length * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
    src.connect(filter).connect(gain).connect(out);
    src.start(t);
  },
  /** Low, steady hydraulic motor that strains upward. Lasts until hush(). */
  motor(length) {
    if (!ctx || !this.on || ctx.state !== 'running') return;
    this.hush();
    const t = ctx.currentTime, filter = ctx.createBiquadFilter(), gain = ctx.createGain(), hiss = noise(length + 1), quiet = ctx.createGain();
    filter.type = 'lowpass'; filter.frequency.setValueAtTime(170, t); filter.frequency.linearRampToValueAtTime(420, t + length);
    gain.gain.setValueAtTime(0.0001, t); gain.gain.exponentialRampToValueAtTime(0.16, t + 0.35);
    quiet.gain.value = 0.25;
    const parts = [hiss, ...[46, 69.4].map((f) => {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, t); o.frequency.linearRampToValueAtTime(f * 1.35, t + length);
      o.connect(filter);
      return o;
    })];
    hiss.connect(quiet).connect(filter);
    filter.connect(gain).connect(out);
    for (const p of parts) p.start(t);
    motor = { gain, parts };
  },
  hush() {
    if (!motor) return;
    const t = ctx.currentTime;
    motor.gain.gain.cancelScheduledValues(t);
    motor.gain.gain.setTargetAtTime(0, t, 0.05);
    for (const p of motor.parts) p.stop(t + 0.4);
    motor = null;
  },
  /** Blade through gel. */
  cut() { this.air(3200, 700, 0.18, 0.22); this.slap(0.3); },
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
