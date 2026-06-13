/* Move generation: pseudo-legal + legality filter, and perft. DOM-free. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE, BLACK = GM.BLACK;
  var PAWN = GM.PAWN, KNIGHT = GM.KNIGHT, BISHOP = GM.BISHOP, ROOK = GM.ROOK, QUEEN = GM.QUEEN, KING = GM.KING;
  var PROMOS = [QUEEN, ROOK, BISHOP, KNIGHT];

  function mv(from, to, piece, captured, promo, flags) {
    return { from: from, to: to, piece: piece, captured: captured | 0, promo: promo | 0, flags: flags | 0 };
  }

  function pushPawnMove(moves, from, to, piece, captured, flags, promoRank) {
    if ((to >> 4) === promoRank) {
      for (var i = 0; i < 4; i++) moves.push(mv(from, to, piece, captured, PROMOS[i], flags));
    } else {
      moves.push(mv(from, to, piece, captured, 0, flags));
    }
  }

  function generatePseudo(pos) {
    var b = pos.board, us = pos.turn, them = us ^ 8;
    var moves = [], sq, p, t, i, d, target;
    var up = us === WHITE ? 16 : -16;
    var startRank = us === WHITE ? 1 : 6;
    var promoRank = us === WHITE ? 7 : 0;

    for (sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      p = b[sq];
      if (!p || GM.colorOf(p) !== us) continue;
      var type = GM.typeOf(p);

      if (type === PAWN) {
        t = sq + up;
        if (!(t & 0x88) && !b[t]) {
          pushPawnMove(moves, sq, t, p, 0, 0, promoRank);
          var t2 = t + up;
          if ((sq >> 4) === startRank && !b[t2]) moves.push(mv(sq, t2, p, 0, 0, GM.FLAG_DOUBLE));
        }
        for (i = -1; i <= 1; i += 2) {
          t = sq + up + i;
          if (t & 0x88) continue;
          target = b[t];
          if (target && GM.colorOf(target) === them) {
            pushPawnMove(moves, sq, t, p, target, 0, promoRank);
          } else if (t === pos.epSquare) {
            moves.push(mv(sq, t, p, them | PAWN, 0, GM.FLAG_EP));
          }
        }
      } else if (type === KNIGHT || type === KING) {
        var deltas = type === KNIGHT ? GM.KNIGHT_DELTAS : GM.KING_DELTAS;
        for (i = 0; i < 8; i++) {
          t = sq + deltas[i];
          if (t & 0x88) continue;
          target = b[t];
          if (!target) moves.push(mv(sq, t, p, 0, 0, 0));
          else if (GM.colorOf(target) === them) moves.push(mv(sq, t, p, target, 0, 0));
        }
      } else {
        // Sliders: bishop, rook, queen.
        var dirs = type === BISHOP ? GM.BISHOP_DELTAS
          : type === ROOK ? GM.ROOK_DELTAS
            : GM.BISHOP_DELTAS.concat(GM.ROOK_DELTAS);
        for (i = 0; i < dirs.length; i++) {
          d = dirs[i];
          for (t = sq + d; !(t & 0x88); t += d) {
            target = b[t];
            if (!target) { moves.push(mv(sq, t, p, 0, 0, 0)); continue; }
            if (GM.colorOf(target) === them) moves.push(mv(sq, t, p, target, 0, 0));
            break;
          }
        }
      }
    }

    // Castling: rights present, path empty, king not in/through check.
    if (us === WHITE) {
      if ((pos.castleRights & GM.CASTLE_WK) && !b[5] && !b[6] &&
        !pos.isSquareAttacked(4, them) && !pos.isSquareAttacked(5, them) && !pos.isSquareAttacked(6, them)) {
        moves.push(mv(4, 6, b[4], 0, 0, GM.FLAG_CASTLE));
      }
      if ((pos.castleRights & GM.CASTLE_WQ) && !b[3] && !b[2] && !b[1] &&
        !pos.isSquareAttacked(4, them) && !pos.isSquareAttacked(3, them) && !pos.isSquareAttacked(2, them)) {
        moves.push(mv(4, 2, b[4], 0, 0, GM.FLAG_CASTLE));
      }
    } else {
      if ((pos.castleRights & GM.CASTLE_BK) && !b[117] && !b[118] &&
        !pos.isSquareAttacked(116, them) && !pos.isSquareAttacked(117, them) && !pos.isSquareAttacked(118, them)) {
        moves.push(mv(116, 118, b[116], 0, 0, GM.FLAG_CASTLE));
      }
      if ((pos.castleRights & GM.CASTLE_BQ) && !b[115] && !b[114] && !b[113] &&
        !pos.isSquareAttacked(116, them) && !pos.isSquareAttacked(115, them) && !pos.isSquareAttacked(114, them)) {
        moves.push(mv(116, 114, b[116], 0, 0, GM.FLAG_CASTLE));
      }
    }
    return moves;
  }

  function isLegal(pos, m) {
    var undo = pos.makeMove(m);
    var ok = !pos.isSquareAttacked(pos.kingSq[GM.colorOf(m.piece) >> 3], pos.turn);
    pos.unmakeMove(m, undo);
    return ok;
  }

  function generateLegal(pos) {
    var pseudo = generatePseudo(pos);
    var legal = [];
    for (var i = 0; i < pseudo.length; i++) {
      if (isLegal(pos, pseudo[i])) legal.push(pseudo[i]);
    }
    return legal;
  }

  function perft(pos, depth) {
    if (depth === 0) return 1;
    var moves = generatePseudo(pos), nodes = 0;
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var undo = pos.makeMove(m);
      if (!pos.isSquareAttacked(pos.kingSq[GM.colorOf(m.piece) >> 3], pos.turn)) {
        nodes += depth === 1 ? 1 : perft(pos, depth - 1);
      }
      pos.unmakeMove(m, undo);
    }
    return nodes;
  }

  // Per-root-move counts; the workhorse for localizing perft mismatches.
  function perftDivide(pos, depth) {
    var moves = generateLegal(pos), out = [];
    for (var i = 0; i < moves.length; i++) {
      var m = moves[i];
      var undo = pos.makeMove(m);
      out.push({ move: GM.sqName(m.from) + GM.sqName(m.to) + (m.promo ? GM.PIECE_CHARS[m.promo] : ''), nodes: perft(pos, depth - 1) });
      pos.unmakeMove(m, undo);
    }
    return out;
  }

  GM.MoveGen = {
    generatePseudo: generatePseudo,
    generateLegal: generateLegal,
    isLegal: isLegal,
    perft: perft,
    perftDivide: perftDivide
  };
})(GM);
