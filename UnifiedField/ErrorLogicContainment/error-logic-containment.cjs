'use strict';

const ERROR_LOGIC_DOMAIN = 'error_logic';
const CONTAINED_SIMULATION = 'contained_simulation';

function getContainment(record) {
  return record && record.metadata && typeof record.metadata === 'object'
    ? record.metadata.containment
    : null;
}

function isErrorLogicRecord(record) {
  const marker = getContainment(record);
  return Boolean(marker && marker.domain === ERROR_LOGIC_DOMAIN);
}

function validateErrorLogicMarker(record) {
  if (!isErrorLogicRecord(record)) return false;
  const marker = getContainment(record);
  if (marker.classification !== CONTAINED_SIMULATION ||
      marker.execution !== 'denied' ||
      marker.network !== 'denied' ||
      marker.externalExport !== 'denied' ||
      marker.authority !== 'none') {
    throw new Error('Error Logic records require the complete contained-simulation deny policy');
  }
  return true;
}

function assertSharedTaskIngressAllowed(record) {
  if (validateErrorLogicMarker(record)) {
    throw new Error('contained Error Logic simulation records are forbidden from shared-task ingress');
  }
  return true;
}

function assertExecutionAllowed(record) {
  if (validateErrorLogicMarker(record)) {
    throw new Error('execution is denied for contained Error Logic simulation records');
  }
  return true;
}

function assertNetworkAllowed(record) {
  if (validateErrorLogicMarker(record)) {
    throw new Error('network access is denied for contained Error Logic simulation records');
  }
  return true;
}

function assertExternalExportAllowed(record) {
  if (validateErrorLogicMarker(record)) {
    throw new Error('external export is denied for contained Error Logic simulation records');
  }
  return true;
}

module.exports = {
  ERROR_LOGIC_DOMAIN,
  CONTAINED_SIMULATION,
  isErrorLogicRecord,
  validateErrorLogicMarker,
  assertSharedTaskIngressAllowed,
  assertExecutionAllowed,
  assertNetworkAllowed,
  assertExternalExportAllowed
};
