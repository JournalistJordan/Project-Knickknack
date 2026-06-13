/* App: wires the engine to the UI. Owns the requestAnimationFrame pump that
   slices the search generator (so the page never freezes), the search event
   queue, the game mode state machine, and the auto-running landing demo. */
(function (GM) {
  'use strict';

  var App = {
    game: null,
    mode: 'eve',            // 'eve' | 'hve' | 'hvh'
    humanColor: GM.WHITE,
    strength: 5,
    speed: 55,              // 0 = slow motion … 100 = instant
    reviewIdx: null,        // null = live; otherwise ply index 0..history.length
    searching: null,        // { gen, ctrl, purpose: 'move'|'hint', fen }
    queue: [],
    engineActiveMs: 0,
    pendingEngineAt: 0,
    eveRestartAt: 0,
    lastExplained: null,

    init: function () {
      var self = this;
      this.statusEl = document.getElementById('status');

      GM.UIBoard.init(document.getElementById('board-wrap'));
      GM.UIBoard.hooks = {
        getMoves: function () { return self.movesForHuman(); },
        onMove: function (from, to, promo) { self.humanMove(from, to, promo); }
      };
      GM.UIOverlay.init(GM.UIBoard);

      GM.UITree.init(document.getElementById('tree-rows'), document.getElementById('ticker'), {
        onSelectPv: function (pv) {
          if (pv && pv.length) GM.UIOverlay.setPv(pv.map(function (m) { return { from: m.from, to: m.to }; }));
        }
      });

      GM.UIStats.init({
        depth: document.getElementById('st-depth'),
        nodes: document.getElementById('st-nodes'),
        nps: document.getElementById('st-nps'),
        tt: document.getElementById('st-tt'),
        eval: document.getElementById('st-eval')
      }, document.getElementById('sparkline'), {
        onSelectPly: function (ply) { self.review(ply); }
      });

      GM.UIControls.init(this);

      this.newGame();
      // Landing state: an engine-vs-engine game already visibly thinking.
      this.setMode('eve');

      requestAnimationFrame(function loop(ts) {
        self.pump(ts);
        requestAnimationFrame(loop);
      });
    },

    // ---- speed mapping ----
    speedParams: function () {
      var v = this.speed;
      if (v >= 92) return { budget: 8, interval: 2048, sampleK: 512, delay: 0 };
      if (v >= 65) return { budget: 5, interval: 512, sampleK: 96, delay: 0 };
      if (v >= 35) return { budget: 2, interval: 64, sampleK: 8, delay: 16 };
      return { budget: 0, interval: 1, sampleK: 1, delay: 40 + (35 - v) / 35 * 240 };
    },

    setSpeed: function (v) {
      this.speed = v;
      var s = this.searching && this.searching.ctrl.search;
      if (s) {
        var p = this.speedParams();
        s.interval = p.interval;
        s.sampleK = p.sampleK;
      }
    },

    // ---- search lifecycle ----
    startSearch: function (purpose) {
      if (this.searching) return;
      var self = this;
      var level = GM.Search.LEVELS[this.strength];
      var p = this.speedParams();
      var keys = this.game.historyKeys();
      var ctrl = {};
      this.engineActiveMs = 0;
      this.searchStepAt = 0;
      var pos = purpose === 'hint' ? GM.Notation.parseFen(GM.Notation.toFen(this.game.pos)) : this.game.pos;
      var gen = GM.Search.run(pos, {
        maxDepth: level.maxDepth,
        timeMs: level.timeMs,
        noiseAmp: level.noiseAmp,
        useNullMove: level.useNullMove,
        checkpointInterval: p.interval,
        sampleK: p.sampleK,
        historyLo: keys.lo,
        historyHi: keys.hi,
        clock: function () { return self.engineActiveMs; },
        emit: function (ev) { self.queue.push(ev); },
        ctrl: ctrl
      });
      this.searching = { gen: gen, ctrl: ctrl, purpose: purpose, fen: GM.Notation.toFen(this.game.pos) };
      this.searchTurn = this.game.pos.turn;   // events may drain after the move is played
      GM.UITree.reset();
      GM.UIOverlay.clear();
      this.syncStatus();
      GM.UIControls.setThinking(true);
    },

    stopSearch: function () {     // "move now": play best found so far
      var s = this.searching && this.searching.ctrl.search;
      if (s) s.stop = true;
    },

    abortSearch: function () {    // discard search entirely
      if (!this.searching) return;
      var s = this.searching.ctrl.search;
      if (s) { s.abort = true; s.stop = true; }
      // run generator to completion synchronously (it unwinds quickly)
      var r;
      while (!(r = this.searching.gen.next()).done) { /* unwind */ }
      this.searching = null;
      this.queue.length = 0;
      GM.UIOverlay.clear();
      GM.UIControls.setThinking(false);
    },

    // ---- the pump ----
    pump: function (ts) {
      var self = this;

      if (this.searching) {
        var p = this.speedParams();
        var t0 = GM.now();
        var done = false, result = null;
        if (p.delay > 0) {
          if (!this.searchStepAt || t0 - this.searchStepAt >= p.delay) {
            this.searchStepAt = t0;
            var r = this.searching.gen.next();
            if (r.done) { done = true; result = r.value; }
          }
        } else {
          do {
            var r2 = this.searching.gen.next();
            if (r2.done) { done = true; result = r2.value; break; }
          } while (GM.now() - t0 < p.budget);
        }
        this.engineActiveMs += GM.now() - t0;

        if (done) {
          var purpose = this.searching.purpose;
          var fen = this.searching.fen;
          this.searching = null;
          GM.UIControls.setThinking(false);
          if (result && !result.aborted) this.onSearchDone(purpose, fen, result);
        }
      } else if (!this.game.result && this.engineTurn() && this.reviewIdx === null) {
        if (!this.pendingEngineAt) this.pendingEngineAt = ts + 450;
        if (ts >= this.pendingEngineAt) {
          this.pendingEngineAt = 0;
          this.startSearch('move');
        }
      } else if (this.game.result && this.mode === 'eve') {
        // Auto-restart the landing demo a few seconds after a game ends.
        if (!this.eveRestartAt) this.eveRestartAt = ts + 6000;
        if (ts >= this.eveRestartAt) {
          this.eveRestartAt = 0;
          this.newGame();
        }
      }

      this.drainQueue();
      GM.UIOverlay.render();
    },

    drainQueue: function () {
      if (!this.queue.length) return;
      var latestStats = null;
      var sloMo = this.speed < 35;
      for (var i = 0; i < this.queue.length; i++) {
        var ev = this.queue[i];
        switch (ev.type) {
          case 'root-move':
            GM.UITree.updateRoot(ev);
            this.updateRootArrows(ev);
            break;
          case 'iter-done':
            GM.UITree.completeIteration(ev);
            if (ev.pv && ev.pv.length) {
              GM.UIOverlay.setPv(ev.pv.map(function (m) { return { from: m.from, to: m.to }; }));
            }
            this.updateEvalDisplay(ev.score);
            break;
          case 'sample':
            GM.UIOverlay.addSample(ev);
            GM.UITree.showLine(ev, sloMo);
            if (ev.kind === 'cutoff') GM.UITree.flashCutoff(ev);
            break;
          case 'stats':
            latestStats = ev;
            break;
        }
      }
      this.queue.length = 0;
      if (latestStats) GM.UIStats.update(latestStats);
    },

    rootsState: {},
    updateRootArrows: function (ev) {
      // Maintain a small sorted candidate list for the board arrows.
      this.rootsState[ev.uci] = {
        from: GM.parseSq(ev.uci.slice(0, 2)),
        to: GM.parseSq(ev.uci.slice(2, 4)),
        score: ev.score, exact: ev.exact, uci: ev.uci
      };
      var arr = [];
      for (var k in this.rootsState) arr.push(this.rootsState[k]);
      arr.sort(function (a, b) { return b.score - a.score; });
      for (var i = 0; i < arr.length; i++) arr[i].best = ev.best ? arr[i].uci === ev.best : i === 0;
      arr.sort(function (a, b) { return (b.best ? 1 : 0) - (a.best ? 1 : 0) || b.score - a.score; });
      GM.UIOverlay.setRoots(arr);
    },

    updateEvalDisplay: function (moverScore) {
      var turn = this.searchTurn !== undefined ? this.searchTurn : this.game.pos.turn;
      var white = turn === GM.WHITE ? moverScore : -moverScore;
      if (Math.abs(white) > GM.Search.MATE_BOUND) {
        var mate = Math.ceil((GM.Search.MATE - Math.abs(white)) / 2) * (white > 0 ? 1 : -1);
        GM.UIStats.setEval(0, mate);
      } else {
        GM.UIStats.setEval(white, null);
      }
    },

    onSearchDone: function (purpose, fen, result) {
      this.rootsState = {};
      if (purpose === 'hint') {
        if (result.move) {
          GM.UIOverlay.setHint({ from: result.move.from, to: result.move.to });
          GM.UIControls.setExplanation(
            '<b>Hint:</b> ' + GM.UIExplain.explain(result, fen));
        }
        return;
      }
      if (!result.move) return;
      var entry = this.game.play(result.move);
      if (!entry) return;
      GM.UIControls.setExplanation(GM.UIExplain.explain(result, fen));
      GM.UIOverlay.clear();
      this.afterMove();
    },

    // ---- game actions ----
    newGame: function (fen) {
      this.abortSearch();
      GM.Search.clearTT();
      try {
        this.game = new GM.Game(fen);
      } catch (e) {
        return e.message;
      }
      this.reviewIdx = null;
      this.pendingEngineAt = 0;
      this.eveRestartAt = 0;
      this.rootsState = {};
      GM.UITree.reset();
      GM.UIOverlay.clear();
      GM.UIStats.reset();
      GM.UIControls.setExplanation('');
      this.renderBoard();
      this.syncAll();
      return null;
    },

    setMode: function (mode, humanColor) {
      // Seamless takeover: switching mode keeps the current game/position.
      this.abortSearch();
      this.mode = mode;
      if (humanColor !== undefined) this.humanColor = humanColor;
      this.pendingEngineAt = 0;
      this.reviewIdx = null;
      if (mode === 'hve' && this.humanColor === GM.BLACK && !GM.UIBoard.flipped) this.flip();
      if (mode === 'hve' && this.humanColor === GM.WHITE && GM.UIBoard.flipped) this.flip();
      this.renderBoard();
      this.syncAll();
    },

    engineTurn: function () {
      if (this.mode === 'eve') return true;
      if (this.mode === 'hve') return this.game.pos.turn !== this.humanColor;
      return false;
    },

    movesForHuman: function () {
      if (this.reviewIdx !== null || this.game.result || this.searching) return [];
      if (this.mode === 'hvh') return this.game.legalMoves();
      if (this.mode === 'hve' && this.game.pos.turn === this.humanColor) return this.game.legalMoves();
      return [];
    },

    humanMove: function (from, to, promo) {
      var entry = this.game.play({ from: from, to: to, promo: promo });
      if (!entry) return;
      GM.UIOverlay.clear();
      GM.UIControls.setExplanation('');
      this.afterMove();
    },

    afterMove: function () {
      this.pendingEngineAt = 0;
      this.renderBoard();
      this.syncAll();
    },

    undo: function () {
      this.abortSearch();
      this.game.undo();
      // In human-vs-engine, also take back the engine's reply so it's the human's turn again.
      if (this.mode === 'hve' && this.game.history.length && this.game.pos.turn !== this.humanColor) {
        this.game.undo();
      }
      this.reviewIdx = null;
      this.pendingEngineAt = 0;
      GM.UIOverlay.clear();
      GM.UIControls.setExplanation('');
      this.renderBoard();
      this.syncAll();
    },

    hint: function () {
      if (this.searching || this.game.result) return;
      if (this.mode === 'hve' && this.game.pos.turn !== this.humanColor) return;
      this.startSearch('hint');
    },

    flip: function () {
      GM.UIBoard.setFlipped(!GM.UIBoard.flipped);
      this.renderBoard();
    },

    loadFen: function (fen) {
      var err = this.newGame(fen.trim());
      if (!err) this.syncAll();
      return err;
    },

    // ---- review navigation ----
    review: function (ply) {
      if (ply === null || ply >= this.game.history.length) {
        this.reviewIdx = null;
      } else {
        this.reviewIdx = Math.max(0, ply);
      }
      this.renderBoard();
      this.syncAll();
    },

    reviewStep: function (delta) {
      var cur = this.reviewIdx === null ? this.game.history.length : this.reviewIdx;
      this.review(cur + delta);
    },

    displayedPos: function () {
      if (this.reviewIdx === null) return this.game.pos;
      if (this.reviewIdx === 0) return GM.Notation.parseFen(this.game.startFen);
      return GM.Notation.parseFen(this.game.history[this.reviewIdx - 1].fenAfter);
    },

    renderBoard: function () {
      var pos = this.displayedPos();
      var lastIdx = this.reviewIdx === null ? this.game.history.length - 1 : this.reviewIdx - 1;
      var last = lastIdx >= 0 ? this.game.history[lastIdx].move : null;
      GM.UIBoard.render(pos, {
        lastMove: last ? { from: last.from, to: last.to } : null,
        checkSq: pos.inCheck && pos.inCheck() ? pos.kingSq[pos.turn >> 3] : -1
      });
      GM.UIOverlay.enabled = this.reviewIdx === null;
    },

    // ---- status & sync ----
    syncAll: function () {
      this.syncStatus();
      GM.UIControls.syncMoveList();
      var evals = this.game.history.map(function (h) { return h.evalCp; });
      GM.UIStats.drawSparkline(evals, this.reviewIdx === null ? this.game.history.length : this.reviewIdx);
    },

    syncStatus: function () {
      var g = this.game, text;
      if (g.result) {
        if (g.result.kind === 'mate') {
          text = 'Checkmate — ' + (g.result.winner === GM.WHITE ? 'White' : 'Black') + ' wins';
          if (this.mode === 'eve') text += ' · new demo game starting…';
        } else {
          text = 'Draw — ' + g.result.reason;
          if (this.mode === 'eve') text += ' · new demo game starting…';
        }
      } else {
        var side = g.pos.turn === GM.WHITE ? 'White' : 'Black';
        var who;
        if (this.mode === 'eve') who = 'engine';
        else if (this.mode === 'hvh') who = 'human';
        else who = g.pos.turn === this.humanColor ? 'you' : 'engine';
        text = 'Move ' + g.pos.fullmove + ' — ' + side + ' to play (' + who + ')';
        if (this.searching && this.searching.purpose === 'move') text += ' · thinking…';
        else if (who === 'you') text = 'Your move — you play ' + (this.humanColor === GM.WHITE ? 'White' : 'Black');
      }
      if (this.reviewIdx !== null) {
        text = (this.reviewIdx === 0 ? 'Reviewing start position' :
          'Reviewing move ' + Math.ceil(this.reviewIdx / 2) + ' of ' + Math.ceil(g.history.length / 2)) +
          ' — use ◀ ▶ or click a move · ' + (g.result ? text : 'press Live to return');
      }
      this.statusEl.textContent = text;
      GM.UIControls.syncModeButtons();
    }
  };

  GM.App = App;
})(GM);
