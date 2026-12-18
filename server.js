const http = require("node:http");
const { readFile } = require("node:fs/promises");
const path = require("node:path");

const ROOT = __dirname;
const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const API_BASE = "https://v3.football.api-sports.io";
const API_KEY = process.env.API_FOOTBALL_KEY;
const cache = new Map();

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

async function providerGet(endpoint, params, ttlMs) {
  if (!API_KEY) throw new HttpError(503, "Set API_FOOTBALL_KEY to connect the free API-Football account.");

  const url = new URL(`${API_BASE}/${endpoint}`);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const cacheKey = url.toString();
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cached.data;

  let response;
  try {
    response = await fetch(url, {
      headers: { "x-apisports-key": API_KEY },
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new HttpError(502, "The football data provider could not be reached. Try again shortly.");
  }
  if (!response.ok) {
    throw new HttpError(response.status === 429 ? 429 : 502, `The football data provider returned HTTP ${response.status}.`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch (error) {
    throw new HttpError(502, "The football data provider returned an unreadable response.");
  }
  if (payload.errors && Object.keys(payload.errors).length) {
    const firstError = Object.values(payload.errors)[0];
    const message = String(firstError);
    const status = /limit|quota|requests/i.test(message) ? 429 : 502;
    throw new HttpError(status, `The football data provider rejected the request: ${message}`);
  }

  cache.set(cacheKey, { data: payload, expiresAt: Date.now() + ttlMs });
  return payload;
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(data));
}

async function handleFixtures(url, response) {
  const from = url.searchParams.get("from");
  if (!isValidDate(from)) throw new HttpError(400, "Provide a valid start date in YYYY-MM-DD format.");
  if (!API_KEY) throw new HttpError(503, "Set API_FOOTBALL_KEY to connect the free API-Football account.");

  const to = addDays(from, 6);
  const firstPage = await providerGet("fixtures", { from, to, timezone: "UTC", page: 1 }, 15 * 60 * 1000);
  const fixtures = [...(firstPage.response || [])];
  const totalPages = Math.max(1, Number(firstPage.paging?.total) || 1);
  const failures = [];
  for (let page = 2; page <= totalPages; page += 1) {
    try {
      const pageData = await providerGet("fixtures", { from, to, timezone: "UTC", page }, 15 * 60 * 1000);
      fixtures.push(...(pageData.response || []));
    } catch (error) {
      failures.push({ page, message: error.message });
      break;
    }
  }
  const leagues = new Map();
  for (const fixture of fixtures) {
    const league = fixture.league;
    if (!league?.id) continue;
    const key = String(league.id);
    if (!leagues.has(key)) {
      leagues.set(key, {
        id: league.id,
        name: league.name || "Competition",
        country: league.country || "International",
        logo: league.logo || null,
        count: 0,
      });
    }
    leagues.get(key).count += 1;
  }
  sendJson(response, 200, {
    provider: "API-Football",
    from,
    to,
    fixtures,
    leagues: [...leagues.values()].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name)),
    failures,
    complete: failures.length === 0,
    paging: firstPage.paging || null,
    coverageNote: "League, season, lineup, injury and rating coverage varies by competition and API plan.",
  });
}

async function handleMatch(url, response) {
  if (!API_KEY) throw new HttpError(503, "Set API_FOOTBALL_KEY to connect the free API-Football account.");
  const fixtureId = url.searchParams.get("id");
  if (!/^\d+$/.test(fixtureId || "")) throw new HttpError(400, "Provide a valid fixture ID.");

  const params = { fixture: fixtureId };
  const requests = [
    ["prediction", providerGet("predictions", params, 30 * 60 * 1000)],
    ["injuries", providerGet("injuries", params, 10 * 60 * 1000)],
    ["lineups", providerGet("fixtures/lineups", params, 5 * 60 * 1000)],
    ["playerRatings", providerGet("fixtures/players", params, 30 * 60 * 1000)],
  ];
  const results = await Promise.allSettled(requests.map(([, request]) => request));
  const datasets = {};
  const errors = {};
  results.forEach((result, index) => {
    const [name] = requests[index];
    if (result.status === "fulfilled") datasets[name] = result.value.response || [];
    else {
      datasets[name] = [];
      errors[name] = result.reason.message;
    }
  });

  sendJson(response, 200, {
    provider: "API-Football",
    prediction: datasets.prediction[0] || null,
    injuries: datasets.injuries,
    lineups: datasets.lineups,
    playerRatings: datasets.playerRatings,
    errors,
    coverageNote: "Starting XIs and substitutes are shown only when published by the provider. Player ratings may be unavailable before or during a match.",
  });
}

async function handleRequest(request, response) {
  const url = new URL(request.url, `http://${HOST}:${PORT}`);
  try {
    if (request.method !== "GET") throw new HttpError(405, "Only GET requests are supported.");
    if (url.pathname === "/api/status") {
      return sendJson(response, 200, { provider: "API-Football", configured: Boolean(API_KEY) });
    }
    if (url.pathname === "/api/fixtures") return await handleFixtures(url, response);
    if (url.pathname === "/api/match") return await handleMatch(url, response);

    const relativePath = url.pathname === "/" ? "analysis.html" : decodeURIComponent(url.pathname.slice(1));
    const filePath = path.resolve(ROOT, relativePath);
    if (!filePath.startsWith(`${ROOT}${path.sep}`)) throw new HttpError(403, "Forbidden.");
    const allowed = new Set([".html", ".css", ".js"]);
    if (!allowed.has(path.extname(filePath))) throw new HttpError(404, "Not found.");

    let content;
    try {
      content = await readFile(filePath);
    } catch (error) {
      throw new HttpError(404, "Not found.");
    }
    const contentTypes = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8" };
    response.writeHead(200, {
      "Content-Type": contentTypes[path.extname(filePath)],
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-cache",
    });
    response.end(content);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : "The request could not be completed.";
    if (status === 500) console.error("Request failed:", error);
    sendJson(response, status, { error: message });
  }
}

http.createServer(handleRequest).listen(PORT, HOST, () => {
  console.log(`Fieldhouse is available at http://${HOST}:${PORT}`);
});
