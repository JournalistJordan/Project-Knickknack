/* Board state: 0x88 mailbox with make/unmake and attack detection.
   DOM-free. The Zobrist hash is updated incrementally inside makeMove. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE, BLACK = GM.BLACK;
  var PAWN = GM.PAWN, KNIGHT = GM.KNIGHT, BISHOP = GM.BISHOP, ROOK = GM.ROOK, QUEEN = GM.QUEEN, KING = GM.KING;

  // Bits to KEEP in castleRights when a move touches a square.
  var CASTLE_MASK = new Int8Array(128).fill(15);
  CASTLE_MASK[GM.parseSq('a1')] = 15 - GM.CASTLE_WQ;
  CASTLE_MASK[GM.parseSq('h1')] = 15 - GM.CASTLE_WK;
  CASTLE_MASK[GM.parseSq('e1')] = 15 - GM.CASTLE_WK - GM.CASTLE_WQ;
  CASTLE_MASK[GM.parseSq('a8')] = 15 - GM.CASTLE_BQ;
  CASTLE_MASK[GM.parseSq('h8')] = 15 - GM.CASTLE_BK;
  CASTLE_MASK[GM.parseSq('e8')] = 15 - GM.CASTLE_BK - GM.CASTLE_BQ;

  function Board() {
    this.board = new Int8Array(128);
    this.turn = WHITE;
    this.castleRights = 0;
    this.epSquare = -1;       // square behind a double-pushed pawn, or -1
    this.halfmove = 0;
    this.fullmove = 1;
    this.kingSq = [0, 0];     // [white, black]
    this.hashLo = 0;
    this.hashHi = 0;
  }

  Board.prototype.colorIdx = function (color) { return color >> 3; };

  Board.prototype.rehash = function () {
    var h = GM.Zobrist.compute(this);
    this.hashLo = h.lo; this.hashHi = h.hi;
  };

  Board.prototype.hashKey = function () {
    return this.hashLo + ',' + this.hashHi;
  };

  // Is `sq` attacked by side `byColor`?
  Board.prototype.isSquareAttacked = function (sq, byColor) {
    var b = this.board, i, t, p, target;

    // Pawns (white pawns attack upward, so a white attacker sits below sq).
    if (byColor === WHITE) {
      t = sq - 15; if (!(t & 0x88) && b[t] === (WHITE | PAWN)) return true;
      t = sq - 17; if (!(t & 0x88) && b[t] === (WHITE | PAWN)) return true;
    } else {
      t = sq + 15; if (!(t & 0x88) && b[t] === (BLACK | PAWN)) return true;
      t = sq + 17; if (!(t & 0x88) && b[t] === (BLACK | PAWN)) return true;
    }

    for (i = 0; i < 8; i++) {
      t = sq + GM.KNIGHT_DELTAS[i];
      if (!(t & 0x88) && b[t] === (byColor | KNIGHT)) return true;
      t = sq + GM.KING_DELTAS[i];
      if (!(t & 0x88) && b[t] === (byColor | KING)) return true;
    }

    // Sliding attacks.
    for (i = 0; i < 4; i++) {
      var d = GM.BISHOP_DELTAS[i];
      for (t = sq + d; !(t & 0x88); t += d) {
        p = b[t];
        if (!p) continue;
        if (GM.colorOf(p) === byColor) {
          target = GM.typeOf(p);
          if (target === BISHOP || target === QUEEN) return true;
        }
        break;
      }
      d = GM.ROOK_DELTAS[i];
      for (t = sq + d; !(t & 0x88); t += d) {
        p = b[t];
        if (!p) continue;
        if (GM.colorOf(p) === byColor) {
          target = GM.typeOf(p);
          if (target === ROOK || target === QUEEN) return true;
        }
        break;
      }
    }
    return false;
  };

  Board.prototype.inCheck = function (color) {
    if (color === undefined) color = this.turn;
    return this.isSquareAttacked(this.kingSq[color >> 3], color ^ 8);
  };

  /* Move: { from, to, piece, captured, promo, flags }.
     Returns an undo record for unmakeMove. */
  Board.prototype.makeMove = function (m) {
    var Z = GM.Zobrist, b = this.board;
    var undo = {
      castleRights: this.castleRights,
      epSquare: this.epSquare,
      halfmove: this.halfmove,
      hashLo: this.hashLo,
      hashHi: this.hashHi
    };
    var lo = this.hashLo, hi = this.hashHi;
    var color = GM.colorOf(m.piece);

    // Remove captured piece.
    if (m.captured) {
      var capSq = (m.flags & GM.FLAG_EP) ? (color === WHITE ? m.to - 16 : m.to + 16) : m.to;
      b[capSq] = 0;
      lo ^= Z.piecesLo[m.captured * 128 + capSq]; hi ^= Z.piecesHi[m.captured * 128 + capSq];
    }

    // Move the piece (handle promotion).
    var placed = m.promo ? (color | m.promo) : m.piece;
    b[m.from] = 0;
    b[m.to] = placed;
    lo ^= Z.piecesLo[m.piece * 128 + m.from]; hi ^= Z.piecesHi[m.piece * 128 + m.from];
    lo ^= Z.piecesLo[placed * 128 + m.to]; hi ^= Z.piecesHi[placed * 128 + m.to];

    if (GM.typeOf(m.piece) === KING) {
      this.kingSq[color >> 3] = m.to;
      if (m.flags & GM.FLAG_CASTLE) {
        var rookFrom, rookTo;
        if (m.to > m.from) { rookFrom = m.to + 1; rookTo = m.to - 1; }   // O-O
        else { rookFrom = m.to - 2; rookTo = m.to + 1; }                  // O-O-O
        var rook = b[rookFrom];
        b[rookFrom] = 0; b[rookTo] = rook;
        lo ^= Z.piecesLo[rook * 128 + rookFrom]; hi ^= Z.piecesHi[rook * 128 + rookFrom];
        lo ^= Z.piecesLo[rook * 128 + rookTo]; hi ^= Z.piecesHi[rook * 128 + rookTo];
      }
    }

    // Castling rights.
    var newRights = this.castleRights & CASTLE_MASK[m.from] & CASTLE_MASK[m.to];
    if (newRights !== this.castleRights) {
      lo ^= Z.castleLo[this.castleRights] ^ Z.castleLo[newRights];
      hi ^= Z.castleHi[this.castleRights] ^ Z.castleHi[newRights];
      this.castleRights = newRights;
    }

    // En passant square.
    if (this.epSquare >= 0) { lo ^= Z.epLo[this.epSquare & 7]; hi ^= Z.epHi[this.epSquare & 7]; }
    if (m.flags & GM.FLAG_DOUBLE) {
      this.epSquare = (m.from + m.to) >> 1;
      lo ^= Z.epLo[this.epSquare & 7]; hi ^= Z.epHi[this.epSquare & 7];
    } else {
      this.epSquare = -1;
    }

    this.halfmove = (m.captured || GM.typeOf(m.piece) === PAWN) ? 0 : this.halfmove + 1;
    if (this.turn === BLACK) this.fullmove++;
    this.turn ^= 8;
    lo ^= Z.sideLo; hi ^= Z.sideHi;

    this.hashLo = lo | 0; this.hashHi = hi | 0;
    return undo;
  };

  Board.prototype.unmakeMove = function (m, undo) {
    var b = this.board;
    var color = GM.colorOf(m.piece);

    this.turn ^= 8;
    if (this.turn === BLACK) this.fullmove--;

    b[m.from] = m.piece;
    b[m.to] = 0;
    if (m.captured) {
      var capSq = (m.flags & GM.FLAG_EP) ? (color === WHITE ? m.to - 16 : m.to + 16) : m.to;
      b[capSq] = m.captured;
    }
    if (GM.typeOf(m.piece) === KING) {
      this.kingSq[color >> 3] = m.from;
      if (m.flags & GM.FLAG_CASTLE) {
        if (m.to > m.from) { b[m.to + 1] = b[m.to - 1]; b[m.to - 1] = 0; }
        else { b[m.to - 2] = b[m.to + 1]; b[m.to + 1] = 0; }
      }
    }

    this.castleRights = undo.castleRights;
    this.epSquare = undo.epSquare;
    this.halfmove = undo.halfmove;
    this.hashLo = undo.hashLo;
    this.hashHi = undo.hashHi;
  };

  // Make a "null move" (pass) — used by null-move pruning.
  Board.prototype.makeNull = function () {
    var Z = GM.Zobrist;
    var undo = { epSquare: this.epSquare, hashLo: this.hashLo, hashHi: this.hashHi };
    if (this.epSquare >= 0) {
      this.hashLo ^= Z.epLo[this.epSquare & 7]; this.hashHi ^= Z.epHi[this.epSquare & 7];
      this.epSquare = -1;
    }
    this.turn ^= 8;
    this.hashLo ^= Z.sideLo; this.hashHi ^= Z.sideHi;
    this.hashLo |= 0; this.hashHi |= 0;
    return undo;
  };

  Board.prototype.unmakeNull = function (undo) {
    this.turn ^= 8;
    this.epSquare = undo.epSquare;
    this.hashLo = undo.hashLo;
    this.hashHi = undo.hashHi;
  };

  GM.Board = Board;
})(GM);
