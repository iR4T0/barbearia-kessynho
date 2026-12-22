// Substitui a IFrame API do YouTube nos testes (o YouTube não é acessível aqui).
// Registra as chamadas em window.__ytCalls e deixa o teste simular o fim da música.
(function () {
  window.__ytCalls = [];
  function Player(el, opts) {
    var self = this;
    var box = document.createElement('div');
    box.style.cssText = 'width:100%;height:100%;background:linear-gradient(135deg,#1f2a44,#3b1f2b);color:#fff;display:grid;place-items:center;font:600 2vh sans-serif';
    box.textContent = 'YouTube';
    el.replaceWith(box);
    this.state = -1;
    this.opts = opts;
    window.__ytPlayer = this;
    this.list = null;
    this.index = -1;
    this.vid = opts.videoId || '';
    if (opts.playerVars && opts.playerVars.list) this.setList(opts.playerVars.list);
    window.__ytCalls.push('new:' + (opts.videoId || '') + (this.list ? '|' + opts.playerVars.list : ''));
    // fimDoRadio: simula o fim da última música do Mix.
    window.__ytEnd = function (fimDoRadio) {
      if (fimDoRadio && self.list) { self.index = self.list.length - 1; self.vid = self.list[self.index]; }
      self.state = 0;
      opts.events.onStateChange({ data: 0 });
    };
    // O YouTube passa sozinho para a próxima sugerida do Mix.
    window.__ytAuto = function () {
      if (self.list && self.index < self.list.length - 1) { self.index++; self.vid = self.list[self.index]; }
      self.state = 1;
      opts.events.onStateChange({ data: 1 });
    };
    setTimeout(function () { opts.events.onReady({}); }, 50);
  }
  Player.prototype.playVideo = function () { this.state = 1; window.__ytCalls.push('play'); };
  Player.prototype.pauseVideo = function () { this.state = 2; window.__ytCalls.push('pause'); };
  Player.prototype.getPlayerState = function () { return this.state; };
  Player.prototype.setVolume = function (v) { window.__ytCalls.push('vol:' + v); };
  // window.__ytIgnore: simula aparelho em que o YouTube ignora a troca de música.
  Player.prototype.loadVideoById = function (id) { if (window.__ytIgnore) { window.__ytCalls.push('ignored:' + id); return; } this.state = 1; this.list = null; this.vid = id; window.__ytCalls.push('load:' + id); };
  Player.prototype.cueVideoById = function (id) { this.state = 5; this.list = null; this.vid = id; window.__ytCalls.push('cue:' + id); };
  // Mix "RD<id>": a música escolhida e mais duas parecidas.
  Player.prototype.setList = function (list) {
    var id = list.replace(/^RD/, '');
    this.list = [id, 'radio000001', 'radio000002'];
    this.index = 0;
    this.vid = id;
  };
  // Também aceita a lista exata de vídeos: loadPlaylist(['id1','id2'], índice, segundo).
  Player.prototype.useArray = function (ids, index) { this.list = ids.slice(); this.index = index || 0; this.vid = ids[this.index]; };
  Player.prototype.loadPlaylist = function (o, i) {
    if (Array.isArray(o)) { this.useArray(o, i); this.state = 1; window.__ytCalls.push('playlistarr:' + this.vid); return; }
    this.setList(o.list); this.state = 1; window.__ytCalls.push('playlist:' + o.list);
  };
  Player.prototype.cuePlaylist = function (o, i) {
    if (Array.isArray(o)) { this.useArray(o, i); this.state = 5; window.__ytCalls.push('cueplaylistarr:' + this.vid); return; }
    this.setList(o.list); this.state = 5; window.__ytCalls.push('cueplaylist:' + o.list);
  };
  Player.prototype.getCurrentTime = function () { return 42; };
  Player.prototype.seekTo = function (t) { window.__ytCalls.push('seek:' + t); };
  Player.prototype.getPlaylist = function () { return this.list; };
  Player.prototype.getPlaylistIndex = function () { return this.index; };
  Player.prototype.nextVideo = function () {
    if (this.list && this.index < this.list.length - 1) { this.index++; this.vid = this.list[this.index]; }
    window.__ytCalls.push('nextVideo');
    this.state = 1;
    this.opts.events.onStateChange({ data: 1 });
  };
  Player.prototype.previousVideo = function () {
    if (this.list && this.index > 0) { this.index--; this.vid = this.list[this.index]; }
    window.__ytCalls.push('previousVideo');
    this.state = 1;
    this.opts.events.onStateChange({ data: 1 });
  };
  Player.prototype.getVideoData = function () {
    return { video_id: this.vid, title: this.vid.indexOf('radio') === 0 ? 'Sugerida pelo YouTube ' + this.vid.slice(-1) : '' };
  };
  Player.prototype.destroy = function () { window.__ytCalls.push('destroy'); };
  window.YT = { Player: Player };
  setTimeout(function () { window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(); }, 0);
})();
