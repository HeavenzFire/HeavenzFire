export const RIGHTS = Object.freeze(['unknown','personal_use','licensed','public_domain','original_owned','all_rights_reserved','restricted']);
const ALLOWED_GENERATION = new Set(['licensed','public_domain','original_owned']);

export function createRightsRecord({ status='unknown', source='', creator='', license='', evidenceUrl='', permissions=[] } = {}) {
  if (!RIGHTS.includes(status)) throw new TypeError('Unsupported rights status');
  if (!Array.isArray(permissions) || permissions.some(p => !['analyze','transform','remix','generate','distribute','train'].includes(p))) {
    throw new TypeError('Unsupported permission');
  }
  return Object.freeze({ status, source, creator, license, evidenceUrl, permissions: [...new Set(permissions)].sort() });
}

export function canGenerate(record) {
  return Boolean(record && ALLOWED_GENERATION.has(record.status) && record.permissions?.includes('generate'));
}
export function assertGenerationRights(record) {
  if (!canGenerate(record)) throw new Error('Generation blocked: verified permission to generate is not recorded');
  return true;
}
export function canDistribute(record) {
  return Boolean(record && ALLOWED_GENERATION.has(record.status) && record.permissions?.includes('distribute'));
}
