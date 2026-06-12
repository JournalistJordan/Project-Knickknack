/* Static evaluation: tapered material + piece-square tables, pawn structure,
   mobility, king safety, tempo. Returns centipawns, white-positive.
   evaluate(pos) -> number; evaluate(pos, true) -> { total, terms } breakdown
   (the "Why this move?" explainer reuses the same terms). DOM-free. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE, BLACK = GM.BLACK;
  var PAWN = GM.PAWN, KNIGHT = GM.KNIGHT, BISHOP = GM.BISHOP, ROOK = GM.ROOK, QUEEN = GM.QUEEN, KING = GM.KING;

  var MATERIAL = [0, 100, 320, 330, 500, 900, 0];

  /* Piece-square tables in visual order (rank 8 first, files a-h),
     i.e. as a diagram from White's side. "Simplified evaluation" values. */
  var PST_PAWN = [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0];
  var PST_KNIGHT = [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50];
  var PST_BISHOP = [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 10, 10, 5, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20];
  var PST_ROOK = [
    0, 0, 0, 0, 0, 0, 0, 0,
    5, 10, 10, 10, 10, 10, 10, 5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 5, 5, 0, 0, 0];
  var PST_QUEEN = [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 5, 5, 5, 5, 0, -10,
    -5, 0, 5, 5, 5, 5, 0, -5,
    0, 0, 5, 5, 5, 5, 0, -5,
    -10, 5, 5, 5, 5, 5, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20];
  var PST_KING_MG = [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20];
  var PST_KING_EG = [
    -50, -40, -30, -20, -20, -30, -40, -50,
    -30, -20, -10, 0, 0, -10, -20, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 30, 40, 40, 30, -10, -30,
    -30, -10, 20, 30, 30, 20, -10, -30,
    -30, -30, 0, 0, 0, 0, -30, -30,
    -50, -30, -30, -30, -30, -30, -30, -50];

  var PST = [null, PST_PAWN, PST_KNIGHT, PST_BISHOP, PST_ROOK, PST_QUEEN, PST_KING_MG];

  // Passed-pawn bonus by rank progress (index = ranks advanced from home).
  var PASSED = [0, 10, 20, 35, 60, 100, 160];

  // Visual-table index for a piece of `color` on 0x88 square `sq`.
  function pstIndex(sq, color) {
    var rank = sq >> 4, file = sq & 7;
    return color === WHITE ? (7 - rank) * 8 + file : rank * 8 + file;
  }

  var MOBILITY_DELTAS = [null, null, GM.KNIGHT_DELTAS, GM.BISHOP_DELTAS, GM.ROOK_DELTAS,
    GM.BISHOP_DELTAS.concat(GM.ROOK_DELTAS)];

  function evaluate(pos, detail) {
    var b = pos.board;
    var sq, p, type, color, sign, file, rank, i, t, d;

    // Game phase: 24 = opening (all minors/rooks/queens), 0 = bare endgame.
    var phase = 0;
    var mgPst = 0, egPst = 0, material = 0, mobility = 0;

    // Pawn counts per file for structure terms: [color][file] (files padded 0..9 for neighbors).
    var pawnFiles = [new Int8Array(10), new Int8Array(10)];
    // Most/least advanced pawn rank per file, for passed-pawn detection.
    var pawnsList = [];

    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      p = b[sq];
      if (!p) continue;
      type = GM.typeOf(p); color = GM.colorOf(p); sign = color === WHITE ? 1 : -1;
      file = sq & 7; rank = sq >> 4;

      material += sign * MATERIAL[type];

      if (type === KING) {
        mgPst += sign * PST_KING_MG[pstIndex(sq, color)];
        egPst += sign * PST_KING_EG[pstIndex(sq, color)];
      } else {
        var v = PST[type][pstIndex(sq, color)];
        mgPst += sign * v; egPst += sign * v;
      }

      if (type === KNIGHT || type === BISHOP) phase += 1;
      else if (type === ROOK) phase += 2;
      else if (type === QUEEN) phase += 4;

      if (type === PAWN) {
        pawnFiles[color >> 3][file + 1]++;
        pawnsList.push(sq);
      } else if (type !== KING) {
        // Mobility: count reachable empty/enemy squares.
        var deltas = MOBILITY_DELTAS[type], count = 0;
        if (type === KNIGHT) {
          for (i = 0; i < 8; i++) {
            t = sq + deltas[i];
            if (!(t & 0x88) && (!b[t] || GM.colorOf(b[t]) !== color)) count++;
          }
        } else {
          for (i = 0; i < deltas.length; i++) {
            d = deltas[i];
            for (t = sq + d; !(t & 0x88); t += d) {
              if (!b[t]) { count++; continue; }
              if (GM.colorOf(b[t]) !== color) count++;
              break;
            }
          }
        }
        mobility += sign * 3 * Math.min(count, 13);
      }
    }
    if (phase > 24) phase = 24;

    // Pawn structure.
    var pawns = 0;
    for (i = 0; i < pawnsList.length; i++) {
      sq = pawnsList[i];
      p = b[sq]; color = GM.colorOf(p); sign = color === WHITE ? 1 : -1;
      file = sq & 7; rank = sq >> 4;
      var us = pawnFiles[color >> 3], them = pawnFiles[(color >> 3) ^ 1];

      if (us[file + 1] > 1) pawns += sign * -12 / 2;            // doubled: -12 per extra pawn, split per pawn
      if (!us[file] && !us[file + 2]) pawns += sign * -15;      // isolated

      // Passed: no enemy pawn on this or adjacent files ahead of it.
      var passed = true;
      for (var f2 = file - 1; f2 <= file + 1 && passed; f2++) {
        if (f2 < 0 || f2 > 7) continue;
        for (var r2 = color === WHITE ? rank + 1 : rank - 1; r2 >= 1 && r2 <= 6; r2 += color === WHITE ? 1 : -1) {
          var q = b[GM.square(r2, f2)];
          if (q === ((color ^ 8) | PAWN)) { passed = false; break; }
        }
      }
      if (passed) {
        var progress = color === WHITE ? rank - 1 : 6 - rank;
        pawns += sign * PASSED[Math.max(0, Math.min(6, progress))];
      }
    }

    // King safety (middlegame term): pawn shield + open files next to the king.
    var kingSafety = 0;
    for (var c = 0; c <= 1; c++) {
      color = c === 0 ? WHITE : BLACK; sign = color === WHITE ? 1 : -1;
      var k = pos.kingSq[c], kFile = k & 7, kRank = k >> 4;
      var ahead = color === WHITE ? 16 : -16;
      var shield = 0;
      for (i = -1; i <= 1; i++) {
        t = k + ahead + i;
        if (!(t & 0x88) && b[t] === (color | PAWN)) shield++;
        t = k + 2 * ahead + i; // shield pawn one step further still counts half
        if (!(t & 0x88) && b[t] === (color | PAWN)) shield += 0.5;
      }
      kingSafety += sign * 8 * Math.min(shield, 3);
      for (i = -1; i <= 1; i++) {
        var f = kFile + i;
        if (f < 0 || f > 7) continue;
        if (!pawnFiles[c][f + 1]) kingSafety += sign * -20;     // no friendly pawn: open/semi-open file at the king
      }
      void kRank;
    }

    var pst = Math.round((mgPst * phase + egPst * (24 - phase)) / 24);
    var kingSafetyTapered = Math.round(kingSafety * phase / 24);
    var tempo = pos.turn === WHITE ? 10 : -10;

    var total = material + pst + pawns + mobility + kingSafetyTapered + tempo;

    if (detail) {
      return {
        total: total,
        terms: {
          material: material,
          position: pst,
          'pawn structure': Math.round(pawns),
          mobility: mobility,
          'king safety': kingSafetyTapered,
          tempo: tempo
        }
      };
    }
    return total;
  }

  GM.Eval = { evaluate: evaluate, MATERIAL: MATERIAL };
})(GM);
