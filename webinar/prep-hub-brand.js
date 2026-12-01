(() => {
  const webinarId = "7cc7ff7d-cba0-4192-88cb-ce6870ad9152";

  function wordmark() {
    const mark = document.createElement("span");
    mark.className = "prep-hub-wordmark";
    const hub = document.createElement("span");
    hub.textContent = "HUB";
    mark.append("PREP", hub);
    return mark;
  }

  window.PrepHubWebinarBrand = {
    applyWatchLink(id, link) {
      if (id !== webinarId) return false;
      link.replaceChildren("Watch the ", wordmark(), " webinar");
      link.classList.add("prep-hub-watch-link");
      return true;
    },
    apply(id, title, ...headings) {
      if (id !== webinarId) return;
      document.getElementById("webinar-brand")?.replaceChildren(wordmark());
      const prefix = /^prep\s*hub\b/i.exec(title)?.[0];
      if (!prefix) return;
      for (const heading of headings) heading.replaceChildren(wordmark(), title.slice(prefix.length));
    },
  };
})();
