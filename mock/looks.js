// MOCK-UP ONLY: three looks for the same map. Each draws the live tree [name, note, people, x, level, page, children].
(() => {
const Y = [70, 222, 374, 526], R = [44, 39, 33, 33], W = 940, HGT = 622;
const flat = tree => { const N = [], E = [], F = []; let turn = 0;
  const go = ([a, b, q, x, lv, pg, kids], up, trail, trace) => { const y = Y[lv], n = { a, b, q, x, y, r: R[lv], lv, pg, leaf: !kids.length, share: up ? (up.q ? q / up.q : 0) : 1, up }; N.push(n);
    if (up && q && !kids.some(k => k[2])) F.push({ curve: trail, trace, s: 2.4 * lv + 1.2, at: turn++ });
    kids.forEach(k => { const ky = Y[k[4]], kx = k[3], m = (y + ky) / 2 + 4, c = 'C' + x + ' ' + (m + 16) + ' ' + kx + ' ' + (m - 16) + ' ' + kx + ' ' + ky, d = kx > x ? 12 : -12, t = kx === x ? 'V' + ky : 'V' + (m - 12) + 'L' + (x + d) + ' ' + m + 'H' + (kx - d) + 'L' + kx + ' ' + (m + 12) + 'V' + ky;
      E.push({ curve: 'M' + x + ' ' + y + c, trace: 'M' + x + ' ' + y + t, q: k[2] }); go(k, n, (trail || 'M' + x + ' ' + y) + c, (trace || 'M' + x + ' ' + y) + t); }); };
  go(tree, null, '', ''); return { N, E, F }; };
const arc = (x, y, r, p) => { const c = 2 * Math.PI * r; return 'cx="' + x + '" cy="' + y + '" r="' + r + '" stroke-dasharray="' + (c * Math.min(1, p)).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 ' + x + ' ' + y + ')"'; };
// A red dot with a tail of light behind it, from the top to the last place people have reached.
const flow = (F, k) => F.map(f => [0, 1].map(i => { const b = '-' + ((f.at * 1.1 + i * f.s / 2) % f.s).toFixed(2) + 's', d = 'dur="' + f.s.toFixed(1) + 's" begin="' + b + '" repeatCount="indefinite"', p = f[k];
  return '<path class="tail" pathLength="100" stroke-dasharray="9 100" stroke-dashoffset="9" d="' + p + '"><animate attributeName="stroke-dashoffset" from="9" to="-91" ' + d + '/></path><circle class="halo" r="9"><animateMotion path="' + p + '" ' + d + '/></circle><circle class="run" r="4.5"><animateMotion path="' + p + '" ' + d + '/></circle>'; }).join('')).join('');
const names = (n, gap) => n.leaf ? '<text class="a m" x="' + n.x + '" y="' + (n.y + n.r + gap + 20) + '">' + n.a + '</text>' + (n.b ? '<text class="b m" x="' + n.x + '" y="' + (n.y + n.r + gap + 37) + '">' + n.b + '</text>' : '')
  : '<text class="a" x="' + (n.x + n.r + gap + 6) + '" y="' + (n.y + (n.b ? -1 : 5)) + '">' + n.a + '</text>' + (n.b ? '<text class="b" x="' + (n.x + n.r + gap + 6) + '" y="' + (n.y + 17) + '">' + n.b + '</text>' : '');
const num = n => '<text class="q" x="' + n.x + '" y="' + (n.y + n.r * .28).toFixed(1) + '" font-size="' + (n.r * .8).toFixed(1) + '">' + n.q + '</text>';
const spin = (n, r, dash, cls, sec, back) => '<circle class="' + cls + '" cx="' + n.x + '" cy="' + n.y + '" r="' + r + '" stroke-dasharray="' + dash + '"><animateTransform attributeName="transform" type="rotate" from="' + (back ? 360 : 0) + ' ' + n.x + ' ' + n.y + '" to="' + (back ? 0 : 360) + ' ' + n.x + ' ' + n.y + '" dur="' + sec + 's" repeatCount="indefinite"/></circle>';
const g = (n, inner) => '<g class="nd' + (n.q ? '' : ' z') + '"' + (n.pg ? ' data-go="' + n.pg + '"' : '') + '>' + inner + '</g>';
const svg = s => '<svg viewBox="0 0 ' + W + ' ' + HGT + '">' + s + '</svg>';

// 1. Power core: solid navy reactors on white. The bold ring is the share that came through from the circle above.
const core = ({ N, E, F }) => svg('<defs><radialGradient id="k1" cx=".5" cy=".38"><stop offset="0" stop-color="#143A70"/><stop offset=".62" stop-color="#021124"/></radialGradient></defs>'
  + E.map(e => '<path class="w' + (e.q ? '' : ' no') + '" d="' + e.curve + '"/><path class="w2' + (e.q ? '' : ' no') + '" d="' + e.curve + '"/>').join('') + flow(F, 'curve')
  + N.map(n => g(n, '<circle class="pad" cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r + 15) + '"/>' + spin(n, n.r + 13, '1.5 5.2', 'tick', 46, n.lv % 2) + '<circle class="rail" cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r + 7) + '"/><circle class="gauge" ' + arc(n.x, n.y, n.r + 7, n.share) + '/>' + (n.q ? spin(n, n.r + 13, '14 ' + (2 * Math.PI * (n.r + 13) - 14).toFixed(1), 'scan', 7 + n.lv, 0) : '') + '<circle class="core" cx="' + n.x + '" cy="' + n.y + '" r="' + n.r + '"/>' + (n.q ? '<circle class="in" cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r - 5) + '"/>' : '') + num(n) + names(n, 17))).join(''));

// 2. Command deck: the whole map on a navy heads-up display.
const deck = ({ N, E, F }) => svg('<defs><pattern id="k2" width="28" height="28" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".9" fill="#7FA6E0" opacity=".22"/></pattern><radialGradient id="k3" cx=".5" cy=".1" r=".9"><stop offset="0" stop-color="#12386F" stop-opacity=".75"/><stop offset="1" stop-color="#021124" stop-opacity="0"/></radialGradient><linearGradient id="k4" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9CC0FF" stop-opacity="0"/><stop offset="1" stop-color="#9CC0FF" stop-opacity=".13"/></linearGradient></defs>'
  + '<rect width="' + W + '" height="' + HGT + '" fill="url(#k3)"/><rect width="' + W + '" height="' + HGT + '" fill="url(#k2)"/><rect class="sweep" width="' + W + '" height="90" fill="url(#k4)"><animate attributeName="y" from="-90" to="' + HGT + '" dur="8s" repeatCount="indefinite"/></rect>'
  + E.map(e => '<path class="gl' + (e.q ? '' : ' no') + '" d="' + e.curve + '"/><path class="w' + (e.q ? '' : ' no') + '" d="' + e.curve + '"/>').join('') + flow(F, 'curve')
  + N.map(n => g(n, '<circle class="aura" cx="' + n.x + '" cy="' + n.y + '" r="' + (n.r + 16) + '"/><circle class="core" cx="' + n.x + '" cy="' + n.y + '" r="' + n.r + '"/>' + spin(n, n.r + 12, '2 4.6', 'tick', 60, n.lv % 2) + '<circle class="gauge" ' + arc(n.x, n.y, n.r + 6, n.share) + '/>' + spin(n, n.r + 17, '26 ' + ((2 * Math.PI * (n.r + 17)) / 3 - 26).toFixed(1), 'seg', 16 + n.lv * 3, n.lv % 2) + num(n) + names(n, 20))).join(''));

// 3. Circuit: hexagon chips on straight traces, light running through the wires.
const hex = (x, y, r) => Array.from({ length: 6 }, (_, i) => (x + r * Math.sin(i * Math.PI / 3)).toFixed(1) + ',' + (y - r * Math.cos(i * Math.PI / 3)).toFixed(1)).join(' ');
const brk = (n, s) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => 'M' + (n.x + i * s) + ' ' + (n.y + j * (s - 11)) + 'V' + (n.y + j * s) + 'H' + (n.x + i * (s - 11))).join('');
const chip = ({ N, E, F }) => svg('<defs><linearGradient id="k5" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>'
  + E.map(e => '<path class="gl' + (e.q ? '' : ' no') + '" d="' + e.trace + '"/><path class="w' + (e.q ? '' : ' no') + '" d="' + e.trace + '"/>').join('') + flow(F, 'trace')
  + N.map(n => g(n, '<polygon class="pad" points="' + hex(n.x, n.y, n.r + 15) + '"/><polygon class="edge" points="' + hex(n.x, n.y, n.r + 9) + '"/><polygon class="core" points="' + hex(n.x, n.y, n.r + 3) + '"/><path class="brk" d="' + brk(n, n.r + 13) + '"/>' + num(n) + names(n, 17))).join(''));

const css = `.lk{padding:24px 26px;margin-bottom:16px;position:relative}.lk h3{font:800 20px Inter,Arial,sans-serif;margin:0}.lk .tag{display:inline-block;margin:0 0 6px;font:700 13px Inter,Arial,sans-serif;color:#D22630}.lk p{margin:5px 0 0;font-size:14px;color:#5A6478}
.lk .sv{overflow-x:auto;scrollbar-width:none;margin-top:14px}.lk .sv::-webkit-scrollbar{display:none}.lk svg{display:block;width:100%;min-width:800px;height:auto}.lk svg path,.lk svg circle,.lk svg polygon{fill:none}
.lk .q{fill:#fff;font-family:Inter,Arial,sans-serif;font-weight:300;text-anchor:middle}.lk .a{fill:#021124;font:700 15px Inter,Arial,sans-serif}.lk .b{fill:#5A6478;font:400 13px Inter,Arial,sans-serif}.lk .m{text-anchor:middle}.lk [data-go]{cursor:pointer}
.lk svg .run{fill:#D22630}.lk svg .halo{fill:#D22630;opacity:.22}.lk svg .tail{stroke:#D22630;stroke-width:3;stroke-linecap:round;opacity:.75}.lk .z .q{fill:#D22630}
.l1 svg .w{stroke:#DFE6F2;stroke-width:7}.l1 svg .w2{stroke:#fff;stroke-width:2}.l1 svg .w.no{stroke:#EBEFF7}.l1 svg .pad{fill:#fff}.l1 svg .tick{stroke:#8A9BB8;stroke-width:4}.l1 svg .rail{stroke:#DFE6F2;stroke-width:3}.l1 svg .gauge{stroke:#021124;stroke-width:3;stroke-linecap:round}.l1 svg .scan{stroke:#D22630;stroke-width:4}.l1 svg .core{fill:url(#k1)}.l1 svg .in{stroke:#fff;stroke-opacity:.2}.l1 .z .core{fill:#fff!important;stroke:#D22630;stroke-width:1.5}.l1 .z .tick{stroke:#D3DBE9!important}
.l2 .sv{border-radius:20px;background:linear-gradient(165deg,#06203F,#021124 55%);box-shadow:inset 0 0 0 1px rgba(156,192,255,.16),0 22px 50px rgba(2,17,36,.28)}.l2 .a{fill:#fff}.l2 .b{fill:#9DB2D3}.l2 svg .w{stroke:#8FB4EC;stroke-width:1.6}.l2 svg .gl{stroke:#6FA0F0;stroke-width:9;opacity:.13}.l2 svg .w.no{stroke:#35507A}.l2 svg .gl.no{opacity:.05}.l2 svg .core{fill:#04182F;stroke:#BFD6FF;stroke-width:1.4}.l2 svg .aura{fill:#5E93EE;opacity:.1}.l2 svg .tick{stroke:#8FB4EC;stroke-width:3;opacity:.55}.l2 svg .gauge{stroke:#fff;stroke-width:2.6;stroke-linecap:round}.l2 svg .seg{stroke:#8FB4EC;stroke-width:1.4}.l2 svg .run{fill:#FF3B46}.l2 svg .halo{fill:#FF3B46;opacity:.35}.l2 svg .tail{stroke:#FF3B46}.l2 .z .core{stroke:#4A6694!important}.l2 .z .tick,.l2 .z .seg{opacity:.28}.l2 .z .q{fill:#FF5660}.l2 .z .aura{opacity:.03}
.l3 .sv{border-radius:20px;background:linear-gradient(180deg,#fff,#EEF3FC)}.l3 svg .gl{stroke:#DFE6F2;stroke-width:6;stroke-linejoin:round}.l3 svg .w{stroke:#7F92B4;stroke-width:1.2}.l3 svg .w.no{stroke:#C9D3E4}.l3 svg .pad{fill:#F8FAFE}.l3 svg .edge{stroke:#021124;stroke-width:1.2}.l3 svg .core{fill:url(#k5)}.l3 svg .brk{stroke:#D22630;stroke-width:2}.l3 .z .core{fill:#fff!important;stroke:#D22630;stroke-width:1.4}.l3 .z .edge{stroke:#C9D3E4!important}.l3 .z .brk{stroke:#C9D3E4!important}
@media(prefers-reduced-motion:reduce){.lk .run,.lk .halo,.lk .tail,.lk .scan,.lk .sweep{display:none}}`;
let key = '', kept = null;
window.__looks = (tree, open) => {
  const k = JSON.stringify(tree); if (k === key && kept) return kept; key = k;
  if (!document.getElementById('lkcss')) { const s = document.createElement('style'); s.id = 'lkcss'; s.textContent = css; document.head.append(s); }
  const m = flat(tree); kept = document.createElement('div'); kept.className = 'fun-looks';
  [['l1', 'Option 1 · Power core', 'Navy reactors on white. The dark ring shows how much of the circle above came through.', core], ['l2', 'Option 2 · Command deck', 'The whole map on a navy heads-up display.', deck], ['l3', 'Option 3 · Circuit', 'Chips and straight wires, with light running through them.', chip]].forEach(([c, t, d, f]) => {
    const e = document.createElement('div'); e.className = 'card lk ' + c; e.innerHTML = '<div class="tag">' + t + '</div><h3>Where they went</h3><p>' + d + '</p><div class="sv">' + f(m) + '</div>'; e.querySelectorAll('[data-go]').forEach(n => n.onclick = () => open(n.dataset.go)); kept.append(e); });
  return kept;
};
})();
