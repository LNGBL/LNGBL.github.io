/* Automatically selects the active LangBlue seasonal theme using the visitor's local calendar date. */
const SEASONS = [
  { id: "christmas", start: "2026-12-22", end: "2027-01-06", mark: "✦", title: "Season's greetings", detail: "A little warmth, curiosity and good conversation this season." },
  { id: "valentines", start: "2027-02-07", end: "2027-02-14", mark: "♡", title: "A little more kindness", detail: "Celebrate friendship, thoughtful words and meaningful connections." },
  { id: "nowruz", start: "2027-03-10", end: "2027-03-21", mark: "🌱", title: "Nowruz · نوروز", detail: "A new season for fresh ideas, learning and renewal." }
];

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function applySeasonalTheme() {
  const today = localDateKey();
  const season = SEASONS.find(item => today >= item.start && today <= item.end);
  const existing = document.getElementById("seasonalBanner");

  if (!season) {
    document.body.removeAttribute("data-season");
    existing?.remove();
    return;
  }

  document.body.dataset.season = season.id;
  const banner = existing || document.createElement("aside");
  banner.id = "seasonalBanner";
  banner.className = "seasonal-banner";
  banner.setAttribute("role", "note");
  banner.setAttribute("aria-label", season.title);
  banner.innerHTML = `<span class="seasonal-banner-mark" aria-hidden="true">${season.mark}</span><span><strong>${season.title}</strong> <span aria-hidden="true">—</span> ${season.detail}</span>`;
  const topbar = document.querySelector(".topbar");
  if (topbar && !existing) topbar.insertAdjacentElement("afterend", banner);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content",
    season.id === "christmas" ? "#102c29" : season.id === "valentines" ? "#351d31" : "#123b39");
}

applySeasonalTheme();
