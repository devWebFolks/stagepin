// Part of review-record.js. The sound of a recording: the voice and, if wanted, what the page
// plays. Both go through a mixer, so either can be turned on and off while the recording goes on.

/** denied: by the person or the browser. forbidden: by the site itself, where the browser does not even ask. */
export type MicState = 'off' | 'asking' | 'on' | 'denied' | 'missing' | 'forbidden';

/** Only browsers that know this setting give the sound of a tab. */
export const canSharePage = () => 'suppressLocalAudioPlayback' in navigator.mediaDevices.getSupportedConstraints();

/** Sites can turn the microphone off for all of their pages (Permissions-Policy). */
const forbidden = () => (document as { featurePolicy?: { allowsFeature: (name: string) => boolean } }).featurePolicy?.allowsFeature('microphone') === false;

const stop = (stream: MediaStream | null) => stream?.getTracks().forEach((track) => track.stop());

export class Sound {
  mic: MicState = forbidden() ? 'forbidden' : 'off';
  /** What the page plays. Null when it is not shared. */
  page: MediaStreamTrack | null = null;
  private readonly audio = new AudioContext();
  /** For the video. Silent while both are off. */
  private readonly all = this.audio.createMediaStreamDestination();
  /** For the transcript. */
  readonly voice = this.audio.createMediaStreamDestination();
  private readonly analyser = this.audio.createAnalyser();
  // About as long as the time between two looks at it, so that no short word is missed.
  private readonly wave = new Uint8Array((this.analyser.fftSize = 4096));
  private stream: MediaStream | null = null;
  private recording = false;
  /** The voice is in the recording, or in a part of it. */
  heard = false;
  private closed = false;

  constructor(private readonly onChange: () => void) {
    // Silence at least: a recorder that waits for the first sound keeps no picture until then.
    const silence = this.audio.createConstantSource();
    silence.offset.value = 0;
    for (const to of [this.all, this.voice]) silence.connect(to);
    silence.start();
  }

  private set(mic: MicState) {
    this.mic = mic;
    this.heard ||= this.recording && mic === 'on';
    this.onChange();
  }

  private get asking() {
    return this.mic === 'asking';
  }

  async micOn(): Promise<void> {
    if (this.mic === 'forbidden' || this.asking) return;
    if (this.stream) {
      this.stream.getTracks().forEach((track) => (track.enabled = true));
      return this.set('on');
    }
    this.set('asking');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (err) {
      if (this.asking) this.set((err as Error).name === 'NotFoundError' ? 'missing' : 'denied');
      return;
    }
    // Turned off or closed while the browser was asking.
    if (this.closed || !this.asking) return stop(stream);
    this.stream = stream;
    const source = this.audio.createMediaStreamSource(stream);
    for (const to of [this.all, this.voice, this.analyser]) source.connect(to);
    // Unplugged.
    stream.getTracks()[0]!.onended = () => {
      source.disconnect();
      this.stream = null;
      this.set('missing');
    };
    this.set('on');
  }

  /** keep: the microphone stays ours, so that turning it on again asks nothing. */
  micOff(keep: boolean) {
    if (keep) this.stream?.getTracks().forEach((track) => (track.enabled = false));
    else {
      stop(this.stream);
      this.stream = null;
    }
    this.set('off');
  }

  /** What goes into the video. Nothing if the browser does not let the mixer run, or the picture would wait for it. */
  get tracks(): MediaStreamTrack[] {
    return this.audio.state === 'running' ? this.all.stream.getTracks() : [];
  }

  /** The sound that came with the picture, if any. */
  addPage(shared: MediaStream) {
    this.page = shared.getAudioTracks()[0] ?? null;
    if (this.page) this.audio.createMediaStreamSource(new MediaStream([this.page])).connect(this.all);
    void this.audio.resume();
  }

  /** The recording begins now. */
  begin() {
    this.recording = true;
    this.heard = this.mic === 'on';
  }

  /** How loud the voice is, 0..1, so that people see that the microphone hears them. */
  level(): number {
    if (this.mic !== 'on') return 0;
    this.analyser.getByteTimeDomainData(this.wave);
    const power = this.wave.reduce((sum, v) => sum + ((v - 128) / 128) ** 2, 0) / this.wave.length;
    return Math.min(1, Math.sqrt(power) * 5);
  }

  close() {
    this.closed = true;
    stop(this.stream);
    void this.audio.close().catch(() => undefined);
  }
}
