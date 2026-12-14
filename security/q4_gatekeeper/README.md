# Q4 Gatekeeper

A dependency-free, fail-closed policy evaluator for requests originating from
explicitly authorized first-party properties.

## Policy
- Same-origin requests: allow, unless recognized as tracking/collection endpoints.
- Explicitly approved exact origins: allow, subject to the same tracker deny rules.
- All other origins: deny.
- Invalid URLs, credentials in URL authority, and non-HTTP(S) schemes: deny.
- No wildcard origins and no implicit trust of CDNs or vendor scripts.

## Run tests
From this directory:

```sh
python -m unittest -v
```

## Integration contract
Call evaluate_request(url, first_party_origin, allowed_origins) at the actual
request boundary and enforce the returned decision. Do not treat this library as
proof of deployed protection. The module does not make network requests, modify
the browser, configure the OS firewall, or install a service worker.

For zero-egress claims, capture and inspect real traffic on the authorized device
and review all relevant browser and server infrastructure. The audit checklist
is in PIXEL-WIREFRAME-AUDIT.md.

## Evidence status
This branch supplies policy logic, unit tests, and an audit protocol. It does not
claim that Zach's device has been configured, that any origin has been scanned,
or that outbound traffic has been measured.
