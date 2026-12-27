# IOT-18 — Local Matter/Zigbee Lighting

## Scope
This is a local-first lighting scene and policy layer built on the existing Home Bridge. Matter and Zigbee devices can be represented as Home Assistant light entities when a local Matter controller or Zigbee coordinator/integration exposes them to Home Assistant. This package does not implement Matter commissioning, Zigbee radio/coordinator control, device pairing, or protocol certification.

## Local-only deployment contract
- Run Home Assistant and its Matter Server / Zigbee integration on the local network.
- Use a literal loopback or RFC1918/IPv6 ULA address; private-LAN endpoints must use HTTPS. DNS hostnames and public endpoints are rejected by Home Bridge.
- Supply the Home Assistant token at runtime from a local secret store. Never commit it or write it to scene configuration.
- Explicitly allowlist every light entity, read attribute, service, and service-data field in allowlist.example.json. For tunable lights, add color_temp_kelvin (integer 2200–6500) and transition (number 0–600 seconds) to the light.turn_on field schema.
- lighting.cjs has no network calls, timers, background polling, cloud account, analytics, or outbound telemetry.
- planCircadianScene(localMinute) accepts local minute-of-day (0–1439). Timezone/DST conversion belongs to the local host; no location or cloud sunrise API is needed.
- stageLightingScene only submits requests to Home Bridge's approval queue. It does not confirm or execute. The authenticated local operator must review and explicitly approve each exact entity/service/data request through the host confirmation UI.

## Circadian profile
The default 8-point curve runs from warm/dim overnight (2200 K) through brighter/cooler daytime (5200 K), then back to warm/dim evening. Brightness uses Home Assistant's 1–255 scale. Values are interpolated deterministically and rounded to integers. This is a convenience profile, not medical or sleep advice.

## Tests
Run from repository root:
- node --test src/home-bridge/lighting.test.cjs
- node --test src/home-bridge/home-bridge.test.cjs src/home-bridge/lighting.test.cjs

Tests use synthetic times and a fake bridge. They do not prove live Matter/Zigbee interoperability, deployed network isolation, or physical lighting safety.
