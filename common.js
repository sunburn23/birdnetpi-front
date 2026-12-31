"use strict";

// What both pages share. Loaded after lang.js, before the page's own script.

const API = "https://birdnetpi.reviron-arthur.workers.dev/api/birds";
const TIME_ZONE = "Europe/Paris"; // Where the microphone is.
const REFRESH_MINUTES = 5;

const $ = (id) => document.getElementById(id);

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

function dayName(day, month = "short") {
  if (day === today()) return TEXT.today;
  if (day === daysAgo(1)) return TEXT.yesterday;
  return asDate(day).toLocaleDateString(LANG, {
    timeZone: "UTC", day: "numeric", month, ...(month === "long" && { weekday: "long" }),
  });
}

// ---------------------------------------------------------------- Page

// The scientific name leads to the right article in any language.
function birdLink(sci, com) {
  const url = `https://${LANG}.wikipedia.org/w/index.php?${new URLSearchParams({ search: sci })}`;
  return el("a", { href: url, lang: "fr" }, com);
}

// Fills in the wording, then calls show(data) with the detections now and
// every few minutes, only when something changed.
function startPage(title, show) {
  document.documentElement.lang = LANG;
  document.title = title;
  for (const node of document.querySelectorAll("[data-text]")) node.textContent = TEXT[node.dataset.text];
  for (const node of document.querySelectorAll("[data-text-label]")) node.setAttribute("aria-label", TEXT[node.dataset.textLabel]);
  $("status").textContent = TEXT.loading;

  let data = null;
  let shown = ""; // What is on screen, to skip redrawing when nothing changed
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
    if (data.latest.length) show(data);
  }
  refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, REFRESH_MINUTES * 60_000);
}
