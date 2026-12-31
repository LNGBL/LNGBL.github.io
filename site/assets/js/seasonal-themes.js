/* LangBlue seasonal themes — resilient local-calendar activation. */
(() => {
  "use strict";

  const SEASONS = [
    { id: "christmas", start: "2026-12-22", end: "2027-01-07", mark: "✦", title: "Season's greetings", detail: "A little warmth, curiosity and good conversation this season.", color: "#102c29" },
    { id: "valentines", start: "2027-02-07", end: "2027-02-14", mark: "♡", title: "A little more kindness", detail: "Celebrate friendship, thoughtful words and meaningful connections.", color: "#351d31" },
    { id: "nowruz", start: "2027-03-10", end: "2027-03-21", mark: "🌱", title: "Nowruz · نوروز", detail: "A new season for fresh ideas, learning and renewal.", color: "#123b39" }
  ];

  const dateKey = (date = new Date()) => [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0")
  ].join("-");

  function applySeasonalTheme() {
    if (!document.body) return;
    const today = dateKey();
    const season = SEASONS.find(item => today >= item.start && today <= item.end);
    let banner = document.getElementById("seasonalBanner");

    if (!season) {
      document.body.removeAttribute("data-season");
      banner?.remove();
      return;
    }

    document.body.dataset.season = season.id;
    if (!banner) {
      banner = document.createElement("aside");
      banner.id = "seasonalBanner";
      const topbar = document.querySelector(".topbar");
      if (topbar) topbar.insertAdjacentElement("afterend", banner);
      else document.body.insertBefore(banner, document.body.firstChild);
    }

    banner.className = "seasonal-banner";
    banner.setAttribute("role", "note");
    banner.setAttribute("aria-label", season.title);
    banner.innerHTML = `<span class="seasonal-banner-mark" aria-hidden="true">${season.mark}</span><span><strong>${season.title}</strong> <span aria-hidden="true">—</span> ${season.detail}</span>`;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", season.color);
  }

  function start() {
    applySeasonalTheme();
    // Re-check at date boundaries and after a laptop wakes from sleep.
    window.setInterval(applySeasonalTheme, 60_000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) applySeasonalTheme();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }
})();
