// First screen for people who click a Google ad. Everyone else keeps the regular homepage.
// Approved by Doug Dec 31, 2026. To see it without clicking an ad: dpahelpcenter.com/?look=google
(() => {
  const query = new URLSearchParams(location.search), touch = window.DpaLeadAttribution || {};
  const clicked = (from) => ["gclid", "gbraid", "wbraid"].some((key) => from(key));
  const fromInstagram = /^(ig|instagram|facebook|fb)$/i.test(query.get("utm_source") || "") || query.has("fbclid");
  const google = query.get("look") === "google" || clicked((key) => query.get(key)) ||
    (!fromInstagram && clicked((key) => touch[key]));
  if (!google) return;
  document.documentElement.classList.add("from-google");

  // The page calls this as soon as its first screen is on the page, before it is drawn.
  window.DpaGoogleLook = {
    apply() {
      const page = document.getElementById("gaPage"), copy = page.querySelector(".ga-hero-copy");
      copy.insertAdjacentHTML("afterbegin", '<div class="gl-eye">Florida Hometown Heroes</div>');
      copy.querySelector(".ga-title").insertAdjacentHTML("afterend",
        '<div class="gl-amount">Get Up to <span>$35<i>K</i></span></div>');
      copy.querySelector(".ga-hero-line").textContent = "See if you’re eligible for help with your down payment / closing costs.";
      copy.insertAdjacentHTML("beforeend", '<ul class="gl-points"><li>Could lower the cash you need to close</li>' +
        "<li>No credit check to see your score</li><li>Takes about 2 minutes</li></ul>");
      const card = page.querySelector(".ga-glass");
      card.setAttribute("aria-label", "Are you a first-time homebuyer?");
      card.setAttribute("role", "group");
      // The offer box stays in the page, hidden, because the form script looks it up.
      card.insertAdjacentHTML("beforeend", '<div class="gl-ask">Are you a first-time homebuyer?</div>' +
        "<p>You count if you haven’t owned a home in the past 3 years.</p>" +
        '<div class="gl-answers"><button type="button" data-first-home="yes">Yes</button>' +
        '<button type="button" data-first-home="no">No</button></div>');
      card.addEventListener("click", (event) => {
        const answer = event.target.closest("[data-first-home]")?.dataset.firstHome;
        if (!answer) return;
        // Same answers as the question below: it saves the answer and opens city and ZIP code.
        if (answer === "yes") window.dpaShowLocation(); else window.dpaNoPath();
        document.getElementById("fx").scrollIntoView({behavior: "smooth", block: "start"});
      });
      page.querySelector(".ga-hero").insertAdjacentHTML("afterend",
        '<p class="gl-private">Private company, not a government agency.</p>');
      const road = document.getElementById("fxRoad");
      road.insertAdjacentHTML("beforebegin", '<strong class="gl-no-credit">No credit check</strong>');
      road.querySelectorAll("li span").forEach((label, index) => { label.textContent = "Step " + (index + 1); });
    },
  };
})();
