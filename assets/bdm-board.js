/* RealtorLeve BDM board. One file, used by the LeadLeve app (the BDM and their agents) and by Doug's Manager.
   BdmBoard.mount(element, { call(action, body), signOut }) draws it inside its own shadow root, so page styles never mix. */
window.BdmBoard = (() => {
  const CSS = `
:host{all:initial;display:block;font:16px/1.45 Inter,system-ui,sans-serif;color:var(--n);text-align:left;color-scheme:light;--n:#021124;--r:#D22630;--s:#52617C;--l:#D5DEEE;--soft:#AEBBD2;--glass:rgba(255,255,255,.72)}
*{box-sizing:border-box;min-width:0}

h1,h2,h3,p,ul,ol{margin:0;padding:0}button,select{font:inherit;color:inherit;cursor:pointer;border:0;background:none}
:focus-visible{outline:3px solid var(--r);outline-offset:3px}.glass{background:var(--glass);border-radius:26px;box-shadow:0 16px 44px rgba(2,17,36,.07),inset 0 1px 0 #fff}
.slide{overflow-x:auto;scrollbar-width:none}.slide::-webkit-scrollbar{display:none}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}


#page{width:min(1280px,100%);margin:auto;padding:26px 24px}
.top{display:flex;justify-content:space-between;align-items:center;gap:14px 24px;flex-wrap:wrap;margin-bottom:20px}
.top h1{font-size:42px;line-height:1;font-weight:900;letter-spacing:-.045em}.top p{color:var(--s);margin-top:6px}
.ctl{display:flex;gap:10px;align-items:center;flex-wrap:wrap}.ctl select,.ctl button{height:46px;padding:0 18px;border-radius:99px;background:#fff;font-weight:600;box-shadow:0 6px 18px rgba(2,17,36,.07)}
.live{display:flex;align-items:center;gap:9px;font-weight:700}.live i{width:10px;height:10px;border-radius:50%;background:var(--r);animation:p 1.6s infinite}
@keyframes p{0%{box-shadow:0 0 0 0 rgba(210,38,48,.45)}80%{box-shadow:0 0 0 11px rgba(210,38,48,0)}100%{box-shadow:0 0 0 0 rgba(210,38,48,0)}}
.boss{padding:28px 30px 20px;display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:14px 38px}
.who{display:flex;align-items:center;gap:14px}.av{flex:none;width:52px;height:52px;border-radius:50%;background:var(--n);color:#fff;display:grid;place-items:center;font-weight:800;font-size:17px}
.who h2{font-size:24px;font-weight:800;letter-spacing:-.025em;line-height:1.15}.who span{color:var(--s);font-size:15px}
.big{display:flex;align-items:baseline;gap:12px;margin:18px 0 0}.big b{font-size:76px;line-height:.95;font-weight:800;letter-spacing:-.06em;font-variant-numeric:tabular-nums}.big span{font-size:18px;font-weight:600}.big em{font-style:normal;color:var(--s);font-weight:500;display:block;font-size:15px}
#chart{height:230px;position:relative;margin-top:6px}#chart svg{width:100%;height:100%;display:block;overflow:visible}#chart text{font:500 13px Inter;fill:var(--s)}
#tip{position:absolute;pointer-events:none;background:#fff;border-radius:14px;box-shadow:0 12px 34px rgba(2,17,36,.2);padding:11px 14px;font-size:14px;z-index:3;white-space:nowrap}#tip b{display:block}#tip div{display:flex;justify-content:space-between;gap:18px;color:var(--s)}#tip .hot{color:var(--n);font-weight:700}
.feed h3{font-size:18px;font-weight:800;margin:6px 0 4px}.feed li{list-style:none;padding:11px 0;border-bottom:1px solid var(--l);font-size:15px;line-height:1.35}.feed li b{display:block}.feed li span{color:var(--s)}.feed time{float:right;color:var(--s);font-variant-numeric:tabular-nums;margin-left:10px}
.feed li.new{animation:in .7s ease}@keyframes in{from{opacity:0;transform:translateY(-14px)}}
@container bdm (max-width:900px){#page{padding:18px 14px}.top h1{font-size:34px}.boss{grid-template-columns:minmax(0,1fr);padding:22px 18px}.big b{font-size:60px}#chart{height:200px}.feed li:nth-child(n+4){display:none}}



.kids{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:14px}
.kid{padding:18px 16px 12px;text-align:left;display:block;width:100%;transition:box-shadow .2s,transform .2s}.kid:hover{transform:translateY(-2px)}.kid[aria-pressed=true]{box-shadow:0 0 0 3px var(--n),0 18px 44px rgba(2,17,36,.16)}
.kid .av{width:40px;height:40px;font-size:14px}.kid .who{gap:10px}.kid h3{font-size:17px;font-weight:800;letter-spacing:-.015em;line-height:1.2}.kid .who span{font-size:14px}
.kid .num{display:flex;align-items:flex-end;justify-content:space-between;gap:10px;margin:14px 0 8px}.kid .num b{font-size:40px;font-weight:800;letter-spacing:-.05em;line-height:.9}.kid .num small{font-size:14px;color:var(--s)}
.kid svg{width:92px;height:36px;overflow:visible}.kid dl{margin:0;display:grid;grid-template-columns:repeat(3,1fr);border-top:1px solid var(--l);padding-top:10px}.kid dl div{display:grid}.kid dt{font-size:13px;color:var(--s);order:2}.kid dd{margin:0;font-size:20px;font-weight:700}
.kid .last{font-size:13px;color:var(--s);margin-top:8px}.kid.pop{animation:pop .9s ease}@keyframes pop{30%{box-shadow:0 0 0 4px var(--r),0 18px 44px rgba(210,38,48,.2)}}
.wm span{color:var(--r)}.who h2 small{font-size:15px;font-weight:600;color:var(--s);letter-spacing:0}
.mine{grid-column:1/-1;border-top:1px solid var(--l);margin-top:8px;padding-top:20px;display:grid;grid-template-columns:minmax(0,1fr) 300px auto;gap:18px 28px;align-items:center}.mine h3{font-size:19px;font-weight:800;letter-spacing:-.02em}.mine p{font-size:15px;color:var(--s)}
.mine dl{margin:0;display:grid;grid-template-columns:repeat(5,1fr);text-align:center}.mine dl div{display:grid}.mine dt{order:2;font-size:13px;font-weight:700;color:var(--s);letter-spacing:.08em}.mine dd{margin:0;font-size:26px}
.see{height:48px;padding:0 22px;border-radius:99px;background:var(--n);color:#fff;font-weight:700;min-width:172px;white-space:nowrap}.see[aria-pressed=true]{background:var(--r)}
.lk{grid-column:1/-1;display:grid;grid-template-columns:subgrid;align-items:center}.lk code{font:700 17px Inter;overflow-wrap:anywhere;text-align:center}
@container bdm (max-width:900px){.mine{grid-template-columns:minmax(0,1fr);gap:14px}.lk{gap:12px;border-top:1px solid var(--l);padding-top:18px}.lk code{text-align:left}.see{width:100%}}
.key{margin:18px 4px 4px;font-size:15px;color:var(--s)}.key b{color:var(--n);font-weight:800;margin:0 3px 0 12px}.key b:first-child{margin-left:0}
.kid{cursor:pointer}.kid .hd{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.on5{display:flex;align-items:center;gap:6px;font-size:13px;font-weight:600;color:#1F8A5B}.on5 i{width:8px;height:8px;border-radius:50%;background:#1F8A5B}.idle .on5{color:var(--s)}.idle .on5 i{background:var(--soft)}
.kid .em{font-size:14px;color:var(--s);margin-top:2px}.kid .sp{display:block;width:100%;height:36px;margin:14px 0 10px}
.kid dl{grid-template-columns:repeat(5,1fr);border-bottom:1px solid var(--l);padding:10px 0}.kid dl div{text-align:center}.kid dd{font-size:22px;font-weight:400}.kid dt{font-weight:700;letter-spacing:.08em}
.acts{display:grid;grid-template-columns:1fr 1fr;gap:7px;margin-top:12px}.acts button{height:44px;border-radius:99px;font-size:14px;font-weight:600;background:#fff;box-shadow:0 3px 10px rgba(2,17,36,.08)}.acts .go{background:#1F8A5B;color:#fff}.acts .no{color:var(--r)}.acts .sel{background:var(--n);color:#fff}.acts button:disabled{opacity:.45;cursor:default}
.ct{font-size:14px;color:var(--s);margin-top:10px}
.hint{font-size:15px;color:var(--s);margin:14px 4px 0}
@container bdm (max-width:1090px){.kids{gap:10px}.kid{padding:14px 11px 12px}.kid h3{font-size:16px}.kid .hd{display:block}.kid dd{font-size:18px}.acts{grid-template-columns:1fr}.acts button{height:40px}}@container bdm (max-width:640px){.kid .hd{display:flex}.kid{padding:18px 16px 12px}.kid dd{font-size:22px}.acts{grid-template-columns:1fr 1fr}.acts button{height:44px}#leads{margin-bottom:-8px}#road{margin-top:-16px}.kids{display:flex;overflow-x:auto;scroll-snap-type:x mandatory;margin:0 -14px;padding:6px 14px 14px;scrollbar-width:none}.kids::-webkit-scrollbar{display:none}.kid{flex:0 0 230px;scroll-snap-align:center}}


.sec{padding:26px 30px;margin-top:22px}.sec>header{display:flex;justify-content:space-between;align-items:baseline;gap:8px 20px;flex-wrap:wrap}.sec h2{font-size:26px;font-weight:800;letter-spacing:-.03em}.sec header p{color:var(--s)}
.fh{display:flex;justify-content:space-between;align-items:baseline;gap:6px 20px;flex-wrap:wrap;margin:34px 4px 0}.fh h2{font-size:26px;font-weight:800;letter-spacing:-.03em}.fh p{color:var(--s)}.kids{position:relative;z-index:1}.road svg{display:block;width:100%;height:auto}.road path{fill:none}
.road .gl{stroke:#DFE6F2;stroke-width:6}.road .w{stroke:#7F92B4;stroke-width:1.2}.road .w.no{stroke:#C9D3E4}.road .run{fill:var(--r)}.road .halo{fill:var(--r);opacity:.22}.road .tail{stroke:var(--r);stroke-width:3;stroke-linecap:round;opacity:.75}
.road .pad{fill:#F8FAFE}.road .edge{fill:none;stroke:var(--n);stroke-width:1.2}.road .core{}.road .brk{stroke:var(--r);stroke-width:2}.road .z .core{stroke:var(--r);stroke-width:1.4}.road .z .edge,.road .z .brk{stroke:#C9D3E4}
.road text{font-family:Inter,sans-serif}.road .q{fill:#fff;font-weight:300;text-anchor:middle}.road .z .q{fill:var(--r)}.road .a{fill:var(--n);font-size:17px;font-weight:700}.road .bigt{font-size:21px;font-weight:800}.road .b{fill:var(--s);font-size:15px}.road .pick .edge{stroke-width:4}.road .hot{stroke:var(--r)!important;stroke-width:2.5!important}.road .end{text-anchor:end}.road .cap{font-size:15px;font-weight:700;fill:var(--r);text-anchor:middle;paint-order:stroke;stroke:#F4F8FF;stroke-width:8px}@container bdm (max-width:640px){.road .bigt{font-size:18px}.road .a:not(.bigt){font-size:14px}.road .b{font-size:13px!important}.road .cap{font-size:13px}.road .b{font-size:14px}}.road .stop .b{fill:var(--r);font-weight:700}.road .stop .edge{stroke:var(--r);stroke-width:2.5}
.road .nd{cursor:pointer}.road .nd:focus{outline:none}.road .nd:focus-visible .edge{stroke:var(--r);stroke-width:4}@media(prefers-reduced-motion:reduce){.road .run,.road .halo,.road .tail{display:none}}
@container bdm (max-width:900px){.sec{padding:22px 18px}}


.sec table{border-collapse:collapse;width:100%;min-width:1120px;margin-top:12px}.sec th{font-size:14px;font-weight:600;color:var(--s);text-align:left;padding:10px 14px 10px 0;border-bottom:1px solid var(--l)}.sec td{padding:14px 14px 14px 0;border-bottom:1px solid var(--l);white-space:nowrap;font-variant-numeric:tabular-nums}.sec td:first-child{font-weight:700;font-size:17px}
.sec tr.new td{animation:hl 2.4s ease}@keyframes hl{0%{background:rgba(210,38,48,.14)}}.st{display:flex;gap:5px;align-items:center}.st i{width:9px;height:9px;border-radius:50%;background:var(--l)}.st i.d{background:var(--n)}.st i.h{background:var(--r)}.st span{margin-left:7px;font-weight:600}
.pk{height:40px;padding:0 12px;border-radius:99px;background:var(--r);color:#fff;font-weight:700;font-size:15px;max-width:168px}.pk.set{background:#E8EFFC;color:var(--n)}.pk option{background:#fff;color:var(--n)}
.late{color:var(--r);font-weight:700}.tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-top:14px}.tabs::-webkit-scrollbar{display:none}.tabs button{flex:none;height:44px;padding:0 17px;border-radius:99px;font-weight:600;color:var(--s)}.tabs [aria-pressed=true]{background:var(--n);color:#fff}
.more{display:block;margin:16px auto 0;height:48px;padding:0 26px;border-radius:99px;background:#fff;font-weight:700;box-shadow:0 6px 18px rgba(2,17,36,.08)}
.who .av,.kid .who .av{color:#fff}.more[hidden]{display:none}.kid svg{width:84px;margin-right:6px}



.bf{display:grid;grid-template-columns:minmax(0,1fr) 360px;gap:20px 34px;margin-top:16px}.bf .slide{max-height:520px;overflow:auto}.bf table{min-width:560px;margin-top:0}.sum{display:flex;gap:10px 28px;flex-wrap:wrap;align-items:center;margin-top:18px}.sum p{font-size:20px;font-weight:700;letter-spacing:-.01em;flex:1;min-width:240px}.sum button{height:48px;padding:0 22px;border-radius:99px;background:var(--n);color:#fff;font-weight:700}
.why{display:inline-flex;gap:6px}.why b{padding:5px 12px;border-radius:99px;background:#E8EFFC;font-size:15px;font-weight:700}.told{color:#1F8A5B;font-weight:600}
.auto h3{font-size:18px;font-weight:800}.auto>p{font-size:15px;color:var(--s);margin:2px 0 12px}.auto li{list-style:none;margin-bottom:12px}.auto li b{font-size:15px;display:block;margin-bottom:5px}.auto li span{display:block;background:#E9EDF4;border-radius:18px 18px 18px 5px;padding:11px 15px;font-size:15px;line-height:1.4}
@container bdm (max-width:900px){.bf{grid-template-columns:minmax(0,1fr)}}

#wrap{container:bdm/inline-size}.load{padding:80px 0;text-align:center;color:var(--s);font-size:17px}.samp{background:#fff;border-radius:16px;padding:13px 18px;margin:0 0 16px;font-weight:600;box-shadow:0 6px 18px rgba(2,17,36,.06)}
[hidden]{display:none!important}a{color:inherit;text-decoration:none}.none{color:var(--s)!important;font-weight:400!important;font-size:16px!important}
.kid.open{display:grid;place-content:center;justify-items:center;gap:4px;text-align:center;border-radius:26px;background:rgba(255,255,255,.5);box-shadow:inset 0 0 0 1.5px var(--l);min-height:300px;color:var(--s);font-size:15px}.kid.open i{font:300 44px/1 Inter;color:var(--r)}.kid.open b{color:var(--n);font-size:17px}
.af{display:grid;gap:8px;margin-top:12px}.af input{font:inherit;font-size:16px;color:var(--n);width:100%;height:44px;border:0;border-bottom:1px solid var(--soft);background:transparent;border-radius:0;padding:0 2px}.af input:focus{outline:none;border-bottom-color:var(--n)}.err{color:var(--r);font-size:14px;font-weight:600}
.ct a{color:var(--n);font-weight:600;overflow-wrap:anywhere}.ct button{font-weight:700;color:var(--r);min-height:36px;margin-right:12px}
.nx{display:flex;align-items:center;gap:2px 10px;flex-wrap:wrap;width:max-content;max-width:290px}.mk{height:40px;padding:0 15px;border-radius:99px;background:var(--n);color:#fff;font-weight:700;font-size:15px}.un{color:var(--s);text-decoration:underline;min-height:40px}.sec td a{font-weight:500}
#say{position:fixed;left:50%;bottom:26px;transform:translate(-50%,90px);opacity:0;background:var(--n);color:#fff;padding:14px 22px;border-radius:99px;font-weight:600;transition:.25s;z-index:60;max-width:88vw;pointer-events:none}#say.on{transform:translate(-50%,0);opacity:1}#say.bad{background:var(--r)}
.dz{color:var(--s);white-space:nowrap}.csl{grid-column:1/-1;color:var(--s)!important}.csl button{color:var(--r);font-weight:700;min-height:44px;padding:0 6px}.ct small{font-size:14px}
.cs{position:fixed;inset:0;z-index:80;display:grid;place-items:center;padding:16px;background:rgba(2,17,36,.45);overflow:auto}.cs form,.cs .box{width:min(460px,100%);background:#fff;color:var(--n);border-radius:26px;padding:28px 26px;box-shadow:0 24px 70px rgba(2,17,36,.4)}.cs .box{width:min(620px,100%);max-height:86vh;overflow:auto}.cs h3{font-size:26px;font-weight:800;letter-spacing:-.03em}.cs h4{margin:20px 0 6px;font-size:16px}.cs p{font-size:17px;color:var(--s);margin-top:6px}.cs .box p{color:var(--n)}.cs .nt{color:var(--r)!important;font-weight:600}
.cs .ph{display:block;margin-top:20px;font-size:15px;font-weight:600;color:var(--s)}.cs input[type=tel]{display:block;width:100%;font:600 20px Inter;color:var(--n);height:48px;border:0;border-bottom:1.5px solid var(--soft);border-radius:0;background:none;padding:0}.ck{display:flex;gap:14px;margin-top:22px;cursor:pointer;align-items:flex-start}.ck input{flex:none;width:28px;height:28px;margin:0;accent-color:var(--n)}.ck b{display:block;font-size:18px;line-height:1.3}.ck small{display:block;font-size:14px;color:var(--s);margin-top:6px;line-height:1.4}.cs .go{width:100%;height:54px;border-radius:99px;background:var(--n);color:#fff;font-weight:700;font-size:17px;margin-top:22px}
.lit{border-radius:26px;box-shadow:0 0 0 4px var(--r),0 18px 50px rgba(2,17,36,.14)!important}
.tr{position:fixed;right:24px;bottom:24px;width:min(400px,calc(100vw - 28px));background:#fff;color:var(--n);border-radius:24px;padding:22px 24px;box-shadow:0 24px 70px rgba(2,17,36,.32);z-index:70}.tr small{font-size:14px;color:var(--s);font-weight:600}.tr h3{font-size:23px;font-weight:800;letter-spacing:-.03em;margin:4px 0 6px}.tr p{font-size:17px;line-height:1.45}.tr div{display:flex;gap:8px;margin-top:18px;justify-content:flex-end}.tr button{height:46px;padding:0 20px;border-radius:99px;font-weight:700}.tr button:first-child{margin-right:auto;padding-left:0;color:var(--s)}.tr .go{background:var(--n);color:#fff}
#page{padding-bottom:60px}#leads .q,#road .q{pointer-events:none}
@media(max-width:640px){.tr{right:14px;bottom:14px;padding:18px 20px}.tr h3{font-size:21px}.tr p{font-size:16px}}
@container bdm (max-width:640px){.sec table.cl td:first-child,.sec table.cl th:first-child,.bf td:first-child,.bf th:first-child{position:sticky;left:0;z-index:1;background:#FCFDFF;max-width:38vw;white-space:normal;padding-right:12px}.sec td{padding-top:12px;padding-bottom:12px}
.ctl{width:100%;gap:8px}.ctl select,.ctl button{height:44px;padding:0 14px}.ctl .live{margin-right:auto}.ctl #team{flex:1 0 100%}.mk,.un,.pk{height:44px;min-height:44px}.nx{flex-wrap:wrap;gap:4px 10px;width:max-content;max-width:205px}.nx .late{flex:1 0 100%}.sec td a{display:inline-block;padding:11px 0}.ctl{gap:6px}.ctl select,.ctl button{padding:0 11px}.ctl .live{padding-left:6px}.key b{margin-left:8px}.kid.open{flex:0 0 200px;min-height:230px}.tabs button{padding:0 15px}.sum button,.more{width:100%}#tip{max-width:78vw}}
`;
  const H = 36e5, D = 864e5, FIVE = [0, 1, 2, 3, 4], ME = 5;
  const S = ['DPA ready', 'Loan officer call', 'Application submitted', 'Realtor notified', 'Showings scheduled', 'Under contract', 'Closed'];
  const NEXT = ['Book the loan officer call', 'Call, then application', 'Lender review', 'Realtor books showings', 'Find the home', 'Closing day', 'Done'];
  const MARK = { 3: ['showing_at', 'Showings scheduled'], 4: ['contract_at', 'Under contract'], 5: ['closed_at', 'Closed'] };
  const K = ['Credit', 'Taxes', 'Income'], RANGES = [['Today', 0], ['Yesterday', -1], ['1 week', 7], ['2 weeks', 14], ['1 month', 30], ['3 months', 90], ['6 months', 6], ['12 months', 12]];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const first = n => String(n || '').trim().split(/\s+/)[0] || 'Agent', digits = p => String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''), tel = p => { const d = digits(p); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : p || 'No phone'; };
  const short = n => { const p = String(n).trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p.at(-1)[0]}.` : p[0]; };
  const fd = (t, o) => new Date(t).toLocaleString('en-US', o), clk = t => fd(t, { hour: 'numeric', minute: '2-digit' }), full = t => fd(t, { month: 'short', day: 'numeric' }) + ', ' + clk(t);
  const sod = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }, add = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); }, mon = (t, n) => { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(1); d.setMonth(d.getMonth() + n); return d.getTime(); };
  const DS = { queued: 'scheduled', dialing: 'on the call', done: 'called', 'no-answer': 'no answer', busy: 'busy', failed: 'did not go through', canceled: 'canceled' };
  const ms = v => v ? Date.parse(v) : 0;
  const hx = (x, y, q) => Array.from({ length: 6 }, (_, i) => (x + q * Math.sin(i * Math.PI / 3)).toFixed(1) + ',' + (y - q * Math.cos(i * Math.PI / 3)).toFixed(1)).join(' ');
  const seg = (d, on, hot) => `<path class="gl" d="${d}"/><path class="w${on ? '' : ' no'}${hot ? ' hot' : ''}" d="${d}"/>`;
  const light = (d, sec, off = 0, n = 2) => Array.from({ length: n }, (_, i) => { const t = `dur="${sec}s" begin="-${(i * sec / n + off).toFixed(2)}s" repeatCount="indefinite"`, m = `<animateMotion path="${d}" ${t}/>`; return `<path class="tail" pathLength="100" stroke-dasharray="9 100" stroke-dashoffset="9" d="${d}"><animate attributeName="stroke-dashoffset" from="9" to="-91" ${t}/></path><circle class="halo" r="8">${m}</circle><circle class="run" r="4">${m}</circle>`; }).join('');

  // Sample people, shown only during the tour and labeled as a sample.
  function sample(real) {
    let seed = 11; const R = () => (seed = (seed * 16807) % 2147483647) / 2147483647, now = Date.now(), iso = t => t ? new Date(t).toISOString() : null;
    const F = 'Maya Jordan Alicia Devin Keisha Luis Brianna Omar Tiana Elena Troy Jasmine Rafael Monique Caleb Destiny Hector Amara Darnell Imani'.split(' ');
    const agents = [['Nina Cole', 'Miami'], ['Andre Watts', 'Orlando'], ['Sofia Marin', 'Tampa'], ['Kevin Brooks', 'Jacksonville'], ['Tasha Greene', 'Fort Lauderdale']].map(([name, city], i) => ({ id: 's' + i, slot: i + 1, name, city, email: first(name).toLowerCase() + '@example.com', phone: '305555010' + i, active: true, slug: first(name).toLowerCase() }));
    const odds = [.74, .62, .7, .8, .6, .85], gap = [.4, 2, 2, 1, 6, 10], clients = [];
    for (let i = 0; i < 96; i++) {
      const t0 = now - R() * 29 * D, p = R() < .5, t = [t0]; let at = t0, go = true, g = 0;
      if (p) { g = at + (4 + R() * 20) * D; go = R() < .45 && g < now; if (go) at = g; else g = 0; }
      for (let s = 0; go && s < 6; s++) { const n = at + gap[s] * D * (.25 + R() * 1.4); if (R() > odds[s] || n > now) break; t.push(n); at = n; }
      const own = R() < .16, k = [0, 1, 2].filter(() => R() < .5);
      clients.push({ id: 'c' + i, n: F[i % F.length] + ' ' + 'BCDFGHJLMNPRSTVW'[i % 16] + '.', ph: '30555501' + String(i).padStart(2, '0'), a: own ? null : agents[Math.min(4, R() * R() * 7 | 0)].id, r: own && t.length > 3 ? 's' + (i % 5) : null, p, k: p && !g ? (k.length ? k : [0]) : [],
        in: iso(t0), ready: iso(p ? g : t0), call: iso(t[1]), app: iso(t[2]), appr: iso(t[3]), show: iso(t[4]), contract: iso(t[5]), closed: iso(t[6]), told: iso(t0) });
    }
    return { ...real, agents: real.role === 'agent' ? agents.slice(0, 1) : agents, clients: real.role === 'agent' ? clients.filter(c => c.a === 's0') : clients, sample: true };
  }

  function mount(host, { call, signOut }) {
    const root = host.shadowRoot || host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>${CSS}</style><div id="wrap"><div id="page"><p class="load">Loading…</p></div></div><div id="say" role="status"></div>`;
    const $ = i => root.getElementById(i), key = 'bdm_tour_v1';
    let board, real, A = [], T = [], C = [], B, sel = null, step = null, show = 8, fresh = null, bf = 0, range = 4, now = Date.now(), form = null, ct = null, busy = false, dead = false, timer, tourAt = -1, rk = '', wk = '', drawn = false, sig = '', wasSm = false;
    const agentView = () => board.role === 'agent', st = c => c.s, side = c => c.s < 0 ? 'P' : c.s < 3 ? 'L' : c.s < 6 ? 'R' : 'C';
    const inS = (c, s) => s === null || (typeof s !== 'string' ? c.s === s : s[0] === 'K' ? c.s < 0 && c.p.includes(+s[1]) : side(c) === s);
    const inR = (b, a = sel) => C.filter(c => c.t0 >= b[0][0] && c.t0 < b.at(-1)[1] && (a === null || c.a === a));
    const W0 = () => root.querySelector('#page').clientWidth, isSm = () => W0() <= 640;

    function take(b, quiet) {
      board = b; const slots = FIVE.map(i => b.agents.find(a => a.slot === i + 1) || null);
      T = slots.map((a, i) => a ? { ...a, i, n: a.name } : { i, n: '', empty: true });
      A = [...T, { i: ME, n: b.team?.name || 'BDM', slug: b.team?.slug }];
      const at = id => { const f = T.find(a => a.id === id); return f ? f.i : ME; }, before = new Set(C.map(c => c.id));
      C = b.clients.map(c => {
        const q = [c.ready, c.call, c.app, c.appr, c.show, c.contract, c.closed].map(ms); let s = -1; q.forEach((v, i) => { if (v) s = i; });
        return { id: c.id, n: c.n, ph: c.ph, a: at(c.a), r: c.r ? at(c.r) : null, own: !c.a, was: c.p, p: c.k, s, q, t0: ms(c.in), last: Math.max(ms(c.in), ...q), d: c.daisy, told: ms(c.told) };
      });
      fresh = quiet && before.size ? C.find(c => !before.has(c.id)) || null : null; now = Date.now();
    }
    function buckets() {
      const i = range, t0 = sod(now), b = [];
      if (i < 2) { const s = add(t0, i ? -1 : 0); for (let h = 7; h < 21; h++) b.push([s + h * H - (h === 7 ? 7 * H : 0), s + (h + 1) * H + (h === 20 ? 3 * H : 0), fd(s + h * H, { hour: 'numeric' }), fd(s + h * H, { weekday: 'short', month: 'short', day: 'numeric' }) + ', ' + fd(s + h * H, { hour: 'numeric' })]); }
      else if (i < 5) for (let d = RANGES[i][1] - 1; d >= 0; d--) { const s = add(t0, -d); b.push([s, add(s, 1), RANGES[i][1] > 7 ? fd(s, { month: 'short', day: 'numeric' }) : fd(s, { weekday: 'short', day: 'numeric' }), fd(s, { weekday: 'long', month: 'short', day: 'numeric' })]); }
      else if (i === 5) for (let d = 12; d >= 0; d--) { const s = add(t0, -7 * d - 6); b.push([s, add(s, 7), fd(s, { month: 'short', day: 'numeric' }), 'Week of ' + fd(s, { month: 'short', day: 'numeric' })]); }
      else for (let m = RANGES[i][1] - 1; m >= 0; m--) { const s = mon(now, -m); b.push([s, mon(now, 1 - m), fd(s, { month: 'short' }), fd(s, { month: 'long', year: 'numeric' })]); }
      return b;
    }
    const nums = x => { const k = s => x.filter(c => c.s >= s).length; return [['S', 'Sent in', x.length], ['A', 'Application submitted', k(2)], ['P', 'Pre-approved', k(3)], ['U', 'Under contract', k(5)], ['C', 'Closed', k(6)]].map(q => `<div><dt title="${q[1]}">${q[0]}</dt><dd>${q[2]}</dd></div>`).join(''); };

    function frame() {
      const av = agentView(), who = av ? board.agents[0] : null, name = av ? who.name : board.team.name, slug = av ? who.slug : board.team.slug;
      $('page').innerHTML = `<header class="top"><div><h1 class="wm">REALTOR<span>LEVE</span></h1><p id="clock"></p></div><div class="ctl">${board.teams?.length > 1 ? `<select id="team" aria-label="BDM">${board.teams.map(t => `<option value="${esc(t.id)}"${t.id === board.team.id ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select>` : ''}<span class="live"><i></i><span>${board.sample ? 'Sample' : 'Live'}</span></span><select id="range" aria-label="Time period">${RANGES.map((r, i) => `<option value="${i}"${i === range ? ' selected' : ''}>${r[0]}</option>`).join('')}</select><button id="tour">Tour</button>${signOut ? '<button id="out">Log out</button>' : ''}</div></header>
      ${board.sample ? '<p class="samp">These are sample people, so you can see how it works. Your real clients show when the tour ends.</p>' : ''}
      <section class="boss glass" id="boss"><div><div class="who"><span class="av">${esc(name.split(/\s+/).map(x => x[0]).slice(0, 2).join(''))}</span><div><h2>${esc(name)}${av ? '' : ' <small>(BDM)</small>'}</h2><span>${av ? esc(['Agent ' + who.slot, who.city].filter(Boolean).join(' · ')) : 'Business development manager · <span id="act"></span>'}</span></div></div>
        <div class="big"><b id="total">0</b><span><span id="totalL"></span><em id="prev"></em></span></div><div id="chart"><svg role="img" aria-label="Clients sent in over time"></svg><div id="tip" hidden></div></div></div>
        <div class="feed"><h3>Coming in now</h3><ul id="feed" aria-live="polite"></ul></div>
        <div class="mine" id="mine">${av ? '' : `<div><h3>${esc(first(name))}’s own clients</h3><p>People ${esc(first(name))} sends in directly. When one is pre-approved, it goes to an agent automatically.</p></div><dl id="mineN"></dl><button class="see" id="see" aria-pressed="false"></button>`}
        <div class="lk"><div><h3>${av ? 'Your link' : esc(first(name)) + '’s link for Instagram'}</h3><p>${av ? 'Share it with your buyers. Everyone who uses it is counted as yours.' : 'Goes in the bio. Everyone who uses it is counted here.'}</p></div><code id="lk">dpahelpcenter.com/${esc(slug)}</code><button class="see" data-copy="https://www.dpahelpcenter.com/${esc(slug)}">Copy link</button></div>${board.me && !board.sample ? `<p class="csl">${board.me.ok ? 'Calls and texts are on for ' + esc(tel(board.me.phone)) + '.' : 'Calls and texts are off. You get emails only.'} <button id="csOn">${board.me.ok ? 'Change' : 'Turn on'}</button></p>` : ''}</div></section>
      <header class="fh" id="flow"><h2 id="roadT"></h2><p id="roadN"></p></header>
      <p class="key"><b>S</b> Sent in <b>A</b> Application submitted <b>P</b> Pre-approved <b>U</b> Under contract <b>C</b> Closed</p>
      ${av ? '' : '<div class="road" id="leads"></div><section class="kids" id="kids" aria-label="Agents"></section>'}
      <div class="road" id="road"></div>
      <section class="sec glass" id="brief"><header><h2>${av ? 'Your clients in PrepHub' : 'Realtor brief'}</h2><p>${av ? 'What each one is working on' : 'Who they sent in, and why they’re in PrepHub'}</p></header><div class="tabs" id="bfT"${av ? ' hidden' : ''}></div><div class="sum"><p id="bfS"></p><button id="bfC">Copy brief</button></div>
        <div class="bf"><div class="slide" tabindex="0" aria-label="Clients in PrepHub"><table><thead><tr><th>Client</th><th>In PrepHub for</th><th>Since</th><th>Days</th><th>Realtor told</th></tr></thead><tbody id="bfR"></tbody></table></div><div class="auto"><h3 id="bfH"></h3><p>By text and email, the moment the client moves</p><ul id="bfM"></ul></div></div></section>
      <section class="sec glass" id="clients"><header><h2>Clients</h2><p id="listN"></p></header><div class="tabs" id="tabs"></div><div class="slide" tabindex="0" aria-label="Client list"><table class="cl"><thead><tr><th>Client</th>${av || isSm() ? '<th>Next</th>' : ''}<th>Phone</th>${av ? '' : '<th>Agent</th>'}<th>Came in</th><th>Step</th><th>Last move</th><th>Days</th>${av || isSm() ? '' : '<th>Next</th>'}</tr></thead><tbody id="rows"></tbody></table></div><button class="more" id="more">Show more</button></section>`;
      rk = wk = ''; drawn = true; wasSm = isSm(); ro.disconnect(); ro.observe($('page'));
    }
    function chart() {
      const el = $('chart').querySelector('svg'), W = el.clientWidth || 700, Hh = el.clientHeight || 230, p = 26, top = 16, all = inR(B, null), team = agentView() ? [] : A.filter(a => !a.empty);
      const v = B.map(b => { const x = all.filter(c => c.t0 >= b[0] && c.t0 < b[1]); return { n: x.length, s: sel === null ? 0 : x.filter(c => c.a === sel).length, by: team.map(a => x.filter(c => c.a === a.i).length) }; }), mx = Math.max(4, ...v.map(x => x.n)), sp = mx > 80 ? 40 : mx > 40 ? 20 : mx > 16 ? 10 : mx > 8 ? 4 : 2, tk = Math.ceil(mx / sp) * sp, y = n => Hh - p - (Hh - p - top) * n / tk, w = (W - 30) / B.length, bw = Math.min(30, w * .62), ev = Math.ceil(B.length / (W / 64));
      const bar = (x, n, from, f) => { if (!n) return ''; const y1 = y(from + n), y0 = y(from), r = Math.min(4, (y0 - y1) / 2); return `<path fill="${f}" d="M${x} ${y0}V${y1 + r}q0 ${-r} ${r} ${-r}H${x + bw - r}q${r} 0 ${r} ${r}V${y0}Z"/>`; };
      let h = ''; for (let g = 0; g <= tk; g += sp) h += `<line x1="30" x2="${W}" y1="${y(g)}" y2="${y(g)}" stroke="#D5DEEE"/><text x="0" y="${y(g) + 4}">${g}</text>`;
      v.forEach((q, i) => { const x = 30 + i * w + (w - bw) / 2, cur = now >= B[i][0] && now < B[i][1]; h += sel === null ? bar(x, q.n, 0, '#021124') : bar(x, q.s, 0, '#D22630') + bar(x, q.n - q.s, q.s + (q.s ? .06 * tk / 4 : 0), '#C3CEE0');
        if (cur) h += `<circle cx="${x + bw / 2}" cy="${y(q.n) - 9}" r="5" fill="#D22630"><animate attributeName="r" values="4;7;4" dur="1.6s" repeatCount="indefinite"/></circle>`;
        if ((B.length - 1 - i) % ev === 0) h += `<text x="${x + bw / 2}" y="${Hh - 5}" text-anchor="middle">${B[i][2]}</text>`; h += `<rect data-i="${i}" x="${30 + i * w}" y="0" width="${w}" height="${Hh - p}" fill="transparent"/>`; });
      el.innerHTML = h; const tip = $('tip');
      el.onpointermove = e => { const i = e.target.dataset?.i; if (i === undefined) { tip.hidden = true; return; } tip.hidden = false; tip.innerHTML = `<b>${B[i][3]}: ${v[i].n} ${v[i].n === 1 ? 'client' : 'clients'}</b>` + team.map((a, j) => `<div class="${sel === a.i ? 'hot' : ''}"><span>${esc(a.n)}</span><span>${v[i].by[j]}</span></div>`).join(''); const cx = 30 + i * w + w / 2; tip.style.left = Math.max(0, Math.min(W - 190, cx - 90)) + 'px'; tip.style.top = '-14px'; }; el.onpointerleave = () => tip.hidden = true;
    }
    const hex = (x, y, q, n, t, u, go, o = {}) => { const k = q + 11, un = o.pos === 'under', tx = un ? x : x + q + 22, ty = un ? y + q + 31 : y - 2, sty = un ? ' style="text-anchor:middle;paint-order:stroke;stroke:#F4F8FF;stroke-width:7px"' : '';
      return `<g class="nd${n ? '' : ' z'}${o.hot ? ' stop' : ''}${String(step) === String(go) ? ' pick' : ''}" data-s="${go}" tabindex="0" role="button" aria-label="${esc(t)}, ${n}"><rect x="${un ? x - 70 : x - q - 8}" y="${y - q - 8}" width="${un ? 140 : q * 2 + 210}" height="${q * 2 + (un ? 60 : 16)}" fill="transparent"/><polygon class="pad" points="${hx(x, y, q + 13)}"/><polygon class="edge" points="${hx(x, y, q + 8)}"/><polygon class="core" fill="${n ? 'url(#nv) #021124' : '#fff'}" points="${hx(x, y, q + 2)}"/><path class="brk" d="${[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => 'M' + (x + a * k) + ' ' + (y + b * (k - 10)) + 'V' + (y + b * k) + 'H' + (x + a * (k - 10))).join('')}"/><text class="q" x="${x}" y="${y + q * .28}" font-size="${q * (n > 999 ? .6 : .82)}">${n}</text><text class="a${o.big ? ' bigt' : ''}" x="${tx}" y="${ty}"${sty}>${esc(t)}</text><text class="b" x="${tx}" y="${ty + 20}"${sty}>${esc(u)}</text></g>`; };
    const GR = '<defs><linearGradient id="nv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#17407A"/><stop offset=".55" stop-color="#021124"/></linearGradient></defs>';
    const spots = (W, sm) => { const g = W0() <= 1090 ? 10 : 14, w = (W - 4 * g) / 5; return T.map(a => sm ? W / 2 : a.i * (w + g) + w / 2); };
    function wires() {
      const el = $('leads'); if (!el) return; const W = el.clientWidth, sm = isSm(), x = inR(B), by = T.map(a => x.filter(c => c.a === a.i).length), hot = sel ?? (fresh ? fresh.a : null), td = x.filter(c => sod(c.t0) === sod(now)).length, k = JSON.stringify([W, sm, x.length, by, hot, td, step === null]); if (k === wk) return; wk = k;
      const cx = W / 2, y = 58, h = sm ? 150 : 158, X = spots(W, sm); let w = '', l = '';
      (sm ? [`M${cx} ${y}V${h}`] : X.map(q => Math.abs(q - cx) < 2 ? `M${cx} ${y}V${h}` : `M${cx} ${y}V122H${q}V${h}`)).map((d, i) => [d, sm ? x.length : by[i], !sm && hot === i, i]).sort((a, b) => a[2] - b[2]).forEach(([d, on, q, i]) => { w += seg(d, on, q); if (on) l += light(d, 2.6, i * .55, 1); });
      el.innerHTML = `<svg viewBox="0 0 ${W} ${h}" role="group" aria-label="Leads coming in">${GR}${w}${l}${hex(cx, y, 40, x.length, sm ? 'Leads' : 'Leads coming in', td ? td + ' today' + (sm ? '' : ', sorted by link') : sm ? 'by link' : 'sorted by whose link they used', 'null', { big: 1 })}</svg>`;
    }
    const fields = (a, i) => `<form class="af" data-form="${i}"><input name="name" placeholder="First and last name" aria-label="Name" autocomplete="off" maxlength="80" required value="${esc(a.n)}"><input name="phone" type="tel" placeholder="Cell" aria-label="Cell" autocomplete="off" required value="${esc(a.phone ? tel(a.phone) : '')}"><input name="email" type="email" placeholder="Email (their login)" aria-label="Email" autocomplete="off" required value="${esc(a.email || '')}"><input name="city" placeholder="City" aria-label="City" autocomplete="off" maxlength="40" value="${esc(a.city || '')}"><p class="err" role="alert"></p><div class="acts"><button class="go" type="submit">${a.empty || !a.active ? 'Activate' : 'Save'}</button><button type="button" data-close>Cancel</button></div></form>`;
    function kids() {
      if (!$('kids')) return;
      $('kids').innerHTML = T.map(a => {
        if (form === a.i) return `<div class="kid glass" data-a="${a.i}"><div class="hd"><h3>${a.empty ? 'Agent ' + (a.i + 1) : esc(a.n)}</h3></div>${fields(a, a.i)}</div>`;
        if (a.empty) return `<button class="kid open" data-add="${a.i}"><i>+</i><b>Agent ${a.i + 1}</b><span>Open spot. Tap to add.</span></button>`;
        const x = inR(B, a.i), v = B.map(b => x.filter(c => c.t0 >= b[0] && c.t0 < b[1]).length), m = Math.max(1, ...v), pt = v.map((n, i) => [i / (v.length - 1) * 92, 33 - n / m * 28]), l = C.filter(c => c.a === a.i).at(-1);
        return `<div class="kid glass${fresh && fresh.a === a.i ? ' pop' : ''}${a.active ? '' : ' idle'}" data-a="${a.i}" aria-pressed="${sel === a.i}"><div class="hd"><h3>${esc(a.n)}</h3><span class="on5"><i></i>${a.active ? 'Active' : 'Off'}</span></div><p class="em">Agent ${a.i + 1}${a.city ? ' · ' + esc(a.city) : ''}</p><p class="em">Link: /${esc(a.slug || '')}</p><svg class="sp" viewBox="-5 0 102 36" preserveAspectRatio="none" aria-hidden="true"><polyline vector-effect="non-scaling-stroke" points="${pt.map(q => q.join()).join(' ')}" fill="none" stroke="#021124" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/></svg><dl>${nums(x)}</dl><p class="last">${l ? 'Last client ' + (sod(l.t0) === sod(now) ? 'today, ' + clk(l.t0) : full(l.t0)) : 'No clients yet'}</p><div class="acts"><button class="${a.active ? 'go' : ''}" data-on="${a.i}">${a.active ? 'Active' : 'Activate'}</button><button class="no" data-off="${a.i}" ${a.active ? '' : 'disabled'}>Deactivate</button><button class="${sel === a.i ? 'sel' : ''}" data-rev="${a.i}" aria-pressed="${sel === a.i}">Review</button><button data-ct="${a.i}" aria-expanded="${ct === a.i}">Contact</button></div>${ct === a.i ? `<p class="ct"><a href="tel:+1${digits(a.phone)}">${esc(tel(a.phone))}</a><br><a href="mailto:${esc(a.email)}">${esc(a.email)}</a><br><button data-copy="https://www.dpahelpcenter.com/${esc(a.slug)}">Copy link</button> <button data-edit="${a.i}">Edit</button><br><small>${a.ok ? 'Calls and texts are on' : 'Email only until they say yes at login'}</small></p>` : ''}</div>`;
      }).join('');
      $('act').textContent = T.filter(a => a.active).length + ' of 5 agents active';
    }
    function road() {
      const el = $('road'), av = agentView(), W = el.clientWidth, sm = isSm(), x = inR(B), N = x.length, at = S.map((_, i) => x.filter(c => c.s === i).length), got = S.map((_, i) => x.filter(c => c.s >= i).length), n = q => x.filter(c => side(c) === q).length, ph = x.filter(c => c.was).length, pn = n('P'), kn = K.map((_, i) => x.filter(c => inS(c, 'K' + i)).length);
      let stop = 0; at.forEach((v, i) => { if (i < 6 && v > at[stop]) stop = i; }); if (pn >= at[stop]) stop = -1; const top1 = stop < 0 ? pn : at[stop];
      $('roadT').textContent = av ? 'Where your clients are' : sel === null ? 'Where clients are' : 'Where ' + first(A[sel].n) + '’s clients are'; $('roadN').textContent = N ? `${pn} in PrepHub · ${n('L')} with the loan officer · ${n('R')} with the realtor · ${n('C')} closed` : 'No clients in this time yet';
      const own = x.filter(c => c.a === ME).length, k = JSON.stringify([W, sm, at, ph, kn, own, sel, step, T.map(a => a.active)]); if (k === rk) return; rk = k;
      const cx = W / 2, XL = W * (sm ? .175 : .2), XP = W - XL, XR = cx, XC = (XL + XR) / 2, P = 134, y0 = av ? 60 : 112, Y = i => y0 + 130 + (i - 1) * P + (i === 7 ? 34 : 0), h1 = Y(7) + 94, q = sm ? 26 : 30, U = { pos: 'under' }, hot = i => top1 > 0 && i === stop, now_ = i => hot(i) ? `${at[i]} here, the most` : `${at[i]} here now`, o = i => ({ ...U, hot: hot(i) });
      let w = '', l = '', h = ''; const X = spots(W, sm), j = 36;
      if (!av) (sm ? [`M${cx} 0V${y0}`] : X.map(q => Math.abs(q - cx) < 2 ? `M${cx} 0V${y0}` : `M${q} 0V${j}H${cx}V${y0}`)).map((d, i) => { const on = sm ? N : x.some(c => c.a === i); return [d, on, !sm && sel === i, i]; }).sort((a, b) => a[2] - b[2]).forEach(([d, on, q, i]) => { w += seg(d, on, q); if (on) l += light(d, 2.4, i * .5, 1); });
      const m = y0 + 68, c = Y(7) - 62, toL = `V${m - 10}L${cx - 10} ${m}H${XL + 10}L${XL} ${m + 10}`, toP = `V${m - 10}L${cx + 10} ${m}H${XP - 10}L${XP} ${m + 10}`, endL = `V${c - 10}L${XL + 10} ${c}H${XC - 10}L${XC} ${c + 10}V${Y(7)}`, endR = `V${c - 10}L${XR - 10} ${c}H${XC + 10}L${XC} ${c + 10}V${Y(7)}`, M = `M${cx} ${y0}`;
      w += seg(M + toL + 'V' + Y(4), got[0]) + seg(M + toP + 'V' + Y(4), ph) + seg(`M${XL} ${Y(4)}${endL}`, got[6]) + seg(`M${XR} ${Y(4)}V${Y(6)}`, got[4]) + seg(`M${XR} ${Y(6)}${endR}`, got[6]) + seg(`M${XP} ${Y(1)}H${XL}`, ph > pn, ph > pn) + seg(`M${XL} ${Y(4)}H${XR}`, got[3], got[3]);
      let far = 0; got.forEach((v, i) => { if (v) far = i; });
      if (got[0]) l += light(M + toL + `V${Y(Math.min(far, 3) + 1)}` + (far > 2 ? `H${XR}` : '') + (far > 3 ? `V${Y(Math.min(far, 5) + 1)}` : '') + (far > 5 ? endR : ''), 4 + far * 1.3, 0, 3);
      if (got[6]) l += light(`M${XL} ${Y(4)}${endL}`, 4, 1, 1);
      if (ph) { let z = 0; kn.forEach((v, i) => { if (v) z = i + 1; }); l += light(M + toP + `V${Y(z + 1)}`, 4 + z, .7, 2) + (ph > pn ? light(`M${XP} ${Y(1)}H${XL}`, 3.4, 1.2, 1) : ''); }
      const big = sm ? 29 : 36;
      h += hex(XL, Y(1), big, got[0], 'DPA ready', hot(0) ? `${at[0]} to book, the most` : sm ? `${at[0]} to book` : `${at[0]} still to book a call`, 0, { ...o(0), big: 1 }) + hex(XL, Y(2), q, got[1], sm ? 'Loan officer' : 'Loan officer, call booked', now_(1), 1, o(1)) + hex(XL, Y(3), q, got[2], sm ? 'App submitted' : S[2], now_(2), 2, o(2)) + hex(XL, Y(4), q, got[3], 'Pre-approved', 'waits on closing', 3, U);
      h += hex(XP, Y(1), big, ph, 'PrepHub', hot(-1) ? `${pn} here, the most` : `${pn} here now`, 'P', { ...o(-1), big: 1 }) + K.map((t, i) => hex(XP, Y(i + 2), q, kn[i], t, 'working on it', 'K' + i, U)).join('');
      h += `<text class="bigt" x="${XR}" y="${Y(4) - 86}" fill="#021124" style="text-anchor:middle">Realtor</text><text class="b" x="${XR}" y="${Y(4) - 64}" style="text-anchor:middle">${n('R')} with them now</text>`;
      h += hex(XR, Y(4), q, got[3], S[3], now_(3), 3, o(3)) + hex(XR, Y(5), q, got[4], sm ? 'Showings' : S[4], now_(4), 4, o(4)) + hex(XR, Y(6), q, got[5], S[5], now_(5), 5, o(5)) + hex(XC, Y(7), big, got[6], 'Closed', 'loan and home', 6, { ...U, big: 1 });
      h += `<text class="cap" x="${cx}" y="${Y(1) - 13}">${ph - pn} ${sm ? 'hit 100%' : 'hit 100% and moved over'}</text>`; if (W > 760) h += `<text class="cap" x="${XC}" y="${Y(4) - 13}">Pre-approval in</text>`;
      h = hex(cx, y0, sm ? 34 : 42, N, 'Clients', av ? 'from your link' : sel === null ? (sm ? 'everyone' : own ? `${N - own} from agents, ${own} from ${first(A[ME].n)}` : 'from everyone’s links') : 'from ' + first(A[sel].n), 'null', { big: 1 }) + h;
      el.innerHTML = `<svg viewBox="0 0 ${W} ${h1}" role="group" aria-label="Where clients are">${GR}${w}${l}${h}</svg>`;
    }
    const needs = c => c.p.map(i => K[i].toLowerCase()).join(', ');
    function next(c) { const n = next0(c); return board.role !== 'doug' ? n : c.s >= 0 && c.s < 3 ? n + `<button class="mk" data-ok="${c.id}">Pre-approved ✓</button>` : c.s === 3 ? n + `<button class="un" data-nok="${c.id}">Undo</button>` : n; }
    const daisyBit = c => { if (c.s < 0 || c.s > 1 && !c.d) return ''; const w = agentView() ? 'you' : first(A[c.a].n), d = c.d, t = d ? (d.status === 'queued' ? 'Daisy will call ' + w : d.status === 'dialing' ? 'Daisy is calling ' + w + ' now' : d.status === 'done' ? `Daisy called ${w} ${sod(ms(d.at)) === sod(now) ? clk(d.at) : fd(d.at, { month: 'short', day: 'numeric' })}` : `Daisy called ${w}: ${DS[d.status] || d.status}`) : '';
      return (t && c.s < 3 ? `<span class="dz">${esc(t)}</span>` : '') + (!agentView() && c.s < 2 && d?.status !== 'dialing' ? `<button class="un" data-dc="${c.id}">${d && d.status !== 'queued' ? 'Call again' : 'Call ' + esc(w) + ' now'}</button>` : '') + (board.role === 'doug' && d && d.status !== 'queued' && c.s < 4 ? `<button class="un" data-tx="${c.id}">Read call</button>` : ''); };
    function next0(c) {
      const s = c.s, av = agentView(), late = s === 3 && !(c.own && c.r === null) && now - c.last > 2 * D, mk = MARK[s];
      if (s < 0) return needs(c) ? 'Working on ' + needs(c) : 'Getting ready';
      if (c.own && s === 3 && !av) return !T.some(a => a.active) && c.r === null ? '<span class="late">Add an agent</span>' : `<select class="pk${c.r === null ? '' : ' set'}" data-pk="${c.id}" aria-label="Pick an agent for ${esc(c.n)}"><option value="">${c.r === null ? 'Assigning…' : 'With ' + esc(first(A[c.r].n))}</option>${T.filter(a => a.active && a.i !== c.r).map(a => `<option value="${a.id}">${esc(a.n)}</option>`).join('')}</select>${c.r === null ? '' : step1(c, mk)}`;
      return (late ? `<span class="late">${av ? 'Call them today' : 'Nudge ' + esc(first(A[c.r ?? c.a].n))}</span>` : mk ? '' : `<span>${NEXT[s]}</span>`) + daisyBit(c) + (mk ? step1(c, mk) : '') + (s > 3 ? `<button class="un" data-undo="${c.id}">Undo</button>` : '');
    }
    const step1 = (c, mk) => `<button class="mk" data-mark="${c.id}" data-step="${mk[0]}">${mk[1]} ✓</button>`;
    function list() {
      let x = inR(B).slice().reverse(); $('tabs').innerHTML = [['All', null], ['PrepHub', 'P'], ['Loan officer', 'L'], ['Realtor', 'R'], ...S.map((s, i) => [s, i])].map(([s, i]) => `<button data-s="${i}" aria-pressed="${step === i}">${s} ${x.filter(c => inS(c, i)).length}</button>`).join('');
      x = x.filter(c => inS(c, step)); $('listN').textContent = (agentView() ? 'Your clients' : sel === null ? 'All agents' : A[sel].n) + ' · ' + RANGES[range][0];
      const av = agentView(), nx = c => `<td><div class="nx">${next(c)}</div></td>`; $('rows').innerHTML = x.slice(0, show).map(c => `<tr class="${c === fresh ? 'new' : ''}"><td>${esc(c.n)}</td>${av || wasSm ? nx(c) : ''}<td>${digits(c.ph).length === 10 ? `<a href="tel:+1${digits(c.ph)}">${esc(tel(c.ph))}</a>` : 'No phone'}</td>${av ? '' : `<td>${esc(short(A[c.a].n))}</td>`}<td>${full(c.t0)}</td><td><div class="st">${S.map((_, i) => `<i class="${i < c.s ? 'd' : i === c.s ? 'h' : ''}"></i>`).join('')}<span>${c.s < 0 ? 'PrepHub' : c.s === 3 && c.own && c.r === null ? 'Pre-approved' : S[c.s]}</span></div></td><td>${full(c.last)}</td><td>${Math.max(1, Math.ceil((now - c.t0) / D))}</td>${av || wasSm ? '' : nx(c)}</tr>`).join('') || `<tr><td colspan="8" class="none">${C.length ? 'Nobody here in this time.' : 'No clients yet. They show here the moment someone uses a link.'}</td></tr>`; $('more').hidden = x.length <= show;
    }
    function top() {
      const x = inR(B), span = B.at(-1)[1] - B[0][0], cut = range ? Infinity : now - sod(now), p0 = B[0][0] - span, pr = C.filter(c => c.t0 >= p0 && c.t0 < Math.min(B[0][0], p0 + cut) && (sel === null || c.a === sel)).length;
      $('total').textContent = x.length; $('totalL').textContent = (x.length === 1 ? 'client' : 'clients') + ' sent in' + (sel === null ? '' : ' by ' + A[sel].n); $('prev').textContent = range === 7 ? 'Last 12 months' : range ? `${pr} the ${RANGES[range][0].replace('Yesterday', 'day').replace('1 ', '')} before` : `${pr} by this time yesterday`; $('clock').textContent = fd(now, { weekday: 'long', month: 'long', day: 'numeric' }) + ' · ' + clk(now);
      if (!agentView()) { $('mineN').innerHTML = nums(inR(B, ME)); $('see').textContent = sel === ME ? 'Show everyone' : 'See my clients'; $('see').setAttribute('aria-pressed', sel === ME); }
    }
    function feed() {
      const ev = C.flatMap(c => [[c.t0, c, c.own || agentView() ? 'Sent in through ' + (agentView() ? 'your' : first(A[c.a].n) + '’s') + ' link' : 'Sent in by ' + A[c.a].n], ...c.q.map((t, s) => t && !(s === 0 && !c.was) ? [t, c, s === 0 ? 'Hit 100%, now DPA ready' : S[s]] : null).filter(Boolean)]).sort((a, b) => b[0] - a[0]).slice(0, 5);
      $('feed').innerHTML = ev.map(([t, c, w], i) => `<li class="${i === 0 && c === fresh ? 'new' : ''}"><time>${sod(t) === sod(now) ? clk(t) : fd(t, { month: 'short', day: 'numeric' })}</time><b>${esc(c.n)}</b><span>${esc(w)}</span></li>`).join('') || '<li><span>Waiting for the first client. It shows here within seconds.</span></li>';
    }
    function brief() {
      const av = agentView(), who = av ? board.agents[0].slot - 1 : bf; if (!av && sel !== null) bf = sel; if (!av && A[bf].empty) bf = T.find(a => !a.empty)?.i ?? ME;
      const i = av ? who : bf, f = first(A[i].n), q = inR(B, av ? null : i).filter(c => c.s < 0).reverse(), k = K.map((t, j) => [t, q.filter(c => c.p.includes(j)).length]), ex = q[0] ? first(q[0].n) : 'Maya', wy = q[0] ? needs(q[0]).replace(/, ([^,]*)$/, ' and $1') || 'the plan' : 'credit';
      $('bfT').innerHTML = A.filter(a => !a.empty).map(a => `<button data-bf="${a.i}" aria-pressed="${i === a.i}">${esc(a.n)} ${inR(B, a.i).filter(c => c.s < 0).length}</button>`).join('');
      $('bfS').textContent = (av ? 'You have ' : f + ' has ') + (q.length ? `${q.length} in PrepHub` + (k.some(a => a[1]) ? ': ' + k.filter(a => a[1]).map(a => a[1] + ' ' + a[0].toLowerCase()).join(', ') : '') : 'nobody in PrepHub right now');
      $('bfC').hidden = !q.length; $('bfH').textContent = av ? 'What you get' : `What ${f} gets`;
      $('bfR').innerHTML = q.map(c => `<tr><td>${esc(c.n)}</td><td><span class="why">${c.p.map(j => `<b>${K[j]}</b>`).join('') || '<b>Getting ready</b>'}</span></td><td>${full(c.t0)}</td><td>${Math.max(1, Math.ceil((now - c.t0) / D))}</td><td class="${c.told ? 'told' : ''}">${c.told ? '✓ ' + clk(c.told) : now - c.t0 > 6e5 ? 'Not sent' : 'Sending'}</td></tr>`).join('') || '<tr><td colspan="5" class="none">Nobody in this time.</td></tr>';
      $('bfM').innerHTML = [['Lands in PrepHub', `Hi ${f}, ${ex} came in through your link and is in PrepHub working on ${wy}. We’re on it. You’ll hear from us when ${ex} is ready.`], ['Comes in ready, or hits 100%', `Hi ${f}, your client ${ex} moved to DPA ready. We’re connecting them with a DPA Help Center loan officer so we can work toward a full pre-approval.`], ['Same moment: Daisy calls', `“Good news. Your client ${ex} just moved to DPA ready. We’re connecting them with a DPA Help Center loan officer, so we can work toward a full pre-approval. Any questions for me?”`], ['Pre-approved', i === ME && !av ? `Hi ${f}, ${ex} is pre-approved and assigned to one of your agents, who will schedule showings. You can change it in RealtorLeve.` : `Hi ${f}, ${ex} is pre-approved. You can schedule showings now.`]].map(m => `<li><b>${m[0]}</b><span>${esc(m[1])}</span></li>`).join('');
    }
    function draw() { if (!drawn) frame(); B = buckets(); top(); chart(); wires(); if (form === null) kids(); road(); brief(); list(); feed(); }
    const say = (t, bad) => { const e = $('say'); if (!e) return; e.textContent = t; e.className = 'on' + (bad ? ' bad' : ''); clearTimeout(say.t); say.t = setTimeout(() => e.className = '', 3200); };
    const pick = q => { step = q === 'null' ? null : isNaN(q) ? q : +q; show = 8; wires(); road(); list(); };
    async function act(action, body, done) {
      if (board.sample) { say('This is the sample. It works the same on your real clients.'); return; } if (busy) return; busy = true;
      try { const r = await call(action, { team: board.team.id, ...body }); real = r.board || r; take(real); sig = JSON.stringify(real.clients) + JSON.stringify(real.agents); draw(); if (done) say(typeof done === 'function' ? done(r) : done); return true; } catch (e) { say(e.message, true); draw(); return e.message; } finally { busy = false; }
    }
    async function refresh(team) {
      if (dead || busy || tourAt >= 0 || (document.hidden && !team)) return;
      try { const r = await call('board', { team: team || board?.team?.id }); if (dead || busy || tourAt >= 0) return; real = r;
        if (!r.team) { $('page').innerHTML = '<p class="load">No BDM teams yet.</p>'; return; }
        const now1 = JSON.stringify(r.clients) + JSON.stringify(r.agents), typing = root.activeElement?.matches?.('input,select');
        if (drawn && !team && (typing || (now1 === sig && Date.now() - now < 6e4))) return; const start = !drawn; take(r, drawn && !team); if (team) { drawn = false; sel = step = null; } sig = now1; draw(); fresh = null; if (start) { if (r.me?.ask) askConsent(); else firstTour(); }
      } catch (e) { if (!drawn) $('page').innerHTML = `<p class="load">${esc(e.message)}</p>`; if (e.status === 401 && signOut) signOut(true); }
    }
    /* ---------- permission to call and text ---------- */
    function askConsent() {
      root.querySelector('.cs')?.remove(); const m = board.me, c = board.consent, b = document.createElement('div'); b.className = 'cs'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.setAttribute('aria-label', 'Calls and texts');
      b.innerHTML = `<form><h3>Hi ${esc(first(m.name))}, stay in the loop.</h3><p>We let you know the moment a client moves.</p><label class="ph">Your cell<input name="phone" type="tel" autocomplete="tel" required value="${esc(m.phone ? tel(m.phone) : '')}"></label><label class="ck"><input name="agree" type="checkbox"><span><b>${esc(c.wording)}</b><small>${esc(c.details)}</small></span></label><p class="err" role="alert"></p><button class="go" type="submit">Continue</button></form>`;
      root.append(b); b.querySelector('[name=agree]').focus({ preventScroll: true });
      b.querySelector('form').onsubmit = async e => { e.preventDefault(); e.stopPropagation(); const f = e.target, g = f.querySelector('.go'); g.disabled = true; const first1 = m.ask, yes = f.agree.checked, x = await act('consent', { phone: f.phone.value, agree: yes });
        if (x !== true) { g.disabled = false; f.querySelector('.err').textContent = x || 'Please try again.'; return; } b.remove(); say(yes ? 'Calls and texts are on.' : 'Calls and texts are off. You still get emails.'); if (first1) firstTour(); };
    }
    async function readCalls(id) {
      let r; try { r = await call('transcript', { team: board.team.id, lead: id }); } catch (e) { return say(e.message, true); }
      const b = document.createElement('div'); b.className = 'cs'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Daisy’s calls');
      b.innerHTML = `<div class="box"><h3>Daisy’s calls</h3>${r.calls.map(c => `<h4>${esc(c.name)} · ${c.started_at ? full(c.started_at) : 'waiting'} · ${esc(DS[c.status] || c.status)}</h4>${(c.result?.notes || []).map(n => `<p class="nt">Note: ${esc(n)}</p>`).join('')}${(c.transcript || []).filter(t => t.role !== 'system').map(t => `<p><b>${t.role === 'daisy' ? 'Daisy' : esc(first(c.name))}</b> ${esc(t.text)}</p>`).join('') || '<p>No conversation.</p>'}`).join('') || '<p>No calls yet.</p>'}<button class="go" data-x>Close</button></div>`; root.append(b); b.querySelector('[data-x]').focus();
      b.onclick = e => { if (e.target === b || e.target.closest('[data-x]')) b.remove(); };
    }
    /* ---------- tour ---------- */
    const STEPS = () => { const av = agentView(), f = first(av ? board.agents[0].name : board.team.name); return av ? [
      ['boss', `Welcome, ${f}`, 'This is your page. The big number is how many clients you sent in, and the chart shows when. It updates by itself.'],
      ['lk', 'Your link', 'Send this to your buyers and put it in your bio. Everyone who uses it is counted as yours and always comes back to you.'],
      ['road', 'Where your clients are', 'Each client drops down this picture. Left is DPA ready and the loan officer. Right is PrepHub: credit, taxes or income. The number is how many got that far.'],
      ['road', 'Your turn starts at pre-approval', 'When a client is pre-approved, you’re notified. Then you schedule showings, put them under contract and close.'],
      ['brief', 'Who’s in PrepHub and why', 'See what each client is working on. You get a text and an email when they land here, when they’re DPA ready and when they’re pre-approved. Daisy also calls you when one goes DPA ready.'],
      ['clients', 'Mark your steps', 'In “Next,” tap the button when showings are scheduled, when they’re under contract and when they close. That’s all you have to do.']]
      : [['boss', `Welcome, ${f}`, 'This is your team’s page. The big number is every client sent in, and the chart shows when. It updates by itself as clients come in.'],
      ['mine', 'Your own clients and your link', 'Put your link in your Instagram bio. Everyone who uses it is counted as yours. When one is pre-approved, the system gives it to one of your agents: same city first, then whoever has the fewest. You can change it by hand.'],
      ['kids', 'Your 5 agents', 'Tap an open spot and add a name, cell and email. Tap Activate and they get a login and their own link by email. Review shows only their clients. Contact shows their number.'],
      ['leads', 'Leads come in by link', 'A lead lands on the card of whoever’s link they used. That agent keeps the client all the way to closing.'],
      ['road', 'Left or right', 'DPA ready goes left: loan officer call, application, pre-approved. Not ready yet goes right to PrepHub for credit, taxes or income. At 100% they cross over.'],
      ['road', 'Back to the realtor', 'Once they’re pre-approved, the realtor is notified, schedules showings, puts them under contract and closes. The red outline shows where most people are waiting.'],
      ['brief', 'Brief your realtors', 'Pick a realtor to see who they have in PrepHub and why. Copy it before you call them. They also get these updates by text and email on their own, and Daisy calls them when a client goes DPA ready.'],
      ['clients', 'Every client, one list', 'Name, phone, step, days and what’s next. “Nudge” means a pre-approved client has waited more than 2 days for showings, so call that agent.']]; };
    const seen = () => { try { return localStorage.getItem(key + board.role); } catch { return '1'; } };
    function firstTour() { if (board.role !== 'doug' && !seen()) startTour(); }
    function startTour() { real = real || board; tourAt = 0; sel = step = form = ct = null; show = 8; range = 4; take(sample(real)); drawn = false; draw(); paintTour(); }
    function endTour() { try { localStorage.setItem(key + board.role, '1'); } catch { /* it just shows again next time */ } tourAt = -1; root.querySelector('.tr')?.remove(); take(real); sel = step = null; drawn = false; draw(); host.scrollIntoView({ block: 'start' }); $('tour').focus({ preventScroll: true }); }
    function paintTour() {
      const all = STEPS(), [id, h, p] = all[tourAt]; root.querySelectorAll('.lit').forEach(e => e.classList.remove('lit')); const el = id === 'lk' ? root.querySelector('.mine') : $(id); el.classList.add('lit');
      let b = root.querySelector('.tr'); if (!b) { b = document.createElement('div'); b.className = 'tr'; b.setAttribute('role', 'dialog'); b.setAttribute('aria-label', 'Tour'); root.append(b); }
      b.innerHTML = `<small>${tourAt + 1} of ${all.length}</small><h3>${esc(h)}</h3><p>${esc(p)}</p><div><button data-tr="end">Skip</button>${tourAt ? '<button data-tr="-1">Back</button>' : ''}<button class="go" data-tr="1">${tourAt === all.length - 1 ? 'Done' : 'Next'}</button></div>`;
      const r = el.getBoundingClientRect(), lower = h === 'Back to the realtor' || h.startsWith('Your turn'); window.scrollBy({ top: lower ? r.top + r.height * .45 - 80 : r.top - 90, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' }); b.querySelector('.go').focus({ preventScroll: true });
    }
    /* ---------- taps ---------- */
    root.addEventListener('click', async e => {
      const g = q => e.target.closest(q), d = q => g(`[data-${q}]`)?.dataset[q]; let v;
      if ((v = d('tr'))) { if (v === 'end' || (v === '1' && tourAt === STEPS().length - 1)) endTour(); else { tourAt += +v; paintTour(); } return; }
      if ((v = d('copy'))) { const b = g('[data-copy]'), o = b.textContent; navigator.clipboard?.writeText(v).catch(() => {}); b.textContent = 'Copied'; setTimeout(() => b.textContent = o, 1500); return; }
      if (g('#tour')) return startTour(); if (g('#out')) return signOut();
      if (g('#see')) { sel = sel === ME ? null : ME; show = 8; return draw(); } if (g('#more')) { show += 12; return list(); }
      if (g('#bfC')) { const t = $('bfS').textContent + '.\n' + [...$('bfR').rows].filter(w => w.cells.length > 2).map(w => w.cells[0].textContent + ': ' + [...w.querySelectorAll('.why b')].map(b => b.textContent.toLowerCase()).join(', ') + ', ' + w.cells[3].textContent + (w.cells[3].textContent === '1' ? ' day' : ' days')).join('\n'); navigator.clipboard?.writeText(t).catch(() => {}); $('bfC').textContent = 'Copied'; setTimeout(() => $('bfC').textContent = 'Copy brief', 1500); return; }
      if ((v = d('bf'))) { bf = +v; if (sel !== null) { sel = null; draw(); } else brief(); return; }
      if ((v = d('add') ?? d('edit')) !== undefined) { if (board.sample) return say('Add your agents once the tour ends.'); form = +v; kids(); root.querySelector('.af input')?.focus(); return; }
      if (g('[data-close]')) { form = null; return kids(); }
      if ((v = d('ct')) !== undefined) { ct = ct === +v ? null : +v; return kids(); }
      if ((v = d('on')) !== undefined || (v = d('off')) !== undefined) { const a = T[+v], on = !!g('[data-on]'); if (on === !!a.active) return; if (!on && !board.sample && !confirm(`Deactivate ${a.n}? Their login turns off right away. Their clients and link stay on this team, and their updates come to you.`)) return; return act('agent_save', { slot: a.slot, name: a.n, email: a.email, phone: a.phone, city: a.city, active: on }, on ? `${first(a.n)} is active. Login email sent.` : `${first(a.n)} is deactivated.`); }
      if ((v = d('mark'))) return act('step', { lead: v, step: g('[data-mark]').dataset.step }, 'Marked. The page is updated.');
      if ((v = d('dc'))) return act('call', { lead: v }, 'Daisy is calling now.'); if ((v = d('tx'))) return readCalls(v); if (g('#csOn')) return askConsent();
      if ((v = d('ok'))) return act('approve', { lead: v }, 'Pre-approved. The realtor is being notified.'); if ((v = d('nok'))) return act('approve', { lead: v, undo: true }, 'Undone.');
      if ((v = d('undo'))) return act('step', { lead: v, undo: true }, 'Undone.');
      if (g('.af,.ct,a,select')) return;
      const kid = g('[data-a]'); if (kid) { const a = +kid.dataset.a; sel = sel === a ? null : a; show = 8; draw(); root.querySelector(`[data-rev="${a}"]`)?.focus({ preventScroll: true }); return; }
      if ((v = d('s')) !== undefined) pick(v);
    });
    root.addEventListener('keydown', e => { if (e.key === 'Escape' && tourAt >= 0) return endTour(); const g = e.target.closest?.('.nd'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(g.dataset.s); } });
    root.addEventListener('change', e => { if (e.target.id === 'range') { range = +e.target.value; show = 8; draw(); } if (e.target.id === 'team') refresh(e.target.value); const q = e.target.closest('[data-pk]'); if (q?.value) { const n = q.options[q.selectedIndex].text; q.blur(); act('pick', { lead: q.dataset.pk, agent: q.value }, `${n} has this client now. ${first(n)} gets a text and email.`); } });
    root.addEventListener('submit', async e => { e.preventDefault(); const f = e.target, i = +f.dataset.form, a = T[i], b = f.querySelector('.go'); b.disabled = true; const w = form; form = null;
      const r = await act('agent_save', { slot: i + 1, name: f.name.value, phone: f.phone.value, email: f.email.value, city: f.city.value, active: a.empty ? true : !!a.active || b.textContent === 'Activate' }, x => x.invited ? `${first(f.name.value)} is active. Login and link emailed.` : 'Saved.');
      if (r !== true) { form = w; kids(); const q = root.querySelector('.af'); if (q) { ['name', 'phone', 'email', 'city'].forEach(k => q[k].value = f[k].value); q.querySelector('.err').textContent = r || ''; } } });
    const ro = new ResizeObserver(() => { if (drawn && B && isSm() !== wasSm && form === null) { drawn = false; draw(); return; } if (drawn && B) { chart(); wires(); road(); } });
    refresh(); timer = setInterval(refresh, 10000);
    return { stop() { dead = true; clearInterval(timer); ro.disconnect(); }, refresh };
  }
  return { mount };
})();
