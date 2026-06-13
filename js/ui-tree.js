/* Search-tree pane: one row per root move with a live eval bar, node count and
   pruning flashes; rows re-sort with FLIP animations as deepening re-ranks them.
   Plus the slow-motion "line ticker" showing the line being explored. */
(function (GM) {
  'use strict';

  var UITree = {
    rows: {},        // uci -> { el, data }
    order: [],
    bestUci: null,

    init: function (container, ticker, hooks) {
      this.container = container;
      this.ticker = ticker;
      this.hooks = hooks || {};   // onSelectPv(pv)
      this.reset();
    },

    reset: function () {
      this.container.innerHTML = '';
      this.rows = {};
      this.order = [];
      this.bestUci = null;
      this.ticker.textContent = '';
      this.tickerFade = 0;
    },

    scoreText: function (score, exact) {
      var s;
      if (score > GM.Search.MATE_BOUND) s = '#' + Math.ceil((GM.Search.MATE - score) / 2);
      else if (score < -GM.Search.MATE_BOUND) s = '-#' + Math.ceil((GM.Search.MATE + score) / 2);
      else s = (score > 0 ? '+' : '') + (score / 100).toFixed(2);
      return exact ? s : '≤ ' + s;
    },

    ensureRow: function (uci, san) {
      if (this.rows[uci]) return this.rows[uci];
      var el = document.createElement('div');
      el.className = 'tree-row';
      el.innerHTML =
        '<span class="tr-san"></span>' +
        '<span class="tr-bar"><span class="tr-bar-neg"></span><span class="tr-bar-pos"></span></span>' +
        '<span class="tr-score"></span>' +
        '<span class="tr-nodes"></span>';
      var self = this;
      el.addEventListener('click', function () {
        var data = self.rows[uci].data;
        if (self.hooks.onSelectPv) self.hooks.onSelectPv(data.pv || null, uci);
        self.container.querySelectorAll('.tree-row.pinned').forEach(function (r) { r.classList.remove('pinned'); });
        el.classList.add('pinned');
      });
      this.container.appendChild(el);
      var row = { el: el, data: { uci: uci, san: san, score: -Infinity, nodes: 0, pruned: 0, exact: false, pv: null } };
      row.el.querySelector('.tr-san').textContent = san;
      this.rows[uci] = row;
      this.order.push(uci);
      return row;
    },

    updateRoot: function (ev) {
      var row = this.ensureRow(ev.uci, ev.san);
      row.data.score = ev.score;
      row.data.exact = ev.exact;
      row.data.nodes = ev.nodes;
      if (ev.pv) row.data.pv = ev.pv;
      this.bestUci = ev.best;
      this.renderRow(row);
      this.markBest();
    },

    renderRow: function (row) {
      var d = row.data;
      row.el.querySelector('.tr-score').textContent = d.score === -Infinity ? '·' : this.scoreText(d.score, d.exact);
      row.el.querySelector('.tr-nodes').textContent = d.nodes ? compact(d.nodes) + (d.pruned ? ' ✂' + compact(d.pruned) : '') : '';
      row.el.classList.toggle('inexact', !d.exact);
      var clamped = Math.max(-500, Math.min(500, d.score === -Infinity ? 0 : Math.max(-500, Math.min(500, d.score))));
      var pos = row.el.querySelector('.tr-bar-pos'), neg = row.el.querySelector('.tr-bar-neg');
      if (clamped >= 0) { pos.style.width = (clamped / 500 * 50) + '%'; neg.style.width = '0'; }
      else { neg.style.width = (-clamped / 500 * 50) + '%'; pos.style.width = '0'; }
    },

    markBest: function () {
      for (var uci in this.rows) {
        this.rows[uci].el.classList.toggle('best', uci === this.bestUci);
      }
    },

    /* End of an iteration: refresh all rows from authoritative data and
       re-sort with a FLIP animation. */
    completeIteration: function (ev) {
      var self = this;
      // First: record old positions.
      var oldTop = {};
      ev.roots.forEach(function (r) {
        var row = self.ensureRow(r.uci, r.san);
        oldTop[r.uci] = row.el.offsetTop;
      });
      // Update data + DOM order (ev.roots already sorted by score).
      ev.roots.forEach(function (r) {
        var row = self.rows[r.uci];
        row.data.score = r.score; row.data.exact = r.exact; row.data.nodes = r.nodes;
        self.renderRow(row);
        self.container.appendChild(row.el); // re-append in sorted order
      });
      this.bestUci = ev.best;
      this.markBest();
      // FLIP: animate from old offset to new.
      ev.roots.forEach(function (r) {
        var row = self.rows[r.uci];
        var delta = oldTop[r.uci] - row.el.offsetTop;
        if (!delta) return;
        row.el.style.transition = 'none';
        row.el.style.transform = 'translateY(' + delta + 'px)';
        requestAnimationFrame(function () {
          row.el.style.transition = 'transform 220ms ease';
          row.el.style.transform = '';
        });
      });
    },

    flashCutoff: function (ev) {
      var row = ev.rootUci && this.rows[ev.rootUci];
      if (!row) return;
      row.data.pruned++;
      row.el.classList.remove('cut-flash');
      void row.el.offsetWidth;
      row.el.classList.add('cut-flash');
      this.renderRow(row);
    },

    showLine: function (ev, sloMo) {
      if (!sloMo && ev.kind !== 'cutoff') return;
      var parts = [];
      for (var i = 0; i < ev.line.length && i < 8; i++) {
        parts.push(GM.sqName(ev.line[i].from) + '–' + GM.sqName(ev.line[i].to));
      }
      this.ticker.textContent = parts.join(' · ') + (ev.kind === 'cutoff' ? '  ✂ pruned (β cutoff)' : '');
      this.ticker.classList.toggle('cut', ev.kind === 'cutoff');
    }
  };

  function compact(n) {
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
    return '' + n;
  }

  GM.UITree = UITree;
})(GM);
