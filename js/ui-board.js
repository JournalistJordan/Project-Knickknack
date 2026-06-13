/* Interactive SVG chess board: rendering, click/drag moves, legal-move dots,
   highlights, board flip, promotion picker. */
(function (GM) {
  'use strict';

  var SQ = 100; // SVG units per square (viewBox 800x800)

  /* Hand-drawn flat piece shapes in a 100x100 box (zero assets, font-independent). */
  var PIECE_SHAPES = {};
  PIECE_SHAPES[GM.PAWN] =
    '<circle cx="50" cy="32" r="12"/>' +
    '<path d="M50 41 C61 45 64 55 62 70 L38 70 C36 55 39 45 50 41 Z"/>' +
    '<rect x="30" y="71" width="40" height="9" rx="3.5"/>';
  PIECE_SHAPES[GM.KNIGHT] =
    '<path d="M33 80 C33 64 37 55 44 49 C37 47 30 42 28 36 C27 32 28 28 31 25 L38 29 C40 22 45 17 52 16 L50 23 C62 26 68 37 69 51 C70 61 69 71 69 80 Z"/>' +
    '<circle class="pdetail" cx="44" cy="31" r="2.6"/>' +
    '<rect x="28" y="71" width="44" height="9" rx="3.5"/>';
  PIECE_SHAPES[GM.BISHOP] =
    '<circle cx="50" cy="19" r="5"/>' +
    '<path d="M50 26 C60 33 65 43 61 52 C68 57 66 67 50 69 C34 67 32 57 39 52 C35 43 40 33 50 26 Z"/>' +
    '<path class="pline" d="M50 35 L50 49 M44 42 L56 42"/>' +
    '<rect x="30" y="71" width="40" height="9" rx="3.5"/>';
  PIECE_SHAPES[GM.ROOK] =
    '<path d="M31 20 H41 V27 H46 V20 H54 V27 H59 V20 H69 V36 L63 40 V64 L69 69 H31 L37 64 V40 L31 36 Z"/>' +
    '<rect x="28" y="71" width="44" height="9" rx="3.5"/>';
  PIECE_SHAPES[GM.QUEEN] =
    '<circle cx="32" cy="24" r="3.5"/><circle cx="50" cy="19" r="3.5"/><circle cx="68" cy="24" r="3.5"/>' +
    '<path d="M29 46 L32 29 L42 42 L50 24 L58 42 L68 29 L71 46 L65 69 H35 Z"/>' +
    '<rect x="30" y="71" width="40" height="9" rx="3.5"/>';
  PIECE_SHAPES[GM.KING] =
    '<path d="M46 10 H54 V17 H61 V25 H54 V32 H46 V25 H39 V17 H46 Z"/>' +
    '<path d="M50 31 C63 35 68 46 66 69 H34 C32 46 37 35 50 31 Z"/>' +
    '<rect x="30" y="71" width="40" height="9" rx="3.5"/>';

  var NS = 'http://www.w3.org/2000/svg';

  function el(name, attrs, html) {
    var e = document.createElementNS(NS, name);
    for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (html) e.innerHTML = html;
    return e;
  }

  var UIBoard = {
    flipped: false,
    selected: -1,
    dragging: null,
    lastMove: null,
    checkSq: -1,
    hoverSq: -1,
    // App-provided hooks: getMoves() -> legal moves for displayed position (or [] when
    // interaction is off); onMove(from, to, promo).
    hooks: { getMoves: function () { return []; }, onMove: function () { } },

    init: function (wrapper) {
      this.wrapper = wrapper;
      this.svg = el('svg', { viewBox: '0 0 800 800', class: 'board-svg' });
      wrapper.appendChild(this.svg);

      this.gSquares = el('g', {});
      this.gCoords = el('g', { class: 'coords' });
      this.gHighlights = el('g', {});
      this.gThought = el('g', { class: 'thought-layer' });  // owned by UIOverlay
      this.gPieces = el('g', {});
      this.gDots = el('g', {});
      this.gDrag = el('g', {});
      var layers = [this.gSquares, this.gCoords, this.gHighlights, this.gThought, this.gPieces, this.gDots, this.gDrag];
      for (var i = 0; i < layers.length; i++) this.svg.appendChild(layers[i]);

      this.drawSquares();
      this.bindPointer();

      this.promoEl = document.createElement('div');
      this.promoEl.className = 'promo-picker hidden';
      wrapper.appendChild(this.promoEl);
    },

    // Screen x/y (SVG units) of a square's top-left, honoring flip.
    sqXY: function (sq) {
      var file = sq & 7, rank = sq >> 4;
      return this.flipped
        ? { x: (7 - file) * SQ, y: rank * SQ }
        : { x: file * SQ, y: (7 - rank) * SQ };
    },

    squareAt: function (clientX, clientY) {
      var r = this.svg.getBoundingClientRect();
      var x = (clientX - r.left) / r.width * 800;
      var y = (clientY - r.top) / r.height * 800;
      var file = Math.floor(x / SQ), rankFromTop = Math.floor(y / SQ);
      if (file < 0 || file > 7 || rankFromTop < 0 || rankFromTop > 7) return -1;
      return this.flipped
        ? GM.square(rankFromTop, 7 - file)
        : GM.square(7 - rankFromTop, file);
    },

    drawSquares: function () {
      this.gSquares.innerHTML = '';
      this.gCoords.innerHTML = '';
      for (var rank = 0; rank < 8; rank++) {
        for (var file = 0; file < 8; file++) {
          var sq = GM.square(rank, file);
          var p = this.sqXY(sq);
          this.gSquares.appendChild(el('rect', {
            x: p.x, y: p.y, width: SQ, height: SQ,
            class: ((rank + file) & 1) ? 'sq-light' : 'sq-dark',
            'data-sq': sq
          }));
        }
      }
      // Coordinates along the visual left/bottom edges.
      for (var i = 0; i < 8; i++) {
        var rankLabel = this.flipped ? i + 1 : 8 - i;
        var fileLabel = 'abcdefgh'[this.flipped ? 7 - i : i];
        this.gCoords.appendChild(el('text', { x: 5, y: i * SQ + 18, class: 'coord' }, '' + rankLabel));
        this.gCoords.appendChild(el('text', { x: i * SQ + SQ - 14, y: 795, class: 'coord' }, fileLabel));
      }
    },

    setFlipped: function (f) {
      this.flipped = f;
      this.drawSquares();
      this.refresh();
    },

    pieceMarkup: function (piece, x, y, extraClass) {
      var cls = 'piece ' + (GM.colorOf(piece) === GM.WHITE ? 'piece-w' : 'piece-b') + (extraClass ? ' ' + extraClass : '');
      return '<g class="' + cls + '" transform="translate(' + x + ',' + y + ')">' +
        PIECE_SHAPES[GM.typeOf(piece)] + '</g>';
    },

    /* Render from a GM.Board (or anything with .board Int8Array). */
    render: function (pos, opts) {
      opts = opts || {};
      this.pos = pos;
      this.lastMove = opts.lastMove !== undefined ? opts.lastMove : this.lastMove;
      this.checkSq = opts.checkSq !== undefined ? opts.checkSq : -1;
      this.refresh();
    },

    refresh: function () {
      if (!this.pos) return;
      var html = '', sq, p;
      for (sq = 0; sq < 128; sq++) {
        if (sq & 0x88) continue;
        var piece = this.pos.board[sq];
        if (!piece) continue;
        if (this.dragging && this.dragging.from === sq && this.dragging.moved) continue;
        p = this.sqXY(sq);
        html += this.pieceMarkup(piece, p.x, p.y);
      }
      this.gPieces.innerHTML = html;
      this.refreshHighlights();
      this.refreshDots();
    },

    refreshHighlights: function () {
      var html = '', p;
      if (this.lastMove) {
        p = this.sqXY(this.lastMove.from);
        html += '<rect class="hl-last" x="' + p.x + '" y="' + p.y + '" width="100" height="100"/>';
        p = this.sqXY(this.lastMove.to);
        html += '<rect class="hl-last" x="' + p.x + '" y="' + p.y + '" width="100" height="100"/>';
      }
      if (this.checkSq >= 0) {
        p = this.sqXY(this.checkSq);
        html += '<circle class="hl-check" cx="' + (p.x + 50) + '" cy="' + (p.y + 50) + '" r="44"/>';
      }
      if (this.selected >= 0) {
        p = this.sqXY(this.selected);
        html += '<rect class="hl-selected" x="' + (p.x + 2) + '" y="' + (p.y + 2) + '" width="96" height="96"/>';
      }
      this.gHighlights.innerHTML = html;
    },

    refreshDots: function () {
      var html = '';
      if (this.selected >= 0) {
        var moves = this.hooks.getMoves();
        for (var i = 0; i < moves.length; i++) {
          var m = moves[i];
          if (m.from !== this.selected) continue;
          var p = this.sqXY(m.to);
          html += m.captured
            ? '<circle class="dot-capture" cx="' + (p.x + 50) + '" cy="' + (p.y + 50) + '" r="46"/>'
            : '<circle class="dot" cx="' + (p.x + 50) + '" cy="' + (p.y + 50) + '" r="15"/>';
        }
      }
      this.gDots.innerHTML = html;
    },

    bindPointer: function () {
      var self = this;
      this.svg.addEventListener('pointerdown', function (e) {
        if (!self.promoEl.classList.contains('hidden')) return;
        var sq = self.squareAt(e.clientX, e.clientY);
        if (sq < 0) return;
        var moves = self.hooks.getMoves();

        // Click on a legal target of the current selection -> move.
        if (self.selected >= 0 && self.legalTarget(moves, self.selected, sq)) {
          self.attemptMove(self.selected, sq);
          self.clearSelection();
          return;
        }

        // Select a piece that has legal moves.
        var mine = moves.some(function (m) { return m.from === sq; });
        if (mine) {
          self.selected = sq;
          self.dragging = { from: sq, moved: false, pointerId: e.pointerId };
          self.svg.setPointerCapture(e.pointerId);
          self.refreshHighlights();
          self.refreshDots();
        } else {
          self.clearSelection();
        }
        e.preventDefault();
      });

      this.svg.addEventListener('pointermove', function (e) {
        if (!self.dragging || e.pointerId !== self.dragging.pointerId) return;
        var r = self.svg.getBoundingClientRect();
        var x = (e.clientX - r.left) / r.width * 800;
        var y = (e.clientY - r.top) / r.height * 800;
        if (!self.dragging.moved) {
          var start = self.sqXY(self.dragging.from);
          if (Math.abs(x - start.x - 50) < 18 && Math.abs(y - start.y - 50) < 18) return; // threshold
          self.dragging.moved = true;
          self.refresh();
        }
        var piece = self.pos.board[self.dragging.from];
        self.gDrag.innerHTML = piece ? self.pieceMarkup(piece, x - 50, y - 50, 'dragging') : '';
      });

      function endDrag(e) {
        if (!self.dragging || e.pointerId !== self.dragging.pointerId) return;
        var drag = self.dragging;
        self.dragging = null;
        self.gDrag.innerHTML = '';
        if (drag.moved) {
          var sq = self.squareAt(e.clientX, e.clientY);
          var moves = self.hooks.getMoves();
          if (sq >= 0 && self.legalTarget(moves, drag.from, sq)) {
            self.attemptMove(drag.from, sq);
            self.clearSelection();
          } else {
            self.refresh(); // snap back, keep selection
          }
        }
      }
      this.svg.addEventListener('pointerup', endDrag);
      this.svg.addEventListener('pointercancel', endDrag);
    },

    legalTarget: function (moves, from, to) {
      return moves.some(function (m) { return m.from === from && m.to === to; });
    },

    clearSelection: function () {
      this.selected = -1;
      this.refreshHighlights();
      this.refreshDots();
    },

    attemptMove: function (from, to) {
      var self = this;
      var moves = this.hooks.getMoves().filter(function (m) { return m.from === from && m.to === to; });
      if (!moves.length) return;
      if (moves[0].promo) {
        this.showPromoPicker(GM.colorOf(moves[0].piece), to, function (promo) {
          self.hooks.onMove(from, to, promo);
        });
      } else {
        this.hooks.onMove(from, to, 0);
      }
    },

    showPromoPicker: function (color, toSq, cb) {
      var self = this;
      var p = this.sqXY(toSq);
      this.promoEl.innerHTML = '';
      var choices = [GM.QUEEN, GM.ROOK, GM.BISHOP, GM.KNIGHT];
      choices.forEach(function (type) {
        var btn = document.createElement('button');
        btn.className = 'promo-btn';
        btn.innerHTML = '<svg viewBox="0 0 100 100">' + self.pieceMarkup(color | type, 0, 0) + '</svg>';
        btn.addEventListener('click', function () {
          self.promoEl.classList.add('hidden');
          cb(type);
        });
        self.promoEl.appendChild(btn);
      });
      // Position next to the promotion square (percentage of wrapper).
      this.promoEl.style.left = Math.min(p.x / 8, 62) + '%';
      this.promoEl.style.top = (p.y < 400 ? p.y / 8 : p.y / 8 - 7) + '%';
      this.promoEl.classList.remove('hidden');
    }
  };

  GM.UIBoard = UIBoard;
})(GM);
