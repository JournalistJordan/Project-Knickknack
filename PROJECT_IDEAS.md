# Three Showcase Projects

Three candidate projects designed to demonstrate what an AI coding agent can build end-to-end —
each one challenging to implement, instantly engaging to interact with, and runnable by anyone
with zero installation. All three are designed as dependency-free browser apps: open a single
HTML file and they work, offline, on any platform.

**Project #3, Glass Mind, was selected and built — it lives in this repository. Open
[`index.html`](index.html) to try it.**

---

## 1. Knack — a programming language built from scratch, with a full in-browser IDE

**What it is.** A new dynamically-typed scripting language — lexer, Pratt parser, interpreter,
runtime, and standard library all hand-written in dependency-free JavaScript — wrapped in a
hand-rolled single-page IDE: syntax-highlighted editor, console, live canvas output, a step
debugger (pause/step, call stack, variable inspector), precise line/column error reporting, and
a one-click gallery of visual example programs (games, fractals, simulations).

**Why it's hard.** Designing and implementing a programming language is the canonical proof of
software mastery: tokenization with string interpolation, operator-precedence parsing, closure
semantics, and a runtime that can pause itself mid-execution. Writing the interpreter as a
generator that yields at every statement makes the step debugger nearly free — the call stack
and scopes are live interpreter state, not a reconstruction. Even the syntax highlighter is the
language's own lexer running in tolerant mode.

**Why it engages.** Non-programmers click an example, watch a game run, change a number, and
see the change instantly. Programmers learn the language in minutes and step through running
animations with the debugger. Canvas graphics and keyboard input in the standard library mean
example programs are playable games, not console printouts.

## 2. Primordial — a neuro-evolution creature lab

**What it is.** A browser physics world where stick-figure creatures with neural-network brains
evolve in real time via a from-scratch genetic algorithm and physics engine. Users design
terrain, tune mutation rates, set survival pressures, and breed champion creatures — watching
flailing blobs become competent walkers over generations.

**Why it's hard.** Three from-scratch systems that must cooperate: a stable rigid-body/spring
physics simulation, feed-forward neural networks driving joint motors from body sensors, and a
genetic algorithm (selection, crossover, mutation) tuned so evolution visibly works within a
minute of watching. No physics library, no ML library.

**Why it engages.** Emergent behavior is mesmerizing and infinitely screenshot-able. "God-mode"
controls let users meddle with evolution — raise the gravity, scatter obstacles, cull the
weak — and see consequences within seconds.

## 3. Glass Mind — a chess engine you can watch think ⭐ *built*

**What it is.** A from-scratch chess engine — 0x88 board representation, fully legal move
generation, iterative-deepening alpha-beta search with quiescence, transposition tables
(Zobrist hashing), killer/history move ordering, null-move pruning, and a tapered
material/positional evaluation — fused to a UI that makes the search *visible*: candidate-move
arrows and square heat flicker across the board as lines are explored, eval bars re-sort live
as the engine changes its mind, pruned branches flash, a slow-motion slider stretches the
search to human speed, and a plain-language card explains every move the engine plays.

**Why it's hard.** Chess legality is famously bug-prone (en-passant pins, castling through
check, underpromotion) — this implementation is verified by perft node-count tests against six
reference positions, matching published counts exactly through millions of nodes. The search
runs as a JavaScript generator sliced under a requestAnimationFrame budget, so a deep search
never freezes the page — and the same mechanism powers the slow-motion "watch it think" mode.

**Why it engages.** Anyone can play it; chess players can probe it; and everyone can watch the
alpha-beta search sweep, prune, and settle on a move in real time — a transparent window into
machine reasoning that even chess engines twenty times stronger don't offer their users.

---

### Why Glass Mind was picked

It is the strongest combination of *provable rigor* (perft-exact move generation, a real
competitive search algorithm) and *universal interactivity* (everyone knows chess; nobody has
watched an engine think). Knack is the deepest pure-engineering flex, Primordial the most
hypnotic to watch — Glass Mind is both at once, and it ships with its own proof of correctness.
