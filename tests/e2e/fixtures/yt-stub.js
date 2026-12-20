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
    window.__ytCalls.push('new:' + (opts.videoId || ''));
    window.__ytPlayer = this;
    window.__ytEnd = function () { self.state = 0; opts.events.onStateChange({ data: 0 }); };
    setTimeout(function () { opts.events.onReady({}); }, 50);
  }
  Player.prototype.playVideo = function () { this.state = 1; window.__ytCalls.push('play'); };
  Player.prototype.pauseVideo = function () { this.state = 2; window.__ytCalls.push('pause'); };
  Player.prototype.getPlayerState = function () { return this.state; };
  Player.prototype.setVolume = function (v) { window.__ytCalls.push('vol:' + v); };
  Player.prototype.loadVideoById = function (id) { this.state = 1; window.__ytCalls.push('load:' + id); };
  Player.prototype.cueVideoById = function (id) { this.state = 5; window.__ytCalls.push('cue:' + id); };
  Player.prototype.destroy = function () { window.__ytCalls.push('destroy'); };
  window.YT = { Player: Player };
  setTimeout(function () { window.onYouTubeIframeAPIReady && window.onYouTubeIframeAPIReady(); }, 0);
})();
