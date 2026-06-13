/* "Why this move?" — a rule-based plain-language explanation derived from the
   search result: confidence from the best-vs-second-best gap, concrete facts
   from replaying the principal variation, and the biggest eval-term shift. */
(function (GM) {
  'use strict';

  var PIECE_NAMES = { 1: 'pawn', 2: 'knight', 3: 'bishop', 4: 'rook', 5: 'queen', 6: 'king' };

  function scorePhrase(score) {
    if (score > GM.Search.MATE_BOUND) return 'forced mate in ' + Math.ceil((GM.Search.MATE - score) / 2);
    if (score < -GM.Search.MATE_BOUND) return 'getting mated in ' + Math.ceil((GM.Search.MATE + score) / 2);
    return (score > 0 ? '+' : '') + (score / 100).toFixed(2);
  }

  /* result: the search 'done' payload; fen: position the engine searched. */
  function explain(result, fen) {
    if (!result || !result.san) return '';
    var sentences = [];
    var san = result.san;
    var moverName = GM.Notation.parseFen(fen).turn === GM.WHITE ? 'White' : 'Black';

    // 1. Confidence: compare with the best alternative that has an exact score.
    var second = null;
    if (result.rootScores) {
      for (var i = 0; i < result.rootScores.length; i++) {
        var r = result.rootScores[i];
        if (r.uci !== result.uci) { second = r; break; }
      }
    }
    if (result.score > GM.Search.MATE_BOUND) {
      sentences.push('<b>' + san + '</b> wins: ' + moverName + ' has ' + scorePhrase(result.score) + '.');
    } else if (second) {
      var delta = result.score - second.score;
      if (delta > 120) {
        sentences.push('<b>' + san + '</b> stands out — every alternative is at least ' + (delta / 100).toFixed(1) + ' pawns worse (next best: ' + second.san + ').');
      } else if (delta > 35) {
        sentences.push('<b>' + san + '</b> is clearly best, ahead of ' + second.san + ' by ' + (delta / 100).toFixed(2) + ' pawns.');
      } else if (delta > 8) {
        sentences.push('<b>' + san + '</b> is a close choice over ' + second.san + ' (margin ' + (delta / 100).toFixed(2) + ').');
      } else {
        sentences.push('<b>' + san + '</b> edges out ' + second.san + ' — the two are essentially tied.');
      }
      if (result.score < -150) {
        sentences.push('It’s the best of a bad set of options — the position is already difficult (' + scorePhrase(result.score) + ').');
      }
    } else {
      sentences.push('<b>' + san + '</b> is the only legal move.');
    }

    // 2. Facts from replaying the PV on a scratch board.
    try {
      var pos = GM.Notation.parseFen(fen);
      var mover = pos.turn;
      var balBefore = materialBalance(pos);
      var evalBefore = GM.Eval.evaluate(pos, true);
      var facts = [];
      var pv = result.pv || [];
      var first = pv[0];

      if (first) {
        if (first.san === 'O-O' || first.san === 'O-O-O') facts.push('it tucks the king away by castling');
        if (first.san.indexOf('=') >= 0) facts.push('it promotes a pawn');
      }

      for (var step = 0; step < pv.length; step++) {
        var legal = GM.MoveGen.generateLegal(pos);
        var mv = null;
        for (i = 0; i < legal.length; i++) {
          if (GM.Notation.toUci(legal[i]) === pv[step].uci) { mv = legal[i]; break; }
        }
        if (!mv) break;
        pos.makeMove(mv);
      }
      var balAfter = materialBalance(pos);
      var evalAfter = GM.Eval.evaluate(pos, true);

      var gain = (mover === GM.WHITE ? 1 : -1) * (balAfter - balBefore);
      if (gain >= 250) facts.push('the line wins a piece (+' + (gain / 100).toFixed(1) + ' in material)');
      else if (gain >= 80) facts.push('the line wins material (+' + (gain / 100).toFixed(1) + ')');
      else if (gain <= -80 && result.score > -50) facts.push('it sacrifices material (' + (gain / 100).toFixed(1) + ') for the position');

      var lastSan = pv.length ? pv[pv.length - 1].san : '';
      if (lastSan.indexOf('#') >= 0) facts.push('it ends in checkmate');
      else if (lastSan.indexOf('+') >= 0) facts.push('it keeps the king under check at the end of the line');

      // 3. Biggest eval-term shift from the mover's perspective.
      if (Math.abs(gain) < 80 && result.score < GM.Search.MATE_BOUND) {
        var bestTerm = null, bestDelta = 0;
        for (var term in evalAfter.terms) {
          if (term === 'material' || term === 'tempo') continue;
          var d = (mover === GM.WHITE ? 1 : -1) * (evalAfter.terms[term] - evalBefore.terms[term]);
          if (d > bestDelta) { bestDelta = d; bestTerm = term; }
        }
        if (bestTerm && bestDelta >= 12) {
          var phrases = {
            position: 'it improves piece placement',
            'pawn structure': 'it improves the pawn structure',
            mobility: 'it gains mobility for the pieces',
            'king safety': 'it improves king safety'
          };
          facts.push(phrases[bestTerm] || ('it improves ' + bestTerm));
        }
      }

      if (facts.length) {
        var f = facts.slice(0, 2).join(', and ');
        sentences.push(f.charAt(0).toUpperCase() + f.slice(1) + '.');
      }

      if (pv.length > 1) {
        var line = [];
        for (i = 0; i < Math.min(pv.length, 8); i++) line.push(pv[i].san);
        sentences.push('<span class="pv-line">Main line: ' + line.join(' ') + '</span>');
      }
    } catch (e) { /* explanation is best-effort; never break the app */ }

    return sentences.join(' ');
  }

  function materialBalance(pos) {
    var bal = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) continue;
      var p = pos.board[sq];
      if (!p || GM.typeOf(p) === GM.KING) continue;
      bal += (GM.colorOf(p) === GM.WHITE ? 1 : -1) * GM.Eval.MATERIAL[GM.typeOf(p)];
    }
    return bal;
  }

  GM.UIExplain = { explain: explain, scorePhrase: scorePhrase, PIECE_NAMES: PIECE_NAMES };
})(GM);
