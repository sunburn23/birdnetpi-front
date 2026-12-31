"use strict";

// Every species expected here and the weeks each is around: a fixed file, made
// once with BirdNET's location model for Carros (threshold 0.03, its default).
const SPECIES_LIST = "species.json";

let dex = []; // The species list
let data = null; // The latest detections
let dexFilter = "all";

// BirdNET's week of the year, 1 to 48: four per month, the 4th one taking
// the days from the 22nd. species.json lists the weeks each bird is around.
function birdnetWeek(day) {
  const [, month, date] = day.split("-").map(Number);
  return (month - 1) * 4 + Math.min(4, Math.ceil(date / 7));
}

// Each species of the list is caught once it has been detected. Species
// detected but not on the list are added at the end, as rare ones.
function showDex() {
  const caught = new Map(data.species.map((s) => [s.sci, s]));
  const onList = new Set(dex.map((s) => s.sci));
  const week = birdnetWeek(today());
  const entries = [
    ...dex.map((s) => ({ sci: s.sci, name: s[LANG] ?? s.fr, bird: caught.get(s.sci), now: s.weeks.includes(week) })),
    ...data.species.filter((s) => !onList.has(s.sci)).map((s) => ({ sci: s.sci, name: s.com, bird: s, rare: true })),
  ].map((entry, i) => ({ ...entry, number: i + 1 }));

  const filters = {
    all: () => true,
    caught: (e) => e.bird,
    missing: (e) => !e.bird,
    now: (e) => !e.bird && e.now,
  };
  for (const button of document.querySelectorAll("[data-filter]")) {
    const name = button.dataset.filter;
    button.textContent = `${TEXT.filters[name]} (${entries.filter(filters[name]).length})`;
    button.setAttribute("aria-pressed", name === dexFilter);
  }

  const score = entries.filter(filters.caught).length;
  $("dex-score").textContent = TEXT.dexScore(score, entries.length);
  $("dex-bar").style.width = `${(score / entries.length) * 100}%`;

  const shownEntries = entries.filter(filters[dexFilter]);
  $("dex-grid").replaceChildren(...shownEntries.length ? shownEntries.map(dexCard) : [el("li", { class: "empty" }, TEXT.nothing)]);
}

function dexCard({ sci, name, bird, now, rare, number }) {
  const tags = [];
  if (rare) tags.push(el("span", { class: "tag rare", title: TEXT.rareAbout }, TEXT.rare));
  if (bird && bird.first >= daysAgo(6)) tags.push(el("span", { class: "tag new" }, TEXT.new));
  if (!bird && now) tags.push(el("span", { class: "tag now" }, TEXT.now));
  const info = bird ? `${TEXT.detections(bird.count)} · ${dayName(bird.first)}` : now ? TEXT.notYet : TEXT.offSeason;
  return el("li", { class: `card ${bird ? "caught" : "missing"}` },
    el("div", { class: "top" }, el("span", { class: "number" }, `#${String(number).padStart(3, "0")}`), ...tags),
    birdLink(sci, name),
    el("i", { lang: "la" }, sci),
    el("small", {}, info));
}

for (const button of document.querySelectorAll("[data-filter]")) {
  button.addEventListener("click", () => {
    dexFilter = button.dataset.filter;
    if (data) showDex();
  });
}

(async () => {
  try {
    const response = await fetch(SPECIES_LIST);
    if (!response.ok) throw new Error(`${response.status} from ${SPECIES_LIST}`);
    dex = (await response.json()).species;
  } catch (error) {
    console.error(error);
    $("status").textContent = TEXT.failed;
    return;
  }
  startPage(`${TEXT.dex} · ${TEXT.title}`, (latest) => {
    data = latest;
    showDex();
  });
})();
