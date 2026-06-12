/* Search: iterative-deepening negamax alpha-beta written as a JS generator.
   The generator yields a checkpoint every ctrl.interval nodes; the UI pumps it
   under a requestAnimationFrame time budget, so the tab never freezes and a
   slow-motion slider can stretch the search out to human speed.
   Search progress streams out through opts.emit(event). DOM-free. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE;
  var PAWN = GM.PAWN, KING = GM.KING;

  var INF = 1000000;
  var MATE = 100000;
  var MATE_BOUND = MATE - 1000;

  // Transposition table (module-level, reused across searches; key-verified).
  var TT_SIZE = 1 << 20, TT_MASK = TT_SIZE - 1;
  var ttKeyLo = new Int32Array(TT_SIZE);
  var ttKeyHi = new Int32Array(TT_SIZE);
  var ttDepth = new Int8Array(TT_SIZE);
  var ttFlag = new Int8Array(TT_SIZE);     // 0 empty, 1 exact, 2 lower, 3 upper
  var ttScore = new Int32Array(TT_SIZE);
  var ttMove = new Int32Array(TT_SIZE);    // packed from | to<<8 | promo<<16

  function clearTT() {
    ttFlag.fill(0);
  }

  function packMove(m) { return m.from | (m.to << 8) | (m.promo << 16); }

  var MVV = [0, 100, 320, 330, 500, 900, 20000];

  function hasNonPawnMaterial(pos, color) {
    var b = pos.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      var p = b[sq];
      if (p && GM.colorOf(p) === color) {
        var t = GM.typeOf(p);
        if (t !== PAWN && t !== KING) return true;
      }
    }
    return false;
  }

  function Search(pos, opts) {
    this.pos = pos;
    this.opts = opts;
    this.emit = opts.emit || function () { };
    // Pluggable clock: the UI passes accumulated *engine* time so that
    // slow-motion mode doesn't burn the time budget while throttled.
    this.clock = opts.clock || GM.now;
    this.interval = opts.checkpointInterval || 2048;
    this.sampleK = opts.sampleK || 512;
    this.noiseAmp = opts.noiseAmp || 0;
    this.useNull = opts.useNullMove !== false;
    this.stop = false;     // finish gracefully with last completed iteration
    this.abort = false;    // discard everything (game reset / takeback)

    this.nodes = 0; this.qnodes = 0; this.seldepth = 0;
    this.ttProbes = 0; this.ttHits = 0; this.cutoffs = 0;
    this.killers = [];
    this.history = new Int32Array(16 * 128);
    this.moveStack = [];   // moves from root to current node (for sample events)
    this.rootIdx = 0;

    // Repetition keys: game history (passed in) + current search path.
    this.keysLo = (opts.historyLo || []).slice();
    this.keysHi = (opts.historyHi || []).slice();
  }

  Search.prototype.evalNoise = function () {
    if (!this.noiseAmp) return 0;
    // Deterministic per-position noise so displayed evals don't jitter.
    var x = (this.pos.hashLo ^ (this.pos.hashHi << 7)) >>> 0;
    x = (x * 2654435761) >>> 0;
    return (x >>> 8) % (2 * this.noiseAmp + 1) - this.noiseAmp;
  };

  Search.prototype.evalForTurn = function () {
    var e = GM.Eval.evaluate(this.pos) + this.evalNoise();
    return this.pos.turn === WHITE ? e : -e;
  };

  Search.prototype.isRepetition = function () {
    // Compare against prior keys (side-to-move is baked into the hash).
    // Only positions since the last irreversible move can repeat.
    var lo = this.pos.hashLo, hi = this.pos.hashHi;
    var n = this.keysLo.length;
    var limit = Math.max(0, n - this.pos.halfmove);
    for (var i = n - 2; i >= limit; i -= 2) {
      if (this.keysLo[i] === lo && this.keysHi[i] === hi) return true;
    }
    return false;
  };

  Search.prototype.orderMoves = function (moves, ttBest, ply) {
    var killers = this.killers[ply] || [0, 0];
    var scores = new Array(moves.length);
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i], packed = packMove(m), s = 0;
      if (packed === ttBest) s = 1 << 30;
      else if (m.captured) s = 1000000 + MVV[GM.typeOf(m.captured)] * 16 - GM.typeOf(m.piece);
      else if (m.promo) s = 1000000 + MVV[m.promo];
      else if (packed === killers[0]) s = 900000;
      else if (packed === killers[1]) s = 899000;
      else s = Math.min(this.history[m.piece * 128 + m.to], 800000);
      scores[i] = s;
    }
    return scores;
  };

  // Quiescence: synchronous (no yields) — bounded and fast.
  Search.prototype.qsearch = function (alpha, beta, ply) {
    this.qnodes++;
    if (ply > this.seldepth) this.seldepth = ply;
    var pos = this.pos;

    var stand = this.evalForTurn();
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (ply > 40) return stand;

    var moves = GM.MoveGen.generatePseudo(pos);
    // Captures and queen promotions only, MVV-LVA order.
    var caps = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      if (m.captured || m.promo === GM.QUEEN) {
        m._s = (m.captured ? MVV[GM.typeOf(m.captured)] * 16 - GM.typeOf(m.piece) : 0) + (m.promo ? 900 : 0);
        caps.push(m);
      }
    }
    caps.sort(function (a, b) { return b._s - a._s; });

    var best = stand;
    for (i = 0; i < caps.length; i++) {
      var mv = caps[i];
      var undo = pos.makeMove(mv);
      if (pos.isSquareAttacked(pos.kingSq[GM.colorOf(mv.piece) >> 3], pos.turn)) {
        pos.unmakeMove(mv, undo);
        continue;
      }
      var score = -this.qsearch(-beta, -alpha, ply + 1);
      pos.unmakeMove(mv, undo);
      if (score > best) best = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }
    return best;
  };

  Search.prototype.negamax = function* (depth, alpha, beta, ply, nullOk) {
    var self = this, pos = this.pos;
    if (this.stop) return 0;

    this.nodes++;
    if (this.nodes % this.interval === 0) {
      this.checkTime();
      this.emitStats();
      yield;
      if (this.stop) return 0;
    }
    if (ply > this.seldepth) this.seldepth = ply;

    // Draws detectable inside the search.
    if (this.isRepetition()) return 0;
    if (pos.halfmove >= 100) return 0;

    var inChk = pos.inCheck();
    if (inChk && depth < 60) depth++;   // check extension
    if (depth <= 0) return this.qsearch(alpha, beta, ply);

    // Transposition table probe.
    var alphaOrig = alpha;
    var idx = (pos.hashLo & TT_MASK) >>> 0;
    var ttBest = 0;
    this.ttProbes++;
    if (ttFlag[idx] && ttKeyLo[idx] === pos.hashLo && ttKeyHi[idx] === pos.hashHi) {
      this.ttHits++;
      ttBest = ttMove[idx];
      if (ttDepth[idx] >= depth) {
        var ttVal = ttScore[idx];
        if (ttVal > MATE_BOUND) ttVal -= ply; else if (ttVal < -MATE_BOUND) ttVal += ply;
        var f = ttFlag[idx];
        if (f === 1) return ttVal;
        if (f === 2 && ttVal > alpha) alpha = ttVal;
        else if (f === 3 && ttVal < beta) beta = ttVal;
        if (alpha >= beta) return ttVal;
      }
    }

    // Null-move pruning.
    if (nullOk && this.useNull && !inChk && depth >= 3 && hasNonPawnMaterial(pos, pos.turn)) {
      var nUndo = pos.makeNull();
      this.keysLo.push(pos.hashLo); this.keysHi.push(pos.hashHi);
      var nScore = -(yield* this.negamax(depth - 3, -beta, -beta + 1, ply + 1, false));
      this.keysLo.pop(); this.keysHi.pop();
      pos.unmakeNull(nUndo);
      if (this.stop) return 0;
      if (nScore >= beta) return beta;
    }

    var moves = GM.MoveGen.generatePseudo(pos);
    var scores = this.orderMoves(moves, ttBest, ply);

    var bestScore = -INF, bestPacked = 0, legalCount = 0;

    for (var i = 0; i < moves.length; i++) {
      // Selection sort: pick the highest-scored remaining move.
      var maxIdx = i;
      for (var j = i + 1; j < moves.length; j++) if (scores[j] > scores[maxIdx]) maxIdx = j;
      var tm = moves[i]; moves[i] = moves[maxIdx]; moves[maxIdx] = tm;
      var ts = scores[i]; scores[i] = scores[maxIdx]; scores[maxIdx] = ts;
      var m = moves[i];

      var undo = pos.makeMove(m);
      if (pos.isSquareAttacked(pos.kingSq[GM.colorOf(m.piece) >> 3], pos.turn)) {
        pos.unmakeMove(m, undo);
        continue;
      }
      legalCount++;
      this.moveStack.push(m);
      this.keysLo.push(pos.hashLo); this.keysHi.push(pos.hashHi);

      this.maybeSample('explore');
      var score = -(yield* this.negamax(depth - 1, -beta, -alpha, ply + 1, true));

      this.keysLo.pop(); this.keysHi.pop();
      this.moveStack.pop();
      pos.unmakeMove(m, undo);
      if (this.stop) return 0;

      if (score > bestScore) { bestScore = score; bestPacked = packMove(m); }
      if (score > alpha) alpha = score;
      if (alpha >= beta) {
        this.cutoffs++;
        if (!m.captured && !m.promo) {
          var k = this.killers[ply] || (this.killers[ply] = [0, 0]);
          var packed = packMove(m);
          if (k[0] !== packed) { k[1] = k[0]; k[0] = packed; }
          this.history[m.piece * 128 + m.to] += depth * depth;
        }
        this.maybeSample('cutoff', m);
        break;
      }
    }

    if (legalCount === 0) return inChk ? -(MATE - ply) : 0;

    // Store (mate scores made node-relative).
    var stored = bestScore;
    if (stored > MATE_BOUND) stored += ply; else if (stored < -MATE_BOUND) stored -= ply;
    ttKeyLo[idx] = pos.hashLo; ttKeyHi[idx] = pos.hashHi;
    ttDepth[idx] = depth;
    ttScore[idx] = stored;
    ttMove[idx] = bestPacked;
    ttFlag[idx] = bestScore <= alphaOrig ? 3 : bestScore >= beta ? 2 : 1;

    return bestScore;
  };

  Search.prototype.maybeSample = function (kind, cutMove) {
    var k = kind === 'cutoff' ? Math.max(1, this.sampleK >> 3) : this.sampleK;
    var counter = kind === 'cutoff' ? this.cutoffs : this.nodes;
    if (counter % k !== 0) return;
    var line = [];
    for (var i = 0; i < this.moveStack.length && i < 12; i++) {
      var m = this.moveStack[i];
      line.push({ from: m.from, to: m.to });
    }
    if (kind === 'cutoff' && cutMove) line.push({ from: cutMove.from, to: cutMove.to });
    this.emit({ type: 'sample', kind: kind, rootIdx: this.rootIdx, rootUci: this.rootUci, line: line, ply: line.length });
  };

  Search.prototype.checkTime = function () {
    if (this.opts.timeMs && this.clock() - this.startTime > this.opts.timeMs) this.stop = true;
  };

  Search.prototype.emitStats = function () {
    this.emit({
      type: 'stats',
      nodes: this.nodes, qnodes: this.qnodes,
      depth: this.curDepth, seldepth: this.seldepth,
      ttProbes: this.ttProbes, ttHits: this.ttHits,
      cutoffs: this.cutoffs,
      timeMs: this.clock() - this.startTime
    });
  };

  // Extract the principal variation by walking TT best moves from the current position.
  Search.prototype.extractPv = function (firstMove, maxLen) {
    var pos = this.pos;
    var pv = [];
    var undos = [], made = [];
    var move = firstMove;
    for (var step = 0; step < maxLen; step++) {
      var legal = GM.MoveGen.generateLegal(pos);
      var chosen = null;
      if (step === 0) {
        chosen = move;
      } else {
        var idx = (pos.hashLo & TT_MASK) >>> 0;
        if (!ttFlag[idx] || ttKeyLo[idx] !== pos.hashLo || ttKeyHi[idx] !== pos.hashHi) break;
        var packed = ttMove[idx];
        for (var i = 0; i < legal.length; i++) {
          if (packMove(legal[i]) === packed) { chosen = legal[i]; break; }
        }
      }
      if (!chosen) break;
      pv.push({
        uci: GM.Notation.toUci(chosen),
        san: GM.Notation.toSan(pos, chosen, legal),
        from: chosen.from, to: chosen.to
      });
      made.push(chosen);
      undos.push(pos.makeMove(chosen));
      // Avoid PV loops through repeated positions.
      if (pv.length > 2 && this.isRepetition()) { break; }
    }
    for (i = made.length - 1; i >= 0; i--) pos.unmakeMove(made[i], undos[i]);
    return pv;
  };

  /* The main entry: returns a generator. Exhaust it (gen.next() until done)
     to search; the return value is the result object. */
  function* run(pos, opts) {
    opts = opts || {};
    var s = new Search(pos, opts);
    if (opts.ctrl) opts.ctrl.search = s;   // expose live handles (stop/abort/interval) to the UI
    s.startTime = s.clock();

    var rootMoves = GM.MoveGen.generateLegal(pos);
    var legalAtRoot = GM.MoveGen.generateLegal(pos);
    var roots = [];
    for (var i = 0; i < rootMoves.length; i++) {
      roots.push({
        move: rootMoves[i],
        uci: GM.Notation.toUci(rootMoves[i]),
        san: GM.Notation.toSan(pos, rootMoves[i], legalAtRoot),
        score: -INF, exact: false, nodes: 0
      });
    }
    if (!roots.length) return { move: null, score: pos.inCheck() ? -MATE : 0, pv: [], depth: 0, nodes: 0, rootScores: [] };

    var maxDepth = opts.maxDepth || 6;
    var best = null;
    var lastCompleted = null;

    for (var depth = 1; depth <= maxDepth && !s.stop && !s.abort; depth++) {
      s.curDepth = depth;
      s.emit({ type: 'iter-start', depth: depth, total: roots.length });

      var alpha = -INF, beta = INF;
      var iterBest = null;
      var completedAll = true;

      for (i = 0; i < roots.length; i++) {
        var r = roots[i];
        s.rootIdx = i;
        s.rootUci = r.uci;
        var nodesBefore = s.nodes + s.qnodes;

        var undo = pos.makeMove(r.move);
        s.moveStack.push(r.move);
        s.keysLo.push(pos.hashLo); s.keysHi.push(pos.hashHi);
        var alphaBefore = alpha;
        var score = -(yield* s.negamax(depth - 1, -beta, -alpha, 1, true));
        s.keysLo.pop(); s.keysHi.pop();
        s.moveStack.pop();
        pos.unmakeMove(r.move, undo);

        if (s.stop || s.abort) { completedAll = false; break; }

        r.score = score;
        r.exact = score > alphaBefore;
        r.nodes += (s.nodes + s.qnodes) - nodesBefore;
        r.depth = depth;

        if (score > alpha) {
          alpha = score;
          iterBest = r;
          r.pv = s.extractPv(r.move, depth + 4);
        }
        s.emit({
          type: 'root-move', depth: depth, idx: i, total: roots.length,
          uci: r.uci, san: r.san, score: score, exact: r.exact,
          nodes: r.nodes, best: iterBest ? iterBest.uci : null,
          pv: r.pv || null
        });
        s.checkTime();
      }

      if (iterBest && (completedAll || !lastCompleted)) {
        best = iterBest;
        lastCompleted = {
          move: best.move, uci: best.uci, san: best.san,
          score: alpha, pv: best.pv || s.extractPv(best.move, depth + 4), depth: depth
        };
      }

      if (completedAll) {
        // Re-sort for next iteration (previous-score ordering) — exact scores first.
        roots.sort(function (a, b) { return b.score - a.score; });
        s.emit({
          type: 'iter-done', depth: depth,
          best: lastCompleted ? lastCompleted.uci : null,
          san: lastCompleted ? lastCompleted.san : null,
          score: lastCompleted ? lastCompleted.score : 0,
          pv: lastCompleted ? lastCompleted.pv : [],
          nodes: s.nodes + s.qnodes, timeMs: s.clock() - s.startTime,
          roots: roots.map(function (r) { return { uci: r.uci, san: r.san, score: r.score, exact: r.exact, nodes: r.nodes }; })
        });
      }

      // Stop early on forced mate or if over half the time budget is gone.
      if (lastCompleted && Math.abs(lastCompleted.score) > MATE_BOUND && depth >= 3) break;
      if (opts.timeMs && s.clock() - s.startTime > opts.timeMs * 0.5) break;
    }

    if (s.abort) return { aborted: true };

    var result = lastCompleted || {
      move: roots[0].move, uci: roots[0].uci, san: roots[0].san,
      score: 0, pv: [], depth: 0
    };
    result.nodes = s.nodes + s.qnodes;
    result.timeMs = s.clock() - s.startTime;
    result.rootScores = roots.map(function (r) {
      return { uci: r.uci, san: r.san, score: r.score, exact: r.exact, nodes: r.nodes };
    }).sort(function (a, b) { return b.score - a.score; });
    s.emitStats();
    s.emit({ type: 'done', uci: result.uci, san: result.san, score: result.score, pv: result.pv, depth: result.depth, nodes: result.nodes, timeMs: result.timeMs, rootScores: result.rootScores });
    return result;
  }

  // Strength presets (slider 1-8).
  var LEVELS = {
    1: { maxDepth: 2, timeMs: 300, noiseAmp: 150, useNullMove: false },
    2: { maxDepth: 3, timeMs: 400, noiseAmp: 100, useNullMove: false },
    3: { maxDepth: 4, timeMs: 600, noiseAmp: 40, useNullMove: false },
    4: { maxDepth: 5, timeMs: 900, noiseAmp: 15, useNullMove: true },
    5: { maxDepth: 6, timeMs: 1500, noiseAmp: 0, useNullMove: true },
    6: { maxDepth: 8, timeMs: 2500, noiseAmp: 0, useNullMove: true },
    7: { maxDepth: 10, timeMs: 4000, noiseAmp: 0, useNullMove: true },
    8: { maxDepth: 64, timeMs: 6000, noiseAmp: 0, useNullMove: true }
  };

  GM.Search = { run: run, clearTT: clearTT, LEVELS: LEVELS, MATE: MATE, MATE_BOUND: MATE_BOUND };
})(GM);
