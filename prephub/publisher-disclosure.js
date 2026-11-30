(() => {
  const disclosure = document.getElementById("publisherDisclosure");
  if (!disclosure) return;
  fetch("https://fklchtsxahepzfzgcqdp.supabase.co/functions/v1/webinar-public?action=settings")
    .then(response => response.ok ? response.json() : null)
    .then(result => {
      if (result?.settings?.nmls) disclosure.textContent = "NMLS #" + result.settings.nmls + " · Equal Housing Opportunity";
    })
    .catch(() => undefined);
})();
