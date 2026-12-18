const weekForm = document.querySelector("#week-form");
const startInput = document.querySelector("#week-start");
const searchInput = document.querySelector("#search");
const dayFilter = document.querySelector("#day-filter");
const leagueFilter = document.querySelector("#league-filter");
const fixtureList = document.querySelector("#fixture-list");
const statusCard = document.querySelector("#status");
const fixtureCount = document.querySelector("#fixture-count");
const loadedDetails = new Map();
let fixtures = [];
let failures = [];
let leagues = [];
let weekStart = "";

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function localDateString(date = new Date()) {
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.valueOf() - offset).toISOString().slice(0, 10);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function showStatus(title, message, isError = false, link = false) {
  statusCard.hidden = false;
  statusCard.classList.toggle("error", isError);
  statusCard.innerHTML = `<strong>${escapeHtml(title)}</strong><p>${escapeHtml(message)}</p>${link ? '<a href="https://www.api-football.com/" target="_blank" rel="noreferrer">Get an API-Football key ↗</a>' : ""}`;
}

function hideStatus() {
  statusCard.hidden = true;
  statusCard.classList.remove("error");
}

function formatDay(dateString) {
  return new Intl.DateTimeFormat(undefined, { weekday: "long", month: "long", day: "numeric" }).format(new Date(`${dateString}T12:00:00`));
}

function formatKickoff(dateString) {
  const date = new Date(dateString);
  return Number.isNaN(date.valueOf()) ? "Kickoff time unavailable" : new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(date);
}

function getFixtureDate(fixture) {
  return fixture.fixture?.date?.slice(0, 10) || "";
}

function matchesSearch(fixture, query) {
  if (!query) return true;
  const text = [
    fixture.teams?.home?.name,
    fixture.teams?.away?.name,
    fixture.league?.name,
    fixture.league?.country,
  ].join(" ").toLowerCase();
  return text.includes(query.toLowerCase());
}

function renderFilters() {
  const days = [...new Set(fixtures.map(getFixtureDate).filter(Boolean))].sort();
  dayFilter.innerHTML = '<option value="all">All seven days</option>' + days.map((date) =>
    `<option value="${escapeHtml(date)}">${escapeHtml(formatDay(date))}</option>`).join("");
  leagueFilter.innerHTML = '<option value="all">All competitions</option>' + leagues.map((league) =>
    `<option value="${escapeHtml(league.id)}">${escapeHtml(league.country)} · ${escapeHtml(league.name)} (${league.count})</option>`).join("");
}

function renderFixtures() {
  const query = searchInput.value.trim();
  const chosenDay = dayFilter.value;
  const chosenLeague = leagueFilter.value;
  const visible = fixtures.filter((fixture) =>
    (chosenDay === "all" || getFixtureDate(fixture) === chosenDay) &&
    (chosenLeague === "all" || String(fixture.league?.id) === chosenLeague) &&
    matchesSearch(fixture, query));
  fixtureCount.textContent = `${visible.length} of ${fixtures.length} fixtures · ${leagues.length} competitions${failures.length ? " · partial data" : ""}`;

  if (!fixtures.length) {
    fixtureList.innerHTML = "";
    fixtureList.hidden = true;
    if (failures.length) showStatus("Fixture data unavailable", failures.map((failure) => `${failure.date}: ${failure.message}`).join(" "), true);
    else showStatus("No fixtures returned", "The provider returned no fixtures for this seven-day window. This may reflect its competition coverage.");
    return;
  }

  const groups = new Map();
  visible.forEach((fixture) => {
    const date = getFixtureDate(fixture) || "unknown";
    if (!groups.has(date)) groups.set(date, []);
    groups.get(date).push(fixture);
  });
  const coverage = `<div class="coverage-summary">
    <span class="coverage-chip"><strong>${fixtures.length}</strong> fixtures</span>
    <span class="coverage-chip"><strong>${leagues.length}</strong> competitions returned</span>
    <span class="coverage-chip">${escapeHtml(formatDay(weekStart || getFixtureDate(fixtures[0]))) } – ${escapeHtml(formatDay(addDays(weekStart || getFixtureDate(fixtures[0]), 6)))}</span>
  </div>`;
  const dayMarkup = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, group]) => `
    <section class="day-group">
      <h3 class="day-heading">${escapeHtml(date === "unknown" ? "Date unavailable" : formatDay(date))}<small>${group.length} match${group.length === 1 ? "" : "es"}</small></h3>
      ${group.sort((a, b) => String(a.fixture?.date).localeCompare(String(b.fixture?.date))).map(renderFixture).join("")}
    </section>`).join("");
  fixtureList.innerHTML = coverage + (dayMarkup || '<div class="no-results">No matches found. Change your search or competition filters.</div>');
  fixtureList.hidden = false;
  hideStatus();
  failures.forEach((failure) => {
    const notice = document.createElement("p");
    notice.className = "analysis-error";
    notice.textContent = `${failure.date}: ${failure.message}`;
    fixtureList.prepend(notice);
  });
}

function renderFixture(fixture) {
  const id = String(fixture.fixture?.id ?? "");
  const cached = loadedDetails.get(id);
  const status = fixture.fixture?.status?.short || "NS";
  return `<article class="fixture-card" data-fixture-card="${escapeHtml(id)}">
    <div class="fixture-summary">
      <div class="fixture-league">${escapeHtml(fixture.league?.country || "")} · ${escapeHtml(fixture.league?.name || "Competition unavailable")}<br>${escapeHtml(fixture.league?.round || "")}</div>
      <div class="fixture-teams"><span>${escapeHtml(fixture.teams?.home?.name || "Home team")}</span><span class="versus">VS</span><span>${escapeHtml(fixture.teams?.away?.name || "Away team")}</span></div>
      <div class="fixture-time">${escapeHtml(formatKickoff(fixture.fixture?.date || ""))}<span class="fixture-status">${escapeHtml(status)}</span></div>
      <button class="analyze-button" type="button" data-analyze="${escapeHtml(id)}">${cached ? "Refresh analysis" : "Analyze match"}</button>
    </div>
    <div class="analysis-slot" data-analysis-slot="${escapeHtml(id)}">${cached ? renderAnalysis(cached, fixture) : ""}</div>
  </article>`;
}

function getPercentages(prediction) {
  const percent = prediction?.predictions?.percent || {};
  return [
    { label: prediction?.teams?.home?.name || "Home", value: percent.home },
    { label: "Draw", value: percent.draw },
    { label: prediction?.teams?.away?.name || "Away", value: percent.away },
  ];
}

function playersForTeam(data, teamId) {
  const teamData = data.playerRatings.find((entry) => String(entry.team?.id) === String(teamId));
  return (teamData?.players || []).flatMap((playerEntry) =>
    (playerEntry.statistics || []).map((stat) => ({ name: playerEntry.player?.name, rating: stat.games?.rating, minutes: stat.games?.minutes })))
    .filter((entry) => entry.rating || entry.minutes);
}

function ratingText(players) {
  if (!players.length) return "Player ratings have not been returned for this fixture.";
  return `<div class="player-ratings">${players.map((player) => `<div class="player-rating"><span>${escapeHtml(player.name)} · ${escapeHtml(player.minutes || "—")} min</span><b>${escapeHtml(player.rating || "—")}</b></div>`).join("")}</div>`;
}

function renderAnalysis(data, fixture) {
  const prediction = data.prediction;
  const outcome = prediction?.predictions;
  const percentages = getPercentages(prediction);
  const winner = outcome?.winner;
  const advice = outcome?.advice;
  const homeLineup = data.lineups.find((lineup) => String(lineup.team?.id) === String(fixture.teams?.home?.id));
  const awayLineup = data.lineups.find((lineup) => String(lineup.team?.id) === String(fixture.teams?.away?.id));
  const lineupMarkup = (lineup, name) => {
    if (!lineup) return `<div class="lineup-team"><strong>${escapeHtml(name)}</strong><p>Starting XI and substitutes have not been published by the provider.</p></div>`;
    const listNames = (entries) => (entries || []).map((entry) => entry.player?.name).filter(Boolean).join(", ");
    return `<div class="lineup-team"><strong>${escapeHtml(name)}${lineup.formation ? ` · ${escapeHtml(lineup.formation)}` : ""}</strong>
      <p><b>Starting XI:</b> ${escapeHtml(listNames(lineup.startXI) || "Not published")}</p>
      <p><b>Substitutes:</b> ${escapeHtml(listNames(lineup.substitutes) || "Not published")}</p>
      ${lineup.coach?.name ? `<p><b>Coach:</b> ${escapeHtml(lineup.coach.name)}</p>` : ""}</div>`;
  };
  const injuryText = data.injuries.length
    ? data.injuries.map((item) => `${item.player?.name || "Player"} (${item.team?.name || "Team"}${item.player?.type ? ` · ${item.player.type}` : ""}${item.player?.reason ? ` · ${item.player.reason}` : ""})`).join("; ")
    : "No injury records returned. This does not confirm that both squads are fully fit.";
  const homePlayers = playersForTeam(data, fixture.teams?.home?.id);
  const awayPlayers = playersForTeam(data, fixture.teams?.away?.id);
  const sourceErrors = Object.entries(data.errors || {});
  const errorNotice = sourceErrors.length
    ? `<div class="source-errors"><b>Some data sources unavailable:</b> ${sourceErrors.map(([name, error]) => `${escapeHtml(name)}: ${escapeHtml(error)}`).join(" · ")}</div>`
    : "";

  return `<section class="analysis-details">
    <div class="analysis-header"><h3>Match outlook</h3><span>${escapeHtml(data.provider)} forecast · not a certainty</span></div>
    ${errorNotice}
    ${prediction ? `<div class="forecast">${percentages.map((item) => `<div class="forecast-cell"><small>${escapeHtml(item.label)}</small><strong>${escapeHtml(item.value || "—")}</strong></div>`).join("")}</div>
      <div class="advice"><b>Expected outcome:</b> ${escapeHtml(winner?.name || "No winner forecast returned")}${winner?.comment ? ` · ${escapeHtml(winner.comment)}` : ""}${advice ? `<br><b>Provider advice:</b> ${escapeHtml(advice)}` : ""}</div>`
      : '<div class="analysis-error">The provider has no forecast for this match.</div>'}
    <div class="detail-grid">
      <section class="detail-block"><h4>Starting XI & substitutes</h4><div class="lineup-teams">
        ${lineupMarkup(homeLineup, fixture.teams?.home?.name || "Home")}
        ${lineupMarkup(awayLineup, fixture.teams?.away?.name || "Away")}
      </div></section>
      <section class="detail-block"><h4>Reported availability</h4><p>${escapeHtml(injuryText)}</p></section>
      <section class="detail-block"><h4>${escapeHtml(fixture.teams?.home?.name || "Home")} player ratings</h4>${ratingText(homePlayers)}</section>
      <section class="detail-block"><h4>${escapeHtml(fixture.teams?.away?.name || "Away")} player ratings</h4>${ratingText(awayPlayers)}</section>
    </div>
    <p class="coverage-footnote">${escapeHtml(data.coverageNote)}</p>
  </section>`;
}

async function analyzeFixture(fixtureId, button) {
  const slot = document.querySelector(`[data-analysis-slot="${CSS.escape(fixtureId)}"]`);
  if (!slot) return;
  button.disabled = true;
  button.textContent = "Loading…";
  slot.innerHTML = '<div class="analysis-details analysis-loading">Loading forecast, availability, lineup and player-rating data…</div>';
  try {
    const response = await fetch(`/api/match?id=${encodeURIComponent(fixtureId)}`);
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    const fixture = fixtures.find((item) => String(item.fixture?.id) === String(fixtureId));
    if (!fixture) throw new Error("This fixture is no longer in the current week.");
    loadedDetails.set(fixtureId, data);
    slot.innerHTML = renderAnalysis(data, fixture);
    button.textContent = "Refresh analysis";
  } catch (error) {
    slot.innerHTML = `<div class="analysis-details analysis-error">${escapeHtml(error.message)}</div>`;
    button.textContent = "Retry analysis";
  } finally {
    button.disabled = false;
  }
}

async function loadWeek(date) {
  weekStart = date;
  const button = weekForm.querySelector("button");
  button.disabled = true;
  button.textContent = "Loading…";
  showStatus("Loading fixtures", "Fetching the seven-day fixture window from the data provider.");
  fixtureList.hidden = true;
  fixtureCount.textContent = "Loading…";
  try {
    const response = await fetch(`/api/fixtures?from=${encodeURIComponent(date)}`);
    const data = await response.json();
    if (!response.ok) {
      if (response.status === 503) {
        showStatus("Connect your free data key", data.error, false, true);
        fixtureCount.textContent = "Not loaded";
        return;
      }
      throw new Error(data.error || `Request failed (${response.status}).`);
    }
    fixtures = data.fixtures || [];
    failures = data.failures || [];
    leagues = data.leagues || [];
    loadedDetails.clear();
    renderFilters();
    renderFixtures();
    if (failures.length) {
      const summary = document.createElement("div");
      summary.className = "coverage-notice";
      summary.textContent = `The fixture list is incomplete: ${failures.map((failure) => failure.message).join(" ")}`;
      fixtureList.prepend(summary);
    }
  } catch (error) {
    showStatus("Could not load fixtures", error.message, true);
    fixtureCount.textContent = "Load failed";
  } finally {
    button.disabled = false;
    button.textContent = "Load week";
  }
}

weekForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (startInput.value) loadWeek(startInput.value);
});

searchInput.addEventListener("input", renderFixtures);
dayFilter.addEventListener("change", renderFixtures);
leagueFilter.addEventListener("change", renderFixtures);
fixtureList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-analyze]");
  if (button) analyzeFixture(button.dataset.analyze, button);
});

async function initialize() {
  startInput.value = localDateString();
  try {
    const response = await fetch("/api/status");
    const status = await response.json();
    if (!response.ok) throw new Error(status.error || `Request failed (${response.status}).`);
    if (!status.configured) {
      showStatus("Connect your free data key", "Set API_FOOTBALL_KEY to connect the free API-Football account, then restart the app. Your key stays on the local server and is never sent to the browser.", false, true);
      return;
    }
    loadWeek(startInput.value);
  } catch (error) {
    showStatus("Could not check data connection", error.message, true);
  }
}

initialize();
