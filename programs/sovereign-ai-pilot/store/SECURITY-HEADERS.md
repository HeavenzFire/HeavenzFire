# Required hosting response headers

The static HTML meta CSP can restrict resource loading and connection APIs, but
**cannot enforce `frame-ancestors`**. Do not claim clickjacking/frame-embedding
protection from the meta tag alone.

When this store is hosted, the serving layer must emit these HTTP response headers
for the store page and its assets:

```http
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'
X-Frame-Options: DENY
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

This file is a deployment requirement, not proof that any host currently sends
these headers. Verify the actual deployed response with an independent HTTP
header inspection before claiming framing protection or production readiness.
