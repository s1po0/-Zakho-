/** Synthesized audio, no files: engine hum, coin chime, jump. Wake it from a user gesture. */
export class Sound {
  private ac: AudioContext | null = null;
  private engine!: OscillatorNode;
  private gain!: GainNode;

  wake() {
    if (this.ac) return void this.ac.resume();
    this.ac = new AudioContext();
    this.engine = this.ac.createOscillator();
    this.engine.type = "sawtooth";
    const filter = this.ac.createBiquadFilter();
    filter.frequency.value = 400;
    this.gain = this.ac.createGain();
    this.gain.gain.value = 0;
    this.engine.connect(filter).connect(this.gain).connect(this.ac.destination);
    this.engine.start();
  }

  drive(speed: number | null) {
    if (!this.ac) return;
    const t = this.ac.currentTime;
    this.gain.gain.setTargetAtTime(speed === null ? 0 : 0.05, t, 0.1);
    this.engine.frequency.setTargetAtTime(55 + ((Math.abs(speed ?? 0) % 12) * 9) + Math.abs(speed ?? 0) * 2, t, 0.05);
  }

  beep(freq: number, to = freq, dur = 0.15) {
    if (!this.ac) return;
    const o = this.ac.createOscillator(), g = this.ac.createGain(), t = this.ac.currentTime;
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ac.destination);
    o.start(t);
    o.stop(t + dur);
  }

  dispose() {
    void this.ac?.close();
  }
}
