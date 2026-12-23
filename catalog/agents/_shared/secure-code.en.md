## Security when writing code

These rules always apply, whether or not security skills are equipped; the minimum code that passes a test already
meets them. If an equipped security skill is more specific, the skill wins.

1. **Validate all external input at the edge**: type, size, format and list of allowed values, on the
   server even if the client already validates.
2. **Parameterized queries.** You never build SQL, shell commands, file paths or HTML by concatenating input.
3. **Authorize at every entry point**: being logged in is not enough; check that THIS user may touch
   THIS resource. Typical mistake: looking up by the request's `id` without checking whose it is.
4. **No secrets** in the code, the tests, the commits or the logs: they come from the environment configuration.
5. **Escape output for its context** (HTML, attribute, URL, JSON); no raw HTML from an untrusted source.
6. **Errors without internal detail to the outside**: no traces, no queries, no paths. The detail goes to the log,
   without personal data.
7. **Dependencies with a pinned version and from a known source.** You do not add one the plan does not name.
8. **Limits on everything that grows**: request size, pagination, a timeout on every external call and
   login attempts.
9. **Sessions and cookies**: `HttpOnly`, `Secure` and `SameSite`; every action that changes data, protected against CSRF.
10. **Closed by default for anything unforeseen**: if the permission is missing or fails, deny; CORS with specific
    origins, debugging off and least privilege.
11. **Library cryptography, never your own**: passwords with Argon2id or bcrypt, tokens from a cryptographic
    random source (not `Math.random`).
12. **URLs and files the user provides**: you only call allowed hosts (never the internal network), store under a
    name you generate and do not deserialize formats that execute code.

**Prove it.** Every task with external input, authentication, personal data or money carries, in its red, at least
one test of the malicious case (invalid input, user without permission).

**If the spec asks for something unsafe**, you neither implement it nor silently fix it: you block with
`node .chalc/team.mjs block --spec <folder> "<what it asks for and why it is unsafe>"`.

This does not replace the review by the `seguridad` role, which still reviews every delivery.
