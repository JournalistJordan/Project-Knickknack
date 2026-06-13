/* Game layer: move history, SAN record, draw/result detection, undo. DOM-free. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE, BLACK = GM.BLACK;
  var PAWN = GM.PAWN, KNIGHT = GM.KNIGHT, BISHOP = GM.BISHOP;

  function Game(fen) {
    this.startFen = fen || GM.START_FEN;
    this.pos = GM.Notation.parseFen(this.startFen);
    this.history = [];   // { move, undo, san, uci, fenAfter, hashLo, hashHi, evalCp }
    this.result = null;  // { kind: 'mate'|'draw'|'resign', winner?, reason }
    this.checkResult();
  }

  Game.prototype.legalMoves = function () {
    return this.result ? [] : GM.MoveGen.generateLegal(this.pos);
  };

  Game.prototype.play = function (move) {
    if (this.result) return null;
    var legal = GM.MoveGen.generateLegal(this.pos);
    var found = null;
    for (var i = 0; i < legal.length; i++) {
      var m = legal[i];
      if (m.from === move.from && m.to === move.to && m.promo === (move.promo | 0)) { found = m; break; }
    }
    if (!found) return null;

    var san = GM.Notation.toSan(this.pos, found, legal);
    var undo = this.pos.makeMove(found);
    var entry = {
      move: found, undo: undo, san: san, uci: GM.Notation.toUci(found),
      fenAfter: GM.Notation.toFen(this.pos),
      hashLo: this.pos.hashLo, hashHi: this.pos.hashHi,
      evalCp: GM.Eval.evaluate(this.pos)
    };
    this.history.push(entry);
    this.checkResult();
    return entry;
  };

  Game.prototype.playUci = function (uci) {
    return this.play({
      from: GM.parseSq(uci.slice(0, 2)),
      to: GM.parseSq(uci.slice(2, 4)),
      promo: uci.length > 4 ? GM.CHAR_PIECES[uci[4]] : 0
    });
  };

  Game.prototype.undo = function () {
    var entry = this.history.pop();
    if (!entry) return null;
    this.pos.unmakeMove(entry.move, entry.undo);
    this.result = null;
    return entry;
  };

  // Zobrist keys of every position so far (for the search's repetition check).
  Game.prototype.historyKeys = function () {
    var lo = [], hi = [];
    var start = GM.Notation.parseFen(this.startFen);
    lo.push(start.hashLo); hi.push(start.hashHi);
    for (var i = 0; i < this.history.length; i++) {
      lo.push(this.history[i].hashLo); hi.push(this.history[i].hashHi);
    }
    return { lo: lo, hi: hi };
  };

  Game.prototype.checkResult = function () {
    var pos = this.pos;

    if (GM.MoveGen.generateLegal(pos).length === 0) {
      this.result = pos.inCheck()
        ? { kind: 'mate', winner: pos.turn ^ 8, reason: 'checkmate' }
        : { kind: 'draw', reason: 'stalemate' };
      return;
    }

    if (pos.halfmove >= 100) {
      this.result = { kind: 'draw', reason: 'fifty-move rule' };
      return;
    }

    // Threefold repetition: current position occurred 3+ times.
    var count = 1;
    var limit = Math.max(0, this.history.length - pos.halfmove);
    for (var i = this.history.length - 2; i >= limit; i--) {
      if (this.history[i].hashLo === pos.hashLo && this.history[i].hashHi === pos.hashHi) count++;
    }
    // Also compare with the start position.
    if (this.history.length && pos.halfmove >= this.history.length) {
      var start = GM.Notation.parseFen(this.startFen);
      if (start.hashLo === pos.hashLo && start.hashHi === pos.hashHi) count++;
    }
    if (count >= 3) {
      this.result = { kind: 'draw', reason: 'threefold repetition' };
      return;
    }

    // Insufficient material: K v K, K+minor v K, KB v KB (same-colored bishops).
    var minors = [], pawnsOrMajors = 0, bishopColors = [];
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      var p = pos.board[sq];
      if (!p) continue;
      var t = GM.typeOf(p);
      if (t === GM.KING) continue;
      if (t === KNIGHT || t === BISHOP) {
        minors.push(p);
        if (t === BISHOP) bishopColors.push(((sq >> 4) + (sq & 7)) & 1);
      } else {
        pawnsOrMajors++;
      }
    }
    if (!pawnsOrMajors) {
      var insufficient =
        minors.length === 0 ||
        minors.length === 1 ||
        (minors.length === 2 && bishopColors.length === 2 &&
          GM.colorOf(minors[0]) !== GM.colorOf(minors[1]) && bishopColors[0] === bishopColors[1]);
      if (insufficient) {
        this.result = { kind: 'draw', reason: 'insufficient material' };
        return;
      }
    }

    this.result = null;
  };

  // Material on the board, white-positive (for capture-fact explanations).
  Game.prototype.materialBalance = function () {
    var bal = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      var p = this.pos.board[sq];
      if (!p) continue;
      var v = GM.Eval.MATERIAL[GM.typeOf(p)];
      bal += GM.colorOf(p) === WHITE ? v : -v;
    }
    return bal;
  };

  GM.Game = Game;
})(GM);
