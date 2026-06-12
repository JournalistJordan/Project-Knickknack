/* Stats strip (depth, nodes, NPS, TT hit rate, eval) and the per-move
   evaluation sparkline over the game. */
(function (GM) {
  'use strict';

  var UIStats = {
    init: function (els, sparkCanvas, hooks) {
      this.els = els; // { depth, nodes, nps, tt, eval }
      this.canvas = sparkCanvas;
      this.ctx = sparkCanvas.getContext('2d');
      this.hooks = hooks || {}; // onSelectPly(ply)
      var self = this;
      sparkCanvas.addEventListener('click', function (e) {
        if (!self.count) return;
        var r = sparkCanvas.getBoundingClientRect();
        var ply = Math.round((e.clientX - r.left) / r.width * self.count);
        if (self.hooks.onSelectPly) self.hooks.onSelectPly(Math.max(1, Math.min(self.count, ply)));
      });
    },

    update: function (ev) {
      this.els.depth.textContent = ev.depth ? ev.depth + (ev.seldepth > ev.depth ? '/' + ev.seldepth : '') : '–';
      this.els.nodes.textContent = compact(ev.nodes + (ev.qnodes || 0));
      var secs = (ev.timeMs || 0) / 1000;
      this.els.nps.textContent = secs > 0.05 ? compact(Math.round((ev.nodes + (ev.qnodes || 0)) / secs)) : '–';
      this.els.tt.textContent = ev.ttProbes ? Math.round(ev.ttHits / ev.ttProbes * 100) + '%' : '–';
    },

    setEval: function (scoreCp, mate) {
      this.els.eval.textContent = mate !== undefined && mate !== null
        ? (mate > 0 ? '#' + mate : '-#' + -mate)
        : (scoreCp > 0 ? '+' : '') + (scoreCp / 100).toFixed(2);
    },

    reset: function () {
      var k;
      for (k in this.els) this.els[k].textContent = '–';
      this.drawSparkline([], -1);
    },

    /* evals: white-positive centipawns per ply; current: highlighted ply (1-based) or -1. */
    drawSparkline: function (evals, current) {
      var c = this.canvas, ctx = this.ctx;
      var w = c.width = c.clientWidth * (window.devicePixelRatio || 1);
      var h = c.height = c.clientHeight * (window.devicePixelRatio || 1);
      this.count = evals.length;
      ctx.clearRect(0, 0, w, h);
      if (!evals.length) return;

      var clamp = function (v) { return Math.max(-600, Math.min(600, v)); };
      var X = function (i) { return evals.length > 1 ? i / evals.length * (w - 4) + 2 : 2; };
      var Y = function (v) { return h / 2 - clamp(v) / 600 * (h / 2 - 3); };

      // zero line
      ctx.strokeStyle = 'rgba(140,150,170,0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, h / 2); ctx.lineTo(w, h / 2); ctx.stroke();

      // area fill above/below zero
      ctx.beginPath();
      ctx.moveTo(X(0), h / 2);
      for (var i = 0; i < evals.length; i++) ctx.lineTo(X(i + 1), Y(evals[i]));
      ctx.lineTo(X(evals.length), h / 2);
      ctx.closePath();
      ctx.fillStyle = 'rgba(77,210,255,0.13)';
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(X(0), h / 2);
      for (i = 0; i < evals.length; i++) ctx.lineTo(X(i + 1), Y(evals[i]));
      ctx.strokeStyle = '#4dd2ff';
      ctx.lineWidth = Math.max(1.2, h / 60);
      ctx.stroke();

      if (current > 0 && current <= evals.length) {
        ctx.beginPath();
        ctx.arc(X(current), Y(evals[current - 1]), Math.max(3, h / 18), 0, Math.PI * 2);
        ctx.fillStyle = '#ffd166';
        ctx.fill();
      }
    }
  };

  function compact(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
    return '' + n;
  }

  GM.UIStats = UIStats;
})(GM);
