/* Controls: mode buttons, sliders, game buttons, FEN io, move list, keyboard. */
(function (GM) {
  'use strict';

  var UIControls = {
    init: function (app) {
      this.app = app;
      var $ = function (id) { return document.getElementById(id); };

      // Mode buttons.
      this.modeBtns = {
        eve: $('mode-watch'),
        hveW: $('mode-white'),
        hveB: $('mode-black'),
        hvh: $('mode-2p')
      };
      this.modeBtns.eve.addEventListener('click', function () { app.setMode('eve'); });
      this.modeBtns.hveW.addEventListener('click', function () { app.setMode('hve', GM.WHITE); });
      this.modeBtns.hveB.addEventListener('click', function () { app.setMode('hve', GM.BLACK); });
      this.modeBtns.hvh.addEventListener('click', function () { app.setMode('hvh'); });

      // Sliders.
      var strength = $('strength'), strengthVal = $('strength-val');
      strength.addEventListener('input', function () {
        app.strength = +strength.value;
        strengthVal.textContent = strength.value;
      });
      strength.value = app.strength;
      strengthVal.textContent = app.strength;

      var speed = $('speed'), speedVal = $('speed-val');
      var speedLabel = function (v) {
        if (v >= 92) return 'instant';
        if (v >= 65) return 'fast';
        if (v >= 35) return 'visible';
        return 'slow motion';
      };
      speed.addEventListener('input', function () {
        app.setSpeed(+speed.value);
        speedVal.textContent = speedLabel(+speed.value);
      });
      speed.value = app.speed;
      speedVal.textContent = speedLabel(app.speed);

      // Game buttons.
      $('btn-new').addEventListener('click', function () { app.newGame(); });
      $('btn-flip').addEventListener('click', function () { app.flip(); });
      $('btn-undo').addEventListener('click', function () { app.undo(); });
      $('btn-hint').addEventListener('click', function () { app.hint(); });
      this.moveNowBtn = $('btn-movenow');
      this.moveNowBtn.addEventListener('click', function () { app.stopSearch(); });

      // FEN io.
      var fenInput = $('fen-input'), fenErr = $('fen-error');
      $('btn-fen-load').addEventListener('click', function () {
        var err = app.loadFen(fenInput.value || GM.START_FEN);
        fenErr.textContent = err || '';
      });
      $('btn-fen-copy').addEventListener('click', function () {
        fenInput.value = GM.Notation.toFen(app.displayedPos());
        fenInput.select();
        try { document.execCommand('copy'); } catch (e) { /* clipboard best-effort */ }
        if (navigator.clipboard) navigator.clipboard.writeText(fenInput.value).catch(function () { });
      });

      // Review nav.
      $('nav-start').addEventListener('click', function () { app.review(0); });
      $('nav-back').addEventListener('click', function () { app.reviewStep(-1); });
      $('nav-fwd').addEventListener('click', function () { app.reviewStep(1); });
      $('nav-live').addEventListener('click', function () { app.review(null); });
      document.addEventListener('keydown', function (e) {
        if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;
        if (e.key === 'ArrowLeft') { app.reviewStep(-1); e.preventDefault(); }
        else if (e.key === 'ArrowRight') { app.reviewStep(1); e.preventDefault(); }
        else if (e.key === 'ArrowUp') { app.review(0); e.preventDefault(); }
        else if (e.key === 'ArrowDown') { app.review(null); e.preventDefault(); }
      });

      this.moveListEl = $('move-list');
      this.explainEl = $('explain');
    },

    setThinking: function (on) {
      this.moveNowBtn.classList.toggle('hidden', !on);
      document.getElementById('thinking-dot').classList.toggle('on', on);
    },

    setExplanation: function (html) {
      this.explainEl.innerHTML = html || '<span class="muted">Play a move or let the engine think — it will explain its choice here.</span>';
    },

    syncModeButtons: function () {
      var app = this.app;
      this.modeBtns.eve.classList.toggle('active', app.mode === 'eve');
      this.modeBtns.hveW.classList.toggle('active', app.mode === 'hve' && app.humanColor === GM.WHITE);
      this.modeBtns.hveB.classList.toggle('active', app.mode === 'hve' && app.humanColor === GM.BLACK);
      this.modeBtns.hvh.classList.toggle('active', app.mode === 'hvh');
    },

    syncMoveList: function () {
      var app = this.app, g = app.game;
      var html = '';
      for (var i = 0; i < g.history.length; i += 2) {
        var num = (i / 2) + 1;
        html += '<span class="mv-num">' + num + '.</span>';
        html += this.moveSpan(i);
        if (i + 1 < g.history.length) html += this.moveSpan(i + 1);
      }
      this.moveListEl.innerHTML = html || '<span class="muted">No moves yet</span>';
      var self = this;
      this.moveListEl.querySelectorAll('.mv').forEach(function (el) {
        el.addEventListener('click', function () {
          var ply = +el.getAttribute('data-ply');
          app.review(ply >= app.game.history.length ? null : ply);
        });
      });
      var current = this.moveListEl.querySelector('.mv.current');
      if (current) current.scrollIntoView({ block: 'nearest' });
    },

    moveSpan: function (idx) {
      var app = this.app;
      var ply = idx + 1;
      var isCurrent = app.reviewIdx === null ? ply === app.game.history.length : ply === app.reviewIdx;
      return '<span class="mv' + (isCurrent ? ' current' : '') + '" data-ply="' + ply + '">' +
        app.game.history[idx].san + '</span>';
    }
  };

  GM.UIControls = UIControls;
})(GM);
