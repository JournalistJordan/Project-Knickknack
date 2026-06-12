/* Zobrist hashing. JS has no 64-bit ints without BigInt (slow in hot loops),
   so the hash is a pair of 32-bit values (lo, hi) XORed independently. */
(function (GM) {
  'use strict';

  // Deterministic xorshift32 so hashes are stable across runs (useful for tests).
  var seed = 0x9e3779b9;
  function rnd32() {
    seed ^= seed << 13; seed >>>= 0;
    seed ^= seed >> 17;
    seed ^= seed << 5; seed >>>= 0;
    return seed;
  }

  // pieces[pieceCode * 128 + sq], pieceCode 1..14 (gaps unused).
  var piecesLo = new Int32Array(15 * 128);
  var piecesHi = new Int32Array(15 * 128);
  for (var i = 0; i < piecesLo.length; i++) { piecesLo[i] = rnd32() | 0; piecesHi[i] = rnd32() | 0; }

  var castleLo = new Int32Array(16), castleHi = new Int32Array(16);
  for (i = 0; i < 16; i++) { castleLo[i] = rnd32() | 0; castleHi[i] = rnd32() | 0; }

  var epLo = new Int32Array(8), epHi = new Int32Array(8);
  for (i = 0; i < 8; i++) { epLo[i] = rnd32() | 0; epHi[i] = rnd32() | 0; }

  var sideLo = rnd32() | 0, sideHi = rnd32() | 0;

  GM.Zobrist = {
    piecesLo: piecesLo, piecesHi: piecesHi,
    castleLo: castleLo, castleHi: castleHi,
    epLo: epLo, epHi: epHi,
    sideLo: sideLo, sideHi: sideHi,

    // Full hash from scratch (used to init and to verify incremental updates in tests).
    compute: function (b) {
      var lo = 0, hi = 0;
      for (var sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        var p = b.board[sq];
        if (p) { lo ^= piecesLo[p * 128 + sq]; hi ^= piecesHi[p * 128 + sq]; }
      }
      lo ^= castleLo[b.castleRights]; hi ^= castleHi[b.castleRights];
      if (b.epSquare >= 0) { lo ^= epLo[b.epSquare & 7]; hi ^= epHi[b.epSquare & 7]; }
      if (b.turn === GM.BLACK) { lo ^= sideLo; hi ^= sideHi; }
      return { lo: lo | 0, hi: hi | 0 };
    }
  };
})(GM);
