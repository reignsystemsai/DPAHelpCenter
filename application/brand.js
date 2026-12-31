// People who came from fthomebuyers.com keep that name on their application. DPA Help Center still receives it.
(() => {
  const root = document.documentElement, KEY = 'dpa-application-brand';
  const keep = (v) => { try { v ? sessionStorage.setItem(KEY, v) : sessionStorage.removeItem(KEY); } catch { /* the page still works */ } };
  let brand = new URLSearchParams(location.search).get('from') || '';
  try { brand ||= sessionStorage.getItem(KEY) || ''; } catch { /* the address decides */ }
  function show() {
    const ft = brand === 'ft';
    root.classList.toggle('ft', ft);
    document.title = 'Application | ' + (ft ? 'FT Homebuyers' : 'DPA Help Center');
    window.DpaApplicationBrand = { ft, home: ft ? 'https://fthomebuyers.com/' : '/', set };
    if (ft) for (const a of document.querySelectorAll('main a[href="/"]')) a.href = 'https://fthomebuyers.com/#check';
  }
  // The server knows which site they came from, so its answer is the one that counts.
  function set(next) { brand = next === 'ft' ? 'ft' : ''; keep(brand); show(); }
  if (brand === 'ft') keep(brand);
  show();
  document.addEventListener('DOMContentLoaded', show);
})();
