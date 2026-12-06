// Mirino con la sagoma del codice a barre sopra la fotocamera (#video).
// Tutto avviene al caricamento: index.html non viene toccato. Il <video> resta lo stesso
// elemento (stesso id e attributi), viene solo spostato dentro un contenitore che
// compare e sparisce insieme a lui.
(function () {
  'use strict';

  var HINT = 'Inquadra il codice a barre nel riquadro';
  var SUBHINT = 'Tieni il telefono fermo, a 10-15 cm';
  var SAMPLE = '8076800195057';

  var CSS = [
    '#scan-guide{position:relative;width:100%;height:clamp(260px,72vw,300px);border-radius:12px;overflow:hidden;isolation:isolate;background:var(--ink,#172921)}',
    '#scan-guide[hidden]{display:none}',
    '#scan-guide video{display:block;position:absolute;inset:0;width:100%;height:100%;max-height:none;object-fit:cover;border-radius:0}',
    '#scan-guide video[hidden]{display:none}',
    '.scan-guide-stage{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:0 16px;pointer-events:none}',
    '.scan-guide-frame{position:relative;width:75%;aspect-ratio:2.2/1;border-radius:12px;background:rgba(23,41,33,.14);box-shadow:0 0 0 100vmax rgba(23,41,33,.7);box-shadow:0 0 0 100vmax color-mix(in srgb,var(--ink,#172921) 70%,transparent)}',
    '.scan-guide-corner{position:absolute;width:28px;height:28px;border:3px solid #fff}',
    '.scan-guide-corner.tl{top:0;left:0;border-width:3px 0 0 3px;border-top-left-radius:12px}',
    '.scan-guide-corner.tr{top:0;right:0;border-width:3px 3px 0 0;border-top-right-radius:12px}',
    '.scan-guide-corner.bl{bottom:0;left:0;border-width:0 0 3px 3px;border-bottom-left-radius:12px}',
    '.scan-guide-corner.br{bottom:0;right:0;border-width:0 3px 3px 0;border-bottom-right-radius:12px}',
    '.scan-guide-bars{position:absolute;inset:0;width:100%;height:100%;display:block}',
    '.scan-guide-bars rect{fill:#fff;opacity:.34}',
    '.scan-guide-bars text{fill:#fff;opacity:.5;font:500 10px/1 ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:1.6px;text-anchor:middle}',
    '.scan-guide-sweep{position:absolute;inset:8% 5%;overflow:hidden}',
    '.scan-guide-line{position:absolute;inset:0;border-bottom:2px solid #a8d5be;border-bottom-color:color-mix(in srgb,var(--green,#165843) 35%,#fff);background:linear-gradient(to bottom,rgba(255,255,255,0) 72%,rgba(255,255,255,.14));animation:scan-guide-sweep 2.4s ease-in-out infinite alternate}',
    '@keyframes scan-guide-sweep{from{transform:translateY(-100%)}to{transform:translateY(0)}}',
    '@media (prefers-reduced-motion:reduce){.scan-guide-line{animation:none;display:none}}',
    '.scan-guide-hint{position:relative;z-index:1;margin:0;max-width:300px;text-align:center;color:#fff;text-shadow:0 1px 2px rgba(23,41,33,.6)}',
    '.scan-guide-hint span{display:block}',
    '.scan-guide-hint .scan-guide-main{font-size:15px;line-height:1.3;font-weight:500}',
    '.scan-guide-hint .scan-guide-sub{margin-top:4px;font-size:13px;line-height:1.3;opacity:.82}'
  ].join('\n');

  // Codifica EAN-13 vera, così la sagoma assomiglia a un codice vero.
  var L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  var PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
  function complement(bits) { return bits.replace(/./g, function (b) { return b === '1' ? '0' : '1'; }); }
  function reverse(bits) { return bits.split('').reverse().join(''); }

  function modules(code) {
    var parity = PARITY[+code[0]];
    var left = '';
    var right = '';
    for (var i = 0; i < 6; i++) {
      var l = L[+code[i + 1]];
      left += parity[i] === 'L' ? l : reverse(complement(l));
      right += complement(L[+code[i + 7]]);
    }
    return '101' + left + '01010' + right + '101';
  }

  var NS = 'http://www.w3.org/2000/svg';
  function svg(name, attrs) {
    var node = document.createElementNS(NS, name);
    for (var key in attrs) node.setAttribute(key, attrs[key]);
    return node;
  }

  function silhouette() {
    var bits = modules(SAMPLE);
    var x0 = 22;
    var unit = 176 / bits.length;
    var root = svg('svg', { 'class': 'scan-guide-bars', viewBox: '0 0 220 100', preserveAspectRatio: 'xMidYMid meet', focusable: 'false' });
    var i = 0;
    while (i < bits.length) {
      if (bits[i] === '0') { i++; continue; }
      var start = i;
      while (i < bits.length && bits[i] === '1') i++;
      var guard = start < 3 || i > bits.length - 3 || (start >= 45 && i <= 50);
      root.appendChild(svg('rect', { x: (x0 + start * unit).toFixed(2), y: 14, width: ((i - start) * unit).toFixed(2), height: guard ? 66 : 60 }));
    }
    function digits(text, cx) {
      var node = svg('text', { x: cx, y: 91 });
      node.textContent = text;
      root.appendChild(node);
    }
    digits(SAMPLE[0], 12);
    digits(SAMPLE.slice(1, 7), x0 + 24 * unit);
    digits(SAMPLE.slice(7), x0 + 71 * unit);
    return root;
  }

  function el(tag, cls) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    return node;
  }

  function build() {
    var video = document.getElementById('video');
    if (!video || !video.parentNode) return;
    if (document.getElementById('scan-guide')) return;

    var style = document.createElement('style');
    style.id = 'scan-guide-style';
    style.textContent = CSS;
    document.head.appendChild(style);

    var wrap = el('div');
    wrap.id = 'scan-guide';
    video.parentNode.insertBefore(wrap, video);
    wrap.appendChild(video);

    var stage = el('div', 'scan-guide-stage');

    var frame = el('div', 'scan-guide-frame');
    frame.setAttribute('aria-hidden', 'true');
    frame.appendChild(silhouette());
    var sweep = el('div', 'scan-guide-sweep');
    sweep.appendChild(el('div', 'scan-guide-line'));
    frame.appendChild(sweep);
    ['tl', 'tr', 'bl', 'br'].forEach(function (pos) { frame.appendChild(el('span', 'scan-guide-corner ' + pos)); });

    var hint = el('p', 'scan-guide-hint');
    var main = el('span', 'scan-guide-main');
    main.textContent = HINT;
    var sub = el('span', 'scan-guide-sub');
    sub.textContent = SUBHINT;
    hint.appendChild(main);
    hint.appendChild(sub);

    stage.appendChild(frame);
    stage.appendChild(hint);
    wrap.appendChild(stage);

    function sync() { wrap.hidden = video.hidden; }
    sync();
    new MutationObserver(sync).observe(video, { attributes: true, attributeFilter: ['hidden'] });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
