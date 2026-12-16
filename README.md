# Setter Practice

Voice practice for Retainer Engine setters. Each round is a call with a fictional personal injury attorney. After the call, the scorecard and transcript come from Retell, and the session is saved for the leaderboard.

The server reads `RETELL_API_KEY`. The browser receives the per-call join token and a scorecard token for that session. It never receives the Retell API key. On the published app, add that key as a personal secret on the Secrets card (create it in the Retell dashboard under API keys).

Without the key, starting a call returns a clear message and does not place a call. Local runs use embedded Postgres when `DATABASE_URL` is unset. The published app uses its own database.
