"use strict";

const API = "https://birdnetpi.reviron-arthur.workers.dev/api/birds";
const TIME_ZONE = "Europe/Paris"; // Where the microphone is.
const REFRESH_MINUTES = 5;
// Every species expected here and the weeks each is around: a fixed file, made
// once with BirdNET's location model for Carros (threshold 0.03, its default).
const SPECIES_LIST = "species.json";

const $ = (id) => document.getElementById(id);
let data = null;
let dex = null; // The species list, once loaded
let dexFilter = "all";
let shown = ""; // What is on screen, to skip redrawing when nothing changed
const sorting = {}; // Table id -> { column, direction }, kept when data refreshes

// Builds an element. Text is always added as text, never as HTML.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) node.setAttribute(name, value);
  node.append(...children);
  return node;
}

// ---------------------------------------------------------------- Dates

// Dates stay "YYYY-MM-DD" strings in the microphone's own time zone. Noon UTC
// is only used to do calendar maths and to format them.
const asDate = (day) => new Date(`${day}T12:00:00Z`);
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: TIME_ZONE }).format(new Date());

function daysAgo(n) {
  const date = asDate(today());
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
}

// BirdNET's week of the year, 1 to 48: four per month, the 4th one taking
// the days from the 22nd. species.json lists the weeks each bird is around.
function birdnetWeek(day) {
  const [, month, date] = day.split("-").map(Number);
  return (month - 1) * 4 + Math.min(4, Math.ceil(date / 7));
}

function dayName(day, month = "short") {
  if (day === today()) return TEXT.today;
  if (day === daysAgo(1)) return TEXT.yesterday;
  return asDate(day).toLocaleDateString(LANG, {
    timeZone: "UTC", day: "numeric", month, ...(month === "long" && { weekday: "long" }),
  });
}

// ---------------------------------------------------------------- Tables

// Fills a table that sorts when a heading is clicked. Each cell is
// [what to show, value to sort by]. Columns with highestFirst start that way.
function showTable(id, columns, rows) {
  const body = el("tbody");
  const headings = columns.map(({ label, style = "", highestFirst }, column) => {
    const button = el("button", { type: "button" }, label);
    button.addEventListener("click", () => {
      const { column: current, direction } = sorting[id] ?? {};
      sorting[id] = { column, direction: current === column ? -direction : highestFirst ? -1 : 1 };
      sort();
    });
    return el("th", { scope: "col", class: style }, button);
  });
  const lines = rows.map((cells) => ({
    cells,
    row: el("tr", {}, ...cells.map(([content], i) => el("td", { class: columns[i].style ?? "" }, content))),
  }));

  function sort() {
    const { column, direction } = sorting[id] ?? {};
    headings.forEach((th, i) => {
      if (i === column) th.setAttribute("aria-sort", direction === 1 ? "ascending" : "descending");
      else th.removeAttribute("aria-sort");
    });
    if (column !== undefined) {
      lines.sort((a, b) => {
        const [x, y] = [a.cells[column][1], b.cells[column][1]];
        return direction * (typeof x === "string" ? x.localeCompare(y, LANG) : x - y);
      });
    }
    body.replaceChildren(...lines.map((line) => line.row));
  }

  sort();
  $(id).replaceChildren(el("table", {}, el("thead", {}, el("tr", {}, ...headings)), body));
}

function bar(count, highest) {
  const fill = el("i");
  fill.style.width = `${(count / highest) * 100}%`;
  return el("div", { class: "bar" }, fill, count.toLocaleString(LANG));
}

function sureness(confidence) {
  // BirdNET-Pi sets confidence to 0 when someone corrects the bird by hand.
  if (!confidence) return "";
  const percent = Math.round(confidence * 100);
  return el("span", { class: `sure ${percent >= 90 ? "top" : percent >= 80 ? "high" : ""}` }, TEXT.percent(percent));
}

// The scientific name leads to the right article in any language.
function birdLink(sci, com) {
  const url = `https://${LANG}.wikipedia.org/w/index.php?${new URLSearchParams({ search: sci })}`;
  return el("a", { href: url, lang: "fr" }, com);
}

function showDay() {
  const names = new Map(data.species.map((s) => [s.sci, s.com]));
  const birds = new Map();
  for (const [date, hour, sci, count] of data.hours) {
    if (date !== $("day").value) continue;
    const bird = birds.get(sci) ?? { sci, com: names.get(sci) ?? sci, count: 0, first: hour, last: hour };
    bird.count += count;
    bird.first = Math.min(bird.first, hour);
    bird.last = Math.max(bird.last, hour);
    birds.set(sci, bird);
  }
  if (!birds.size) {
    $("day-table").replaceChildren(el("p", {}, TEXT.noBirds));
    return;
  }
  const list = [...birds.values()].sort((a, b) => b.count - a.count || a.com.localeCompare(b.com, LANG));
  showTable("day-table",
    [{ label: TEXT.bird }, { label: TEXT.count, style: "count", highestFirst: true }, { label: TEXT.hours, style: "right" }],
    list.map((b) => [
      [birdLink(b.sci, b.com), b.com],
      [bar(b.count, list[0].count), b.count],
      // "7:00 – 9:00" covers a bird last heard at 8:something.
      [TEXT.between(b.first, b.last + 1), b.first],
    ]));
}

function showDayChoices() {
  const chosen = $("day").value;
  const days = [...Array(7).keys()].map(daysAgo);
  $("day").replaceChildren(...days.map((day) => {
    const count = data.hours.reduce((sum, [date, , , n]) => (date === day ? sum + n : sum), 0);
    return el("option", { value: day }, `${dayName(day, "long")} (${count})`);
  }));
  // Keep the visitor's choice, else start on the latest day with birds.
  const newest = data.latest[0].date;
  $("day").value = days.includes(chosen) ? chosen : days.includes(newest) ? newest : days[0];
}

function showLatest() {
  showTable("latest-table",
    [{ label: TEXT.date, highestFirst: true }, { label: TEXT.bird }, { label: TEXT.confidence, style: "right", highestFirst: true }],
    data.latest.map((d) => [
      [el("span", {}, d.time.slice(0, 5), el("small", {}, dayName(d.date))), `${d.date} ${d.time}`],
      [birdLink(d.sci, d.com), d.com],
      [sureness(d.confidence), d.confidence],
    ]));
}

function showSpecies() {
  $("species-title").textContent = TEXT.species(data.species.length);
  showTable("species-table",
    [{ label: TEXT.bird }, { label: TEXT.count, style: "count", highestFirst: true },
      { label: TEXT.firstTime, style: "nowrap extra" }, { label: TEXT.lastTime, style: "nowrap", highestFirst: true }],
    data.species.map((s) => [
      [el("span", {}, birdLink(s.sci, s.com), el("small", {}, el("i", { lang: "la" }, s.sci))), s.com],
      [bar(s.count, data.species[0].count), s.count],
      [dayName(s.first), s.first],
      [dayName(s.last.slice(0, 10)), s.last],
    ]));
}

// ---------------------------------------------------------------- Birdex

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
  $("dex").hidden = false;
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

async function loadDex() {
  try {
    const response = await fetch(SPECIES_LIST);
    if (!response.ok) throw new Error(`${response.status} from ${SPECIES_LIST}`);
    dex = (await response.json()).species;
  } catch (error) {
    console.error(error); // The rest of the page works without it.
    return;
  }
  if (data?.latest.length) showDex();
}

// ---------------------------------------------------------------- Page

async function refresh() {
  try {
    const response = await fetch(API);
    if (!response.ok) throw new Error(`${response.status} from ${API}`);
    data = await response.json();
  } catch (error) {
    console.error(error);
    if (!data) $("status").textContent = TEXT.failed;
    return;
  }
  const state = today() + JSON.stringify(data);
  if (state === shown) return;
  shown = state;
  $("status").textContent = data.latest.length ? "" : TEXT.empty;
  $("content").hidden = !data.latest.length;
  if (!data.latest.length) return;
  showDayChoices();
  showDay();
  showLatest();
  showSpecies();
  if (dex) showDex();
}

document.documentElement.lang = LANG;
document.title = TEXT.title;
for (const node of document.querySelectorAll("[data-text]")) node.textContent = TEXT[node.dataset.text];
for (const node of document.querySelectorAll("[data-text-label]")) node.setAttribute("aria-label", TEXT[node.dataset.textLabel]);
$("status").textContent = TEXT.loading;
$("day").addEventListener("change", showDay);
for (const button of document.querySelectorAll("[data-filter]")) {
  button.addEventListener("click", () => {
    dexFilter = button.dataset.filter;
    showDex();
  });
}
refresh();
loadDex();
setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MINUTES * 60_000);
