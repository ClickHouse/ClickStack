---
'@hyperdx/app': patch
---

fix: open the login page once when the session expires

A query that the ClickHouse proxy rejects with 401 now checks the session, so an
expired session goes to the login page instead of showing "Unauthorized" on the
search page. The login page also stops trusting the cached team, which sent
users back and forth between `/login` and `/search`.
