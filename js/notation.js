/* FEN parse/serialize and SAN generation. DOM-free. */
(function (GM) {
  'use strict';

  var WHITE = GM.WHITE, BLACK = GM.BLACK;
  var PAWN = GM.PAWN, KING = GM.KING;

  function parseFen(fen) {
    var parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new Error('FEN needs at least 4 fields');
    var pos = new GM.Board();
    var ranks = parts[0].split('/');
    if (ranks.length !== 8) throw new Error('FEN board must have 8 ranks');

    var kings = [0, 0];
    for (var r = 0; r < 8; r++) {
      var rank = 7 - r, file = 0;
      for (var i = 0; i < ranks[r].length; i++) {
        var c = ranks[r][i];
        if (c >= '1' && c <= '8') { file += +c; continue; }
        if (file > 7) throw new Error('FEN rank too long: ' + ranks[r]);
        var type = GM.CHAR_PIECES[c.toLowerCase()];
        if (!type) throw new Error('Bad FEN piece: ' + c);
        var color = c === c.toUpperCase() ? WHITE : BLACK;
        if (type === PAWN && (rank === 0 || rank === 7)) throw new Error('Pawn on back rank in FEN');
        var sq = GM.square(rank, file);
        pos.board[sq] = color | type;
        if (type === KING) { pos.kingSq[color >> 3] = sq; kings[color >> 3]++; }
        file++;
      }
      if (file !== 8) throw new Error('FEN rank wrong length: ' + ranks[r]);
    }
    if (kings[0] !== 1 || kings[1] !== 1) throw new Error('FEN must have exactly one king per side');

    pos.turn = parts[1] === 'b' ? BLACK : parts[1] === 'w' ? WHITE : null;
    if (pos.turn === null) throw new Error('Bad FEN turn: ' + parts[1]);

    pos.castleRights = 0;
    if (parts[2] !== '-') {
      for (i = 0; i < parts[2].length; i++) {
        pos.castleRights |= { K: GM.CASTLE_WK, Q: GM.CASTLE_WQ, k: GM.CASTLE_BK, q: GM.CASTLE_BQ }[parts[2][i]] || 0;
      }
    }

    pos.epSquare = parts[3] === '-' ? -1 : GM.parseSq(parts[3]);
    pos.halfmove = parts[4] !== undefined ? +parts[4] : 0;
    pos.fullmove = parts[5] !== undefined ? +parts[5] : 1;
    pos.rehash();
    return pos;
  }

  function toFen(pos) {
    var out = [];
    for (var rank = 7; rank >= 0; rank--) {
      var row = '', empty = 0;
      for (var file = 0; file < 8; file++) {
        var p = pos.board[GM.square(rank, file)];
        if (!p) { empty++; continue; }
        if (empty) { row += empty; empty = 0; }
        var c = GM.PIECE_CHARS[GM.typeOf(p)];
        row += GM.colorOf(p) === WHITE ? c.toUpperCase() : c;
      }
      if (empty) row += empty;
      out.push(row);
    }
    var castle = '';
    if (pos.castleRights & GM.CASTLE_WK) castle += 'K';
    if (pos.castleRights & GM.CASTLE_WQ) castle += 'Q';
    if (pos.castleRights & GM.CASTLE_BK) castle += 'k';
    if (pos.castleRights & GM.CASTLE_BQ) castle += 'q';
    return out.join('/') + ' ' + (pos.turn === WHITE ? 'w' : 'b') + ' ' + (castle || '-') + ' ' +
      (pos.epSquare >= 0 ? GM.sqName(pos.epSquare) : '-') + ' ' + pos.halfmove + ' ' + pos.fullmove;
  }

  /* SAN for `move` in `pos` (move must be legal; legalMoves are pos's legal moves,
     passed in to avoid regenerating for disambiguation). */
  function toSan(pos, move, legalMoves) {
    var type = GM.typeOf(move.piece);
    var san;

    if (move.flags & GM.FLAG_CASTLE) {
      san = move.to > move.from ? 'O-O' : 'O-O-O';
    } else if (type === PAWN) {
      san = move.captured ? 'abcdefgh'[move.from & 7] + 'x' + GM.sqName(move.to) : GM.sqName(move.to);
      if (move.promo) san += '=' + GM.PIECE_CHARS[move.promo].toUpperCase();
    } else {
      san = GM.PIECE_CHARS[type].toUpperCase();
      // Disambiguation: other legal moves of the same piece type to the same square.
      var sameFile = false, sameRank = false, ambiguous = false;
      for (var i = 0; i < legalMoves.length; i++) {
        var o = legalMoves[i];
        if (o.to === move.to && o.from !== move.from && GM.typeOf(o.piece) === type) {
          ambiguous = true;
          if ((o.from & 7) === (move.from & 7)) sameFile = true;
          if ((o.from >> 4) === (move.from >> 4)) sameRank = true;
        }
      }
      if (ambiguous) {
        if (!sameFile) san += 'abcdefgh'[move.from & 7];
        else if (!sameRank) san += (move.from >> 4) + 1;
        else san += GM.sqName(move.from);
      }
      if (move.captured) san += 'x';
      san += GM.sqName(move.to);
    }

    // Check / checkmate suffix.
    var undo = pos.makeMove(move);
    if (pos.inCheck()) {
      san += GM.MoveGen.generateLegal(pos).length === 0 ? '#' : '+';
    }
    pos.unmakeMove(move, undo);
    return san;
  }

  // Long algebraic / UCI-style string, e.g. "e2e4", "e7e8q".
  function toUci(move) {
    return GM.sqName(move.from) + GM.sqName(move.to) + (move.promo ? GM.PIECE_CHARS[move.promo] : '');
  }

  GM.Notation = { parseFen: parseFen, toFen: toFen, toSan: toSan, toUci: toUci };
})(GM);
