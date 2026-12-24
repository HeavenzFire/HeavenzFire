# Security Policy

## Supported deployment status
The autonomous-worker and PeerLink components are experimental engineering software until the production-readiness gates in docs/PRODUCTION_ASSURANCE_PLAN.md are independently completed. Passing CI is not a security certification.

## Reporting a vulnerability
Do not disclose suspected vulnerabilities in public issues or pull requests. Use GitHub Private vulnerability reporting for this repository when enabled. If unavailable, contact a repository owner privately through an established channel before sharing exploit details. Do not include credentials, personal data, or production secrets in reports.

Include, where safe: affected commit/component/configuration; preconditions and reproducible steps; impact and scope; and a suggested mitigation.

We will acknowledge, assess, coordinate remediation, and publish an advisory after a coordinated-disclosure decision. No response-time SLA is claimed until a staffed security-response process is established.

## Secret handling
Never commit credentials, tokens, private keys, signing material, production data, or unredacted logs. Rotate any credential that may have been exposed. Use least-privilege secrets and short-lived credentials where supported.

## Scope
This policy covers code and deployment artifacts in this repository. It does not imply a security warranty for third-party models, inference providers, operating systems, cloud services, or user-managed worker hosts.
