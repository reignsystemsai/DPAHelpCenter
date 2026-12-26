// ../../../tmp/ref.mjs
var H = (t, c, ...k) => {
  const e = document.createElement(t);
  if (c) e.className = c;
  k.flat().forEach((x) => x != null && e.append(x));
  return e;
};
var WIN = () => "this month";
var tm = (d) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
var inT = () => true;
var SPOTS = {
  wide: { "Leads came in": [470, 70, 44], "DPA Department": [250, 212, 39], PREPHUB: [748, 212, 39], "Loan application": [250, 346, 33], Credit: [628, 346, 33], Taxes: [748, 346, 33], Income: [868, 346, 33], "Credit repair": [628, 474, 26], "Tax pro": [748, 474, 26], Lender: [250, 484, 39], Appraisal: [180, 708, 33], Realtor: [620, 708, 33], Underwriting: [180, 838, 33], "Title company": [470, 838, 33], "Home insurance": [620, 838, 33], "Home inspector": [770, 838, 33], "Clear to close": [470, 1010, 39], Closed: [470, 1142, 33], box: [940, 1210] },
  tall: { "Leads came in": [180, 56, 36], "DPA Department": [122, 188, 32], "Loan application": [122, 312, 24], Lender: [122, 436, 32], Appraisal: [46, 566, 24], Realtor: [204, 566, 24], Underwriting: [46, 690, 24], "Title company": [122, 690, 24], "Home insurance": [204, 690, 24], "Home inspector": [286, 690, 24], "Clear to close": [122, 852, 32], Closed: [122, 972, 24], PREPHUB: [180, 1140, 32], Credit: [70, 1268, 24], Taxes: [180, 1268, 24], Income: [290, 1268, 24], "Credit repair": [70, 1392, 22], "Tax pro": [180, 1392, 22], box: [360, 1484] }
};
var UNDER = ["Credit repair", "Tax pro", "Credit", "Taxes", "Income", "Underwriting", "Title company", "Home insurance", "Home inspector"];
var JOIN = ["Title company", "Home insurance", "Home inspector"];
var navyN = 0;
var circuit = (tree, phone) => {
  const spot = SPOTS[phone ? "tall" : "wide"], navyId = "chipNavy" + ++navyN, num = {};
  let wires = "", lights = "", chips = "", turn = 0;
  const hex = (x, y, q) => Array.from({ length: 6 }, (_, i) => (x + q * Math.sin(i * Math.PI / 3)).toFixed(1) + "," + (y - q * Math.cos(i * Math.PI / 3)).toFixed(1)).join(" ");
  const wire = (d, on) => {
    wires += '<path class="gl" d="' + d + '"/><path class="w' + (on ? "" : " no") + '" d="' + d + '"/>';
  };
  const leg = (x, y, kx, ky, m) => {
    const e = kx > x ? 12 : -12;
    return kx === x ? "V" + ky : "V" + (m - 12) + "L" + (x + e) + " " + m + "H" + (kx - e) + "L" + kx + " " + (m + 12) + "V" + ky;
  };
  const meet = spot["Clear to close"], bend = meet[1] - meet[2] - 32;
  const walk = ([a, b, q, go, kids], trail, deep) => {
    const [x, y, rad] = spot[a], under = UNDER.includes(a), t = rad + (phone ? 11 : 13), two = phone && under ? a.split(" ") : [a];
    num[a] = q;
    if (deep && q && !kids.some((k) => k[2])) {
      const sec = 2.4 * deep + 1.2;
      for (let i = 0; i < 2; i++) {
        const d = 'dur="' + sec.toFixed(1) + 's" begin="-' + ((turn * 1.1 + i * sec / 2) % sec).toFixed(2) + 's" repeatCount="indefinite"', m = '<animateMotion path="' + trail + '" ' + d + "/>";
        lights += '<path class="tail" pathLength="100" stroke-dasharray="9 100" stroke-dashoffset="9" d="' + trail + '"><animate attributeName="stroke-dashoffset" from="9" to="-91" ' + d + '/></path><circle class="halo" r="9">' + m + '</circle><circle class="run" r="4.5">' + m + "</circle>";
      }
      turn++;
    }
    kids.forEach((k) => {
      const [kx, ky] = spot[k[0]], m = k[0] === "Clear to close" ? bend : (y + ky) / 2 + 4;
      const path = phone && k[0] === "PREPHUB" ? "V115L192 127H334L346 139V" + (ky - 82) + "L334 " + (ky - 70) + "H192L180 " + (ky - 58) + "V" + ky : leg(x, y, kx, ky, m);
      wire("M" + x + " " + y + path, k[2]);
      walk(k, (trail || "M" + x + " " + y) + path, deep + 1);
    });
    const side = x + rad + (phone ? 18 : 24), low = y + rad + (phone ? 27 : 38);
    chips += '<g class="nd' + (q ? "" : " z") + '"' + (go ? ' data-go="' + go + '" tabindex="0" role="button" aria-label="' + a + ", " + q + '"' : "") + '><polygon class="pad" points="' + hex(x, y, rad + 15) + '"/><polygon class="edge" points="' + hex(x, y, rad + 9) + '"/><polygon class="core" points="' + hex(x, y, rad + 3) + '"/><path class="brk" d="' + [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => "M" + (x + i * t) + " " + (y + j * (t - 11)) + "V" + (y + j * t) + "H" + (x + i * (t - 11))).join("") + '"/><text class="q" x="' + x + '" y="' + (y + rad * 0.28).toFixed(1) + '" font-size="' + (rad * 0.8).toFixed(1) + '">' + q + "</text>" + (under ? (!JOIN.includes(a) && !kids.length ? "" : '<rect class="lb" x="' + (x - (phone ? 31 : 62)) + '" y="' + (low - 15) + '" width="' + (phone ? 62 : 124) + '" height="' + (phone && two.length > 1 ? 36 : 21) + '" rx="8"/>') + two.map((w, i) => '<text class="a m" x="' + x + '" y="' + (low + i * 15) + '">' + w + "</text>").join("") + (b ? '<text class="b m' + (/didn/.test(b) ? " hot" : "") + '" x="' + x + '" y="' + (low + two.length * 15 + 1) + '">' + esc(b) + "</text>" : "") : '<text class="a" x="' + side + '" y="' + (y + (b ? -1 : 5)) + '">' + a + "</text>" + (b ? '<text class="b' + (/waiting/.test(b) ? " hot" : "") + '" x="' + side + '" y="' + (y + 17) + '">' + b + "</text>" : "")) + "</g>";
  };
  walk(tree, "", 0);
  JOIN.forEach((a) => {
    const [x, y] = spot[a];
    wire("M" + x + " " + y + leg(x, y, meet[0], meet[1], bend), num[a] && num["Clear to close"]);
  });
  return '<svg class="' + (phone ? "fun-p" : "fun-w") + '" viewBox="0 0 ' + spot.box.join(" ") + '" style="--navy:url(#' + navyId + ') #021124" role="group" aria-label="Where they went"><defs><linearGradient id="' + navyId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>' + wires + lights + chips + "</svg>";
};
var esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
var referrals = (only) => {
  const all = (REFS?.sent || []).filter((q) => !only || q.kind === only).map((q) => ({ ...q, x: P.find((x) => x.id === q.id), at: new Date(q.at) })).filter((q) => q.x), box = H("div", "card rf", H("h3", "", "Referrals")), sum = H("div", "rf-s");
  [["tax", "Tax clients"], ["credit", "Credit repair clients"]].filter(([k]) => !only || k === only).forEach(([k, t]) => {
    const g = all.filter((q) => q.kind === k && q.status === "sent"), nw = g.filter((q) => inT(q.at)).length, name = REFS?.partners?.[k];
    sum.append(H("div", "", H("b", "", g.length), H("strong", "", t + " sent"), H("span", "", name ? "to " + name : "Nobody has this spot yet"), H("small", "", nw + " " + WIN())));
  });
  const word = (q) => q.status === "sent" ? "Sent" : ["failed", "uncertain"].includes(q.status) ? "Didn\u2019t go" : "Going out";
  box.append(sum, all.length ? H("div", "rf-l", ...all.slice(0, 25).map((q) => {
    const w = H("em", q.status === "sent" ? "" : "no", word(q));
    return H("div", "", H("strong", "", q.x.n), H("span", "", (q.kind === "tax" ? "Taxes" : "Credit repair") + " \u2192 " + (q.partner || "partner")), w, H("time", "", q.at.toLocaleDateString([], { month: "short", day: "numeric" }) + ", " + tm(q.at)));
  })) : H("p", "note", "Nobody has been sent yet. The first one shows here the moment it goes out."));
  return box;
};
function show() {
  const L = [["1", "Maria Lopez", "sent"], ["2", "James Carter", "sent"], ["3", "Tanya Brooks", "sent"]];
  P = L.map((q) => ({ id: q[0], n: q[1] }));
  REFS = { partners: { tax: "Jeffrey Taylor", credit: null }, sent: L.map((q, i) => ({ id: q[0], kind: "tax", status: q[2], partner: "Jeffrey Taylor", at: new Date(Date.now() - i * 53e6 - 2e6).toISOString() })) };
  const N = (a, b, q, k = []) => [a, b, q, "", k];
  const tree = N("Leads came in", "sample numbers", 40, [N("DPA Department", "100% ready", 8, [N("Loan application", "", 5, [N("Lender", "pre-approval", 2, [N("Appraisal", "lender side", 0, [N("Underwriting", "", 0, [N("Clear to close", "both sides done", 0, [N("Closed", "", 0)])])]), N("Realtor", "after approval", 1, [N("Title company", "", 0), N("Home insurance", "", 0), N("Home inspector", "", 0)])])])]), N("PREPHUB", "under 100%", 32, [N("Credit", "", 22, [N("Credit repair", "open spot", 0)]), N("Taxes", "", 7, [N("Tax pro", "Jeffrey Taylor", 3)]), N("Income", "", 27)])]);
  const box = H("div", "fun-s");
  box.innerHTML = circuit(tree) + circuit(tree, true);
  const map = H("div", "card fun", H("h3", "", "Where they went"), H("p", "note", "Preview with sample numbers. Not live yet."), box);
  return [map, referrals()];
}
var P = [];
var REFS = null;
export {
  show
};
