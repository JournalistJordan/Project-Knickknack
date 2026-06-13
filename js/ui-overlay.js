/* The "glass mind" board overlay: candidate-move arrows, sampled thought
   flickers, square heat, principal-variation ghost, hint arrow.
   Redrawn once per animation frame from app.js. */
(function (GM) {
  'use strict';

  var MAX_SAMPLES = 36;

  var UIOverlay = {
    roots: [],          // [{from, to, score, exact, best}] current root candidates
    samples: [],        // ring buffer of {line:[{from,to}], kind, t}
    heat: new Float32Array(128),
    pv: null,           // [{from, to}] of current best line
    pvStep: 0,
    pvLast: 0,
    hint: null,         // {from, to}
    enabled: true,

    init: function (board) {
      this.board = board; // GM.UIBoard (for sqXY + thought layer)
      this.g = board.gThought;
    },

    clear: function () {
      this.roots = [];
      this.samples = [];
      this.heat.fill(0);
      this.pv = null;
      this.pvStep = 0;
      this.hint = null;
      if (this.g) this.g.innerHTML = '';
    },

    setRoots: function (roots) { this.roots = roots; },

    setPv: function (pv) {
      this.pv = pv && pv.length ? pv : null;
      this.pvStep = 1;
      this.pvLast = GM.now();
    },

    setHint: function (hint) { this.hint = hint; },

    addSample: function (ev) {
      if (!ev.line || !ev.line.length) return;
      this.samples.push({ line: ev.line, kind: ev.kind, t: GM.now() });
      if (this.samples.length > MAX_SAMPLES) this.samples.shift();
      // Heat: every square the sampled line touches glows a little.
      for (var i = 0; i < ev.line.length; i++) {
        this.heat[ev.line[i].to] = Math.min(this.heat[ev.line[i].to] + 0.22, 1.6);
      }
    },

    arrowPath: function (from, to, width) {
      var a = this.board.sqXY(from), b = this.board.sqXY(to);
      var x1 = a.x + 50, y1 = a.y + 50, x2 = b.x + 50, y2 = b.y + 50;
      var dx = x2 - x1, dy = y2 - y1;
      var len = Math.sqrt(dx * dx + dy * dy);
      if (len < 1) return '';
      var ux = dx / len, uy = dy / len;
      // shorten: start a bit out of the source square, stop before center
      x1 += ux * 18; y1 += uy * 18;
      x2 -= ux * 22; y2 -= uy * 22;
      var head = Math.max(width * 2.2, 13);
      var hx = x2 - ux * head, hy = y2 - uy * head;
      var px = -uy, py = ux;
      return 'M' + (x1 + px * width / 2) + ' ' + (y1 + py * width / 2) +
        ' L' + (hx + px * width / 2) + ' ' + (hy + py * width / 2) +
        ' L' + (hx + px * head * 0.75) + ' ' + (hy + py * head * 0.75) +
        ' L' + x2 + ' ' + y2 +
        ' L' + (hx - px * head * 0.75) + ' ' + (hy - py * head * 0.75) +
        ' L' + (hx - px * width / 2) + ' ' + (hy - py * width / 2) +
        ' L' + (x1 - px * width / 2) + ' ' + (y1 - py * width / 2) + ' Z';
    },

    /* Per-frame redraw. */
    render: function () {
      if (!this.g) return;
      if (!this.enabled) { this.g.innerHTML = ''; return; }
      var now = GM.now();
      var html = '';
      var i, j, s;

      // Heat layer (decays every frame).
      for (i = 0; i < 128; i++) {
        if (i & 0x88) continue;
        var h = this.heat[i];
        if (h < 0.02) { this.heat[i] = 0; continue; }
        this.heat[i] = h * 0.95;
        var p = this.board.sqXY(i);
        html += '<rect class="heat" x="' + p.x + '" y="' + p.y + '" width="100" height="100" opacity="' +
          Math.min(0.30, h * 0.20).toFixed(3) + '"/>';
      }

      // Thought flicker: recent sampled lines, fading with age.
      for (i = 0; i < this.samples.length; i++) {
        s = this.samples[i];
        var age = (now - s.t) / 900; // fades over ~0.9s
        if (age >= 1) continue;
        var op = (1 - age) * (s.kind === 'cutoff' ? 0.5 : 0.35);
        var cls = s.kind === 'cutoff' ? 'flicker-cut' : 'flicker';
        var depthN = Math.min(s.line.length, 5);
        for (j = 0; j < depthN; j++) {
          html += '<path class="' + cls + '" opacity="' + (op * (1 - j * 0.15)).toFixed(3) +
            '" d="' + this.arrowPath(s.line[j].from, s.line[j].to, 5) + '"/>';
        }
      }

      // Root candidate arrows: width/opacity by score gap to best.
      if (this.roots.length) {
        var best = this.roots[0];
        var shown = this.roots.slice(0, 7);
        for (i = shown.length - 1; i >= 0; i--) {
          var r = shown[i];
          var gap = Math.min(Math.max(best.score - r.score, 0), 300);
          var w = r.best ? 15 : 11 - 6 * (gap / 300);
          var op2 = r.best ? 0.85 : (r.exact ? 0.45 : 0.3) * (1 - gap / 420);
          if (op2 <= 0.05) continue;
          html += '<path class="' + (r.best ? 'arrow-best' : 'arrow-cand') + '" opacity="' + op2.toFixed(3) +
            '" d="' + this.arrowPath(r.from, r.to, w) + '"/>';
        }
      }

      // PV ghost: step through the best line, one move every 450ms.
      if (this.pv && this.pv.length) {
        if (now - this.pvLast > 450) {
          this.pvLast = now;
          this.pvStep++;
          if (this.pvStep > Math.min(this.pv.length, 6)) this.pvStep = 1;
        }
        for (i = 0; i < this.pvStep && i < this.pv.length; i++) {
          html += '<path class="arrow-pv" opacity="' + (0.5 - i * 0.06).toFixed(2) +
            '" d="' + this.arrowPath(this.pv[i].from, this.pv[i].to, 7) + '"/>';
        }
      }

      // Hint arrow.
      if (this.hint) {
        html += '<path class="arrow-hint" d="' + this.arrowPath(this.hint.from, this.hint.to, 14) + '"/>';
      }

      this.g.innerHTML = html;
    }
  };

  GM.UIOverlay = UIOverlay;
})(GM);
