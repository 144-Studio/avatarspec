# /.well-known/avatarspec.json

A discovery document an agent's host may serve so a host can find the agent's avatar package without configuration (SPEC.md §7.8, step 3). Served at `https://<agent host>/.well-known/avatarspec.json` as `application/json`.

```jsonc
{
  "avatarSpec": "0.1",
  "agents": {
    "scout": {                                   // the agent id as the host knows it, or "*" for all
      "package": "https://example.com/avatars/scout/avatar.json",   // an instance package, or
      "generator": { "id": "urn:avatarspec:generator:blockbuddies", "seed": "brass otto" }
    }
  }
}
```

Rules: the document is fetched without credentials; `package` URLs are fetched under SPEC.md §7.9 including its server-side rules (resolve first; refuse loopback, private, link-local and unique-local addresses; connect to the checked address; re-check redirects; cap size and time); a host caches it for at most a day; the document proves nothing about identity.

Registration with IANA's well-known URI registry (RFC 8615, policy "Specification Required") is planned for 1.0.
