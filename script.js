"use strict";

// The home page: birds by day, latest detections, all species.

const sorting = {}; // Table id -> { column, direction }, kept when data refreshes
let data = null;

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

// ---------------------------------------------------------------- Page

$("day").addEventListener("change", showDay);
startPage(TEXT.title, (latest) => {
  data = latest;
  showDayChoices();
  showDay();
  showLatest();
  showSpecies();
});
