const { spawnSync } = require('node:child_process');
const pkg = require('../package.json');

function evaluateAuditResult(result, auditAllowlist = [], write = message => process.stderr.write(message)) {
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch (error) {
    write(result.stderr || result.stdout || '');
    throw new Error(`Unable to parse pnpm audit JSON: ${error.message}`);
  }

  if (report?.error || !report?.advisories || typeof report.advisories !== 'object' ||
      Array.isArray(report.advisories)) {
    throw new Error('Invalid pnpm audit report: ' + (report?.error?.message || 'missing advisories'));
  }
  const advisories = Object.values(report.advisories);
  // pnpm also exits with 1 for valid reports containing lower-severity findings.
  if (result.signal || ![0, 1].includes(result.status) || (result.status === 1 && !advisories.length)) {
    throw new Error('pnpm audit failed: ' + (result.stderr || result.signal || result.status));
  }
  const levels = ['info', 'low', 'moderate', 'high', 'critical'];
  if (advisories.some(item => !levels.includes(item?.severity) || !/^[1-9]\d*$/.test(item.id))) {
    throw new Error('Invalid pnpm audit advisory');
  }
  const counts = report.metadata?.vulnerabilities;
  if (!counts || levels.some(level => !Number.isSafeInteger(counts[level]) || counts[level] < 0 ||
      (counts[level] > 0) !== advisories.some(item => item.severity === level))) {
    throw new Error('Incomplete pnpm audit report');
  }

  const allowed = new Set(auditAllowlist.map(Number));
  const severe = advisories.filter(advisory =>
    advisory.severity === 'high' || advisory.severity === 'critical'
  );
  const unexpected = severe.filter(advisory => !allowed.has(Number(advisory.id)));
  for (const advisory of severe) {
    const state = allowed.has(Number(advisory.id)) ? 'allowed' : 'unexpected';
    write(`${state}: ${advisory.id} ${advisory.module_name} ${advisory.title}\n`);
  }
  return unexpected.length ? 1 : 0;
}

function runProductionAudit() {
  // Some install mirrors do not implement the npm audit API.
  const registry = process.env.AUDIT_REGISTRY || 'https://registry.npmjs.org/';
  const result = spawnSync('pnpm', ['audit', '--prod', '--json', '--registry=' + registry], {
    encoding: 'utf8',
    maxBuffer: 4 * 1024 * 1024
  });
  if (result.error) throw result.error;
  return evaluateAuditResult(result, pkg.auditAllowlist);
}

if (require.main === module) {
  try {
    process.exitCode = runProductionAudit();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { evaluateAuditResult, runProductionAudit };
