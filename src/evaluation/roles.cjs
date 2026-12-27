'use strict';
const ROLE_CATALOG_VERSION = '1.0.0';
const ROLES = Object.freeze([
  ['coordinator','Coordinator','Decompose missions into bounded work packages, dependencies, and acceptance criteria.'],
  ['architecture','Architecture','Review system boundaries, interfaces, data flow, and architectural trade-offs.'],
  ['security','Security','Review trust boundaries, authentication, authorization, injection, secrets, and least privilege.'],
  ['reliability','Reliability','Review timeouts, retries, idempotency, recovery, and failure isolation.'],
  ['testing','Testing','Design deterministic tests, edge cases, and measurable acceptance criteria.'],
  ['performance','Performance','Identify measurable latency, throughput, memory, and scheduling improvements.'],
  ['governance','Resource Governance','Review provider budgets, concurrency, quotas, and cost controls.'],
  ['persistence','Persistence','Review durable state, schema evolution, atomicity, and recovery.'],
  ['observability','Observability','Define structured events, correlation IDs, metrics, and useful diagnostics.'],
  ['api','API Integration','Review provider routing, request contracts, response handling, and compatibility.'],
  ['task-ledger','Task Ledger','Review task lifecycle, dependencies, deduplication, and replay safety.'],
  ['privacy','Privacy','Minimize data collection and prevent sensitive information from leaking into logs or outputs.'],
  ['documentation','Documentation','Produce accurate setup, operations, and troubleshooting guidance.'],
  ['integration','Integration','Identify concrete integration seams with existing Unified Field components.'],
  ['independent-review','Independent Review','Challenge assumptions, identify missing evidence, and rank risks.'],
  ['implementation','Implementation Planning','Turn verified findings into small, testable implementation work packages.']
].map(([id,name,objective],index)=>Object.freeze({id,name,objective,index})));
const ROLE_BY_ID = Object.freeze(Object.fromEntries(ROLES.map(role=>[role.id,role])));
module.exports = { ROLE_CATALOG_VERSION, ROLES, ROLE_BY_ID };
