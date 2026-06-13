/* Perft: exact legal-move-tree node counts against published reference values.
   These six positions collectively trap every classic move-gen bug:
   en-passant pins, castling through check, promotion captures, double check. */
'use strict';

const PERFT_CASES = [
  {
    name: 'startpos',
    fen: GM.START_FEN,
    counts: { 1: 20, 2: 400, 3: 8902, 4: 197281 },
    full: { 5: 4865609 }
  },
  {
    name: 'kiwipete',
    fen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
    counts: { 1: 48, 2: 2039, 3: 97862 },
    full: { 4: 4085603 }
  },
  {
    name: 'pos3 (ep pins)',
    fen: '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
    counts: { 1: 14, 2: 191, 3: 2812, 4: 43238 },
    full: { 5: 674624 }
  },
  {
    name: 'pos4 (promotions)',
    fen: 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1',
    counts: { 1: 6, 2: 264, 3: 9467 },
    full: { 4: 422333 }
  },
  {
    name: 'pos5',
    fen: 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8',
    counts: { 1: 44, 2: 1486, 3: 62379 },
    full: { 4: 2103487 }
  },
  {
    name: 'pos6',
    fen: 'r4rk1/1pp1qppp/p1np1n2/2b1p1B1/2B1P1b1/P1NP1N2/1PP1QPPP/R4RK1 w - - 0 10',
    counts: { 1: 46, 2: 2079, 3: 89890 },
    full: { 4: 3894594 }
  }
];

for (const c of PERFT_CASES) {
  test(`perft ${c.name}`, () => {
    const counts = FULL ? Object.assign({}, c.counts, c.full) : c.counts;
    for (const depth of Object.keys(counts)) {
      const pos = GM.Notation.parseFen(c.fen);
      assertEq(GM.MoveGen.perft(pos, +depth), counts[depth], `${c.name} d${depth}`);
    }
  });
}
