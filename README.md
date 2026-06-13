# Glass Mind ♞ — a chess engine you can watch think

A complete chess engine **built from scratch in dependency-free JavaScript**, with a
transparent brain: every candidate move, every explored line, every pruned branch is
visualized live on the board while the engine thinks. Play against it, watch it play
itself, slow its thoughts down to human speed, and read its plain-language explanation
of every move.

**Zero install.** No build step, no packages, no network. Open `index.html` in any
browser (double-clicking the file works — `file://` is fully supported), or serve the
folder:

```
python3 -m http.server 8000   # then visit http://localhost:8000
```

The page lands on a live engine-vs-engine game, already thinking.

## What you can do

- **Watch it think** — candidate moves stream onto the board as arrows (cyan = current
  best), squares glow with "thought heat", and the best line ghosts ahead in purple.
  Drag the **thinking speed** slider down to slow motion and watch individual lines
  being explored and pruned (✂ = alpha-beta cutoff).
- **Play it** — click *Play as White/Black* to take over either side of the live game.
  Click or drag to move; promotion picker, undo, hints (the engine thinks for you with
  the same visualization), and 8 strength levels from beatable to club player.
- **Read its mind** — the right panel shows every root move with a live eval bar,
  re-sorting as deepening changes the ranking; the *Why this move?* card explains each
  decision (confidence vs. the alternatives, material won, king safety, the main line).
- **Analyze** — full move list with click-to-review, ← → keyboard navigation, an
  evaluation graph over the game, and FEN import/export for any position.

## The engine

| Component | Implementation |
|---|---|
| Board | 0x88 mailbox, incremental Zobrist hashing (paired 32-bit) |
| Move generation | Fully legal: castling rights/through-check, en passant (incl. ep pins), underpromotion |
| Search | Iterative deepening, negamax alpha-beta, quiescence, transposition table (2²⁰ entries), MVV-LVA + killer + history ordering, null-move pruning, check extension |
| Evaluation | Tapered middlegame/endgame: material, piece-square tables, pawn structure (doubled/isolated/passed), mobility, king safety, tempo |
| Rules | Checkmate, stalemate, fifty-move rule, threefold repetition, insufficient material |

The search is written as a **JavaScript generator** sliced under a `requestAnimationFrame`
time budget: the page never freezes, deep searches stay interruptible ("Move now"), and
the same mechanism powers the slow-motion visualization — time-slicing *is* the window
into the search.

## Correctness

Move generation is verified by **perft**: exhaustive legal-move-tree node counts checked
against published reference values for six classic trap positions (start position,
Kiwipete, en-passant-pin and promotion suites) — exact through 4.8 million nodes.

```
node test/run-tests.js          # full suite: perft, FEN/SAN, hashing, search, draws
node test/run-tests.js --full   # deeper perft (a few seconds)
```

Or run the same suite in the browser: open [`test/test.html`](test/test.html).

## Project layout

```
index.html            the app
css/style.css         dark theme
js/                   engine core (DOM-free): globals, zobrist, board, movegen,
                      notation, evaluate, search, game
                      UI: ui-board, ui-overlay, ui-tree, ui-stats, ui-explain,
                      ui-controls, app
test/                 zero-dependency test harness (Node + browser)
PROJECT_IDEAS.md      the three showcase project concepts this was chosen from
```

---

*This repository began as a GitHub-workflow learning sandbox ("Project Knickknack");
it now hosts Glass Mind, built end-to-end — engine, visualization, UI, and tests — by
Claude as a showcase project. See [PROJECT_IDEAS.md](PROJECT_IDEAS.md) for the other
two candidate concepts.*
