export const mockMusicKit = `(() => {
    const States = { none: 0, loading: 1, playing: 2, paused: 3, stopped: 4, ended: 5, seeking: 6, waiting: 8, stalled: 9, completed: 10 };
    const listeners = new Map();
    const emit = (type, detail) => { for (const fn of [...(listeners.get(type) || [])]) fn(detail); };
    const instance = {
      isAuthorized: localStorage.getItem('mock.apple.auth') === '1',
      previewOnly: false,
      storefrontId: 'cn',
      playbackState: 0,
      currentPlaybackTime: 0,
      currentPlaybackDuration: 240,
      volume: 0.8,
      commands: [],
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      async authorize() {
        this.lastReferrerPolicy = document.querySelector('meta[name="referrer"]')?.content;
        this.isAuthorized = true;
        this.previewOnly = window.__applePreviewOnly === true;
        if (!this.previewOnly) localStorage.setItem('mock.apple.auth', '1');
        return 'mock-user-token';
      },
      async hasMusicSubscription() {
        return this.isAuthorized && !this.previewOnly;
      },
      async unauthorize() {
        this.isAuthorized = false;
        this.previewOnly = false;
        localStorage.removeItem('mock.apple.auth');
      },
      async setQueue(opts) {
        this.commands.push({ op: 'setQueue', song: opts.song });
        this.currentPlaybackTime = 18;
        this.currentPlaybackDuration = 240;
        this.playbackState = States.playing;
        emit('playbackStateDidChange', { state: States.playing });
        emit('playbackTimeDidChange', { currentPlaybackTime: 18, currentPlaybackDuration: 240 });
      },
      async play() {
        this.commands.push({ op: 'play' });
        this.playbackState = States.playing;
        emit('playbackStateDidChange', { state: States.playing });
      },
      pause() {
        this.commands.push({ op: 'pause' });
        this.playbackState = States.paused;
        emit('playbackStateDidChange', { state: States.paused });
      },
      async stop() {
        this.commands.push({ op: 'stop' });
        this.playbackState = States.stopped;
      },
      async seekToTime(t) {
        this.commands.push({ op: 'seek', t });
        this.currentPlaybackTime = t;
        emit('playbackTimeDidChange', { currentPlaybackTime: t, currentPlaybackDuration: 240 });
      },
      __emitTime(t) {
        this.currentPlaybackTime = t;
        emit('playbackTimeDidChange', { currentPlaybackTime: t, currentPlaybackDuration: 240 });
      },
      __emitEnded() {
        this.playbackState = States.completed;
        emit('playbackStateDidChange', { state: States.completed });
      },
    };
    window.MusicKit = {
      PlaybackStates: States,
      async configure() { return instance; },
      getInstance() { return instance; },
    };
    document.dispatchEvent(new Event('musickitloaded'));
  })();`

export async function mockApple(host) {
  await host.route('**/api/sources', (r) => r.fulfill({ json: { apple: true } }))
  await host.route('**/api/apple/token', (r) => r.fulfill({ json: { token: 'mock-dev-token' } }))
  await host.route('https://js-cdn.music.apple.com/musickit/v3/musickit.js', (r) =>
    r.fulfill({
      contentType: 'application/javascript',
      body: mockMusicKit,
    })
  )
  await host.route('https://lrclib.net/api/search?*', (r) =>
    r.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: [
        {
          trackName: new URL(r.request().url()).searchParams.get('track_name'),
          artistName: '测试歌手',
          duration: 240,
          syncedLyrics: '[00:01]标记 1\n[00:10]标记 2',
        },
      ],
    })
  )
}

export async function loginApple(host) {
  await host.mouse.move(200, 40)
  await host.click('#settings')
  await host.click('#appleLogin')
  await host.waitForSelector('#appleLogout:visible')
  await host.click('#close')
}
