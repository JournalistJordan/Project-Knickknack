/* Glass Mind — shared namespace and constants.
   Engine-core files must never touch window/document so Node can run them. */
var GM = (typeof globalThis !== 'undefined' ? (globalThis.GM = globalThis.GM || {}) : {});

(function (GM) {
  'use strict';

  // Piece encoding: 0 = empty; type in bits 0-2, color in bit 3.
  GM.EMPTY = 0;
  GM.PAWN = 1; GM.KNIGHT = 2; GM.BISHOP = 3; GM.ROOK = 4; GM.QUEEN = 5; GM.KING = 6;
  GM.WHITE = 0; GM.BLACK = 8;

  GM.typeOf = function (p) { return p & 7; };
  GM.colorOf = function (p) { return p & 8; };

  // 0x88 board: square = rank*16 + file, a1 = 0. Off-board test: sq & 0x88.
  GM.file = function (sq) { return sq & 7; };
  GM.rank = function (sq) { return sq >> 4; };
  GM.square = function (rank, file) { return rank * 16 + file; };
  GM.sqName = function (sq) { return 'abcdefgh'[sq & 7] + ((sq >> 4) + 1); };
  GM.parseSq = function (s) { return (s.charCodeAt(1) - 49) * 16 + (s.charCodeAt(0) - 97); };

  // Castling rights bits.
  GM.CASTLE_WK = 1; GM.CASTLE_WQ = 2; GM.CASTLE_BK = 4; GM.CASTLE_BQ = 8;

  // Move flags.
  GM.FLAG_DOUBLE = 1;   // pawn double push
  GM.FLAG_EP = 2;       // en passant capture
  GM.FLAG_CASTLE = 4;

  // Movement deltas (0x88 offsets).
  GM.KNIGHT_DELTAS = [31, 33, 14, 18, -31, -33, -14, -18];
  GM.KING_DELTAS = [1, -1, 16, -16, 15, 17, -15, -17];
  GM.BISHOP_DELTAS = [15, 17, -15, -17];
  GM.ROOK_DELTAS = [1, -1, 16, -16];

  GM.PIECE_CHARS = { 1: 'p', 2: 'n', 3: 'b', 4: 'r', 5: 'q', 6: 'k' };
  GM.CHAR_PIECES = { p: 1, n: 2, b: 3, r: 4, q: 5, k: 6 };

  GM.START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  GM.now = function () {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  };
})(GM);
