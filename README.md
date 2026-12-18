# Fieldhouse Match Analysis

A personal football analysis app that lists the competitions and fixtures API-Football returns for a selected seven-day period. Search/filter matches, then request the provider's expected outcome, reported injuries, confirmed starting XIs and substitutes, and available player ratings for individual matches.

## Run locally

1. Create a free API-Football account and get an API key.
2. Set the key in your shell and start the app:

   ```sh
   API_FOOTBALL_KEY=your_key node server.js
   ```

3. Open <http://127.0.0.1:4173>.

Requires Node.js 18 or newer. The key stays on the server and must not be committed to GitHub. `.env.example` documents the setting; the app does not load `.env` files automatically.

The server binds to loopback (`127.0.0.1`) for private use. To make this accessible on the public internet, add authentication, HTTPS, deployment secrets and appropriate request throttling first; do not expose this development server directly.

## Data coverage and limits

Fixture requests cover seven consecutive dates and include all fixtures returned by the provider for that window, with pagination. Competition coverage depends on the provider's supported leagues, current seasons and free plan; this app cannot guarantee every major or world league. The league selector lists competitions present in the actual fixture response.

Fixture results are cached for 15 minutes. Detailed analysis is loaded on demand and cached briefly: each match can trigger four provider requests (predictions, injuries, lineups, player statistics). The free daily request quota can be used quickly if many matches are analyzed. Check API-Football's current plan, league coverage and rate limits before use.

Starting XIs and substitutes may be unpublished before kickoff. Player ratings are often unavailable until a match has started or finished. An empty injury feed is not confirmation that players are fit. Missing provider data is displayed as unavailable, never inferred as fact. Forecasts are third-party estimates, not guarantees or betting advice.
