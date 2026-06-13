/* Rules, notation, hashing and (once built) search/game-layer tests. */
'use strict';

test('FEN round-trip', () => {
  const fens = [
    GM.START_FEN,
    'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    '4k3/8/8/8/4Pp2/8/8/4K3 b - e3 0 1'
  ];
  for (const fen of fens) {
    assertEq(GM.Notation.toFen(GM.Notation.parseFen(fen)), fen, 'round-trip ' + fen);
  }
});

test('FEN validation rejects garbage', () => {
  const bad = ['', '8/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP w KQkq - 0 1',
    'rnbqkbnr/pppppppp/9/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'];
  for (const fen of bad) {
    let threw = false;
    try { GM.Notation.parseFen(fen); } catch (e) { threw = true; }
    assert(threw, 'should reject: "' + fen + '"');
  }
});

test('incremental hash matches from-scratch hash after random make/unmake', () => {
  // Deterministic PRNG for reproducibility.
  let s = 12345;
  const rnd = n => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s % n; };

  const pos = GM.Notation.parseFen(GM.START_FEN);
  const stack = [];
  for (let i = 0; i < 400; i++) {
    const moves = GM.MoveGen.generateLegal(pos);
    if (!moves.length || rnd(5) === 0) {
      // unwind a few
      const n = Math.min(stack.length, 1 + rnd(4));
      for (let j = 0; j < n; j++) { const e = stack.pop(); pos.unmakeMove(e.m, e.u); }
      continue;
    }
    const m = moves[rnd(moves.length)];
    stack.push({ m, u: pos.makeMove(m) });
    const fresh = GM.Zobrist.compute(pos);
    assertEq(pos.hashLo, fresh.lo, `hashLo drift at step ${i}`);
    assertEq(pos.hashHi, fresh.hi, `hashHi drift at step ${i}`);
  }
  // Unwind fully; must equal the start hash.
  while (stack.length) { const e = stack.pop(); pos.unmakeMove(e.m, e.u); }
  const start = GM.Notation.parseFen(GM.START_FEN);
  assertEq(pos.hashLo, start.hashLo, 'hashLo restored to start');
  assertEq(GM.Notation.toFen(pos), GM.START_FEN, 'board restored to start');
});

function sanOfUci(pos, uci) {
  const legal = GM.MoveGen.generateLegal(pos);
  const m = legal.find(m => GM.Notation.toUci(m) === uci);
  if (!m) throw new Error('no legal move ' + uci + ' in ' + GM.Notation.toFen(pos));
  return GM.Notation.toSan(pos, m, legal);
}

test('SAN generation', () => {
  // Knight disambiguation by file: knights b1 and f1 can both reach d2.
  let pos = GM.Notation.parseFen('4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1');
  assertEq(sanOfUci(pos, 'b1d2'), 'Nbd2', 'file disambiguation');

  // Rook disambiguation by rank: rooks e1 and e5 can both reach e3 (king parked on a8 so no check).
  pos = GM.Notation.parseFen('k7/8/8/4R3/8/8/8/4RK2 w - - 0 1');
  assertEq(sanOfUci(pos, 'e1e3'), 'R1e3', 'rank disambiguation');

  // Full disambiguation: queens a1, a5 (same file) and e1 (same rank) all reach c3.
  pos = GM.Notation.parseFen('1k6/8/8/Q7/8/8/8/Q3Q2K w - - 0 1');
  assertEq(sanOfUci(pos, 'a1c3'), 'Qa1c3', 'full disambiguation');

  // En passant capture.
  pos = GM.Notation.parseFen('4k3/8/8/8/4Pp2/8/8/4K3 b - e3 0 1');
  assertEq(sanOfUci(pos, 'f4e3'), 'fxe3', 'en passant SAN');

  // Underpromotion with check.
  pos = GM.Notation.parseFen('8/8/8/8/8/8/2k3p1/4K3 b - - 0 1');
  assertEq(sanOfUci(pos, 'g2g1n'), 'g1=N', 'underpromotion');

  // Castling with checkmate suffix: O-O-O# (rook lands on d8, mating the king on the d-file... use a known mate)
  pos = GM.Notation.parseFen('4k3/8/8/8/8/8/5PPP/4K2R w K - 0 1');
  assertEq(sanOfUci(pos, 'e1g1'), 'O-O', 'kingside castle');

  // Pawn capture + promotion; Qc8 is in fact mate here (d8 can't be blocked, d7 covered).
  pos = GM.Notation.parseFen('rnb1kbnr/pppPpppp/8/8/8/8/PPP1PPPP/RNBQKBNR w KQkq - 0 1');
  assertEq(sanOfUci(pos, 'd7c8q'), 'dxc8=Q#', 'capture-promotion mate');
});

test('check, mate, stalemate detection primitives', () => {
  // Fool's mate position: white is checkmated.
  let pos = GM.Notation.parseFen('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert(pos.inCheck(), 'fools mate: white in check');
  assertEq(GM.MoveGen.generateLegal(pos).length, 0, 'fools mate: no legal moves');

  // Classic stalemate: black to move, not in check, no moves.
  pos = GM.Notation.parseFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert(!pos.inCheck(), 'stalemate: not in check');
  assertEq(GM.MoveGen.generateLegal(pos).length, 0, 'stalemate: no legal moves');
});

// ---- Search & game-layer tests (skipped gracefully until those files exist) ----

if (GM.Search) {
  function bestMove(fen, opts) {
    const pos = GM.Notation.parseFen(fen);
    const gen = GM.Search.run(pos, Object.assign({ maxDepth: 5, timeMs: 10000 }, opts));
    let r;
    while (!(r = gen.next()).done) { /* exhaust synchronously */ }
    return r.value;
  }

  test('search finds mate in 1', () => {
    // Back-rank mate: Re8#
    const r = bestMove('6k1/5ppp/8/8/8/8/8/4R2K w - - 0 1', { maxDepth: 3 });
    assertEq(GM.Notation.toUci(r.move), 'e1e8', 'finds Re8#');
    assert(r.score > 90000, 'reports mate score, got ' + r.score);
  });

  test('search finds mate in 2', () => {
    // Two rooks ladder mate: 1.Rb7+ Ka8 (forced) 2.Ra6# — actually use a clean M2:
    // White: Qg6, Pg2..., classic smothered-ish. Use known M2: "k7/6QP/8/8/8/8/8/K7 w"
    // Qg7-b7 isn't mate... Use ladder: rooks on a1,b1 vs king h8.
    const r = bestMove('7k/8/8/8/8/8/8/RR4K1 w - - 0 1', { maxDepth: 4 });
    assert(r.score > 90000, 'sees forced mate, got ' + r.score);
  });

  test('search prefers winning a queen', () => {
    // White knight on e4 can fork king g5 + queen d2 with Nf3+? Simpler: hanging queen.
    const r = bestMove('4k3/8/8/3q4/8/8/3R4/4K3 w - - 0 1', { maxDepth: 4 });
    assertEq(GM.Notation.toUci(r.move), 'd2d5', 'takes the hanging queen');
  });
}

if (GM.Game) {
  test('game: threefold repetition', () => {
    const g = new GM.Game();
    const seq = ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8'];
    for (const u of seq) {
      assertEq(g.result, null, 'no result before repetition completes at ' + u);
      g.playUci(u);
    }
    assert(g.result && g.result.kind === 'draw' && g.result.reason === 'threefold repetition',
      'threefold detected, got ' + JSON.stringify(g.result));
  });

  test('game: insufficient material', () => {
    const g = new GM.Game('8/8/8/4k3/8/2n5/8/3K4 b - - 0 1'); // K+N vs K after capture? already insufficient
    assert(g.result && g.result.kind === 'draw' && g.result.reason === 'insufficient material',
      'KN v K is a draw, got ' + JSON.stringify(g.result));
  });

  test('game: fifty-move rule', () => {
    const g = new GM.Game('4k3/8/8/8/8/8/4K3/R7 w - - 99 80');
    g.playUci('e2e3'); // non-pawn, non-capture move -> halfmove hits 100
    assert(g.result && g.result.kind === 'draw' && g.result.reason === 'fifty-move rule',
      '50-move detected, got ' + JSON.stringify(g.result));
  });

  test('game: checkmate result', () => {
    const g = new GM.Game();
    for (const u of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) g.playUci(u);
    assert(g.result && g.result.kind === 'mate' && g.result.winner === GM.BLACK,
      'fools mate detected, got ' + JSON.stringify(g.result));
  });

  test('game: undo restores position and result', () => {
    const g = new GM.Game();
    for (const u of ['f2f3', 'e7e5', 'g2g4', 'd8h4']) g.playUci(u);
    g.undo();
    assertEq(g.result, null, 'result cleared after undo');
    assertEq(g.history.length, 3, 'history popped');
    assertEq(GM.Notation.toFen(g.pos).split(' ')[0].includes('q'), true, 'queen back on board');
  });
}
