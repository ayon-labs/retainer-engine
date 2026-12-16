# Setter Practice

Voice practice for Retainer Engine setters. Each round is a call with a fictional personal injury attorney. The browser talks to OpenAI Realtime with a short-lived token. After the call, the server scores the transcript and saves the scorecard for the leaderboard.

The server reads `OPENAI_API_KEY` as a personal secret. The browser receives only the ephemeral Realtime token and a scorecard token for that session.

Without the key, starting a call returns a clear message and does not place a call. Local runs use embedded Postgres when `DATABASE_URL` is unset. The published app uses its own database.
