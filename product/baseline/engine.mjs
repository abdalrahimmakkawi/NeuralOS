// NeuralOS Skill Compiler - local proof of concept. No model/API calls.
export const POLICY_V1 = `Skill: equipment-loan
Require employee ID and asset ID.
Reject requests for unavailable assets.
Reject requests above 14 days.
Require manager approval above 7 days.`;
export const POLICY_V2 = POLICY_V1.replace("above 7 days", "above 5 days");
export const CASES = Object.freeze([
  { name: 'Ordinary 3-day request', days: 3, expected: 'READY' },
  { name: 'Six-day request (corrected rule)', days: 6, expected: 'MANAGER_REVIEW' },
  { name: 'Eight-day request without approval', days: 8, expected: 'MANAGER_REVIEW' },
  { name: 'Eight-day request with approval', days: 8, approved: true, expected: 'READY' },
  { name: 'Exceeds maximum', days: 15, approved: true, expected: 'REJECTED' },
  { name: 'Asset unavailable', days: 2, available: false, expected: 'REJECTED' },
  { name: 'No employee ID', days: 1, employee: '', expected: 'NEEDS_INFO' },
  { name: 'Invalid duration', days: 0, expected: 'NEEDS_INFO' }
]);
const clone = value => JSON.parse(JSON.stringify(value));
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze); Object.freeze(value);
  }
  return value;
};
export function compile(source, version) {
  if (typeof source !== 'string' || source.length > 4000) throw Error('Source must be text, maximum 4000 characters.');
  if (!Number.isInteger(version) || version < 1) throw Error('Invalid version.');
  const rules = {};
  function set(key, value, line, text) {
    if (Object.hasOwn(rules,key)) throw Error('Duplicate or conflicting rule on line ' + line + ': ' + key);
    rules[key] = { value, source: { line, text } };
  }
  for (const [i,raw] of source.split(/\r?\n/).entries()) {
    const line = i + 1, text = raw.trim(); if (!text) continue;
    let m;
    if (text === 'Skill: equipment-loan') set('skill','equipment-loan',line,text);
    else if (text === 'Require employee ID and asset ID.') set('required',true,line,text);
    else if (text === 'Reject requests for unavailable assets.') set('availability',true,line,text);
    else if ((m = /^Reject requests above (\d+) days\.$/.exec(text))) set('maxDays', Number(m[1]),line,text);
    else if ((m = /^Require manager approval above (\d+) days\.$/.exec(text))) set('approvalAbove',Number(m[1]),line,text);
    else throw Error('Unsupported source statement on line ' + line + '. Human review required.');
  }
  for (const key of ['skill','required','availability','maxDays','approvalAbove']) {
    if (!Object.hasOwn(rules,key)) throw Error('Missing required rule: ' + key);
  }
  if (!Number.isSafeInteger(rules.maxDays.value) || !Number.isSafeInteger(rules.approvalAbove.value)
    || rules.maxDays.value < 1 || rules.maxDays.value > 365 || rules.approvalAbove.value < 0
    || rules.approvalAbove.value > rules.maxDays.value) throw Error('Invalid or contradictory duration rules.');
  return deepFreeze({schemaVersion:1,id:'equipment-loan',version,status:'DRAFT',source,rules,
    allowedAction:'simulate_decision',forbiddenActions:['send','reserve','modify_assets','charge']});
}
// Approved records are recognized only in the runtime that approved them.
const approvedRecords = new WeakSet();
export function approve(candidate) {
  if (!candidate || candidate.status !== 'DRAFT') throw Error('A draft skill must be reviewed.');
  const verified = compile(candidate.source,candidate.version);
  const record = deepFreeze({...clone(verified),status:'APPROVED'});
  approvedRecords.add(record);
  return record;
}
export function simulate(skill, input) {
  if (!approvedRecords.has(skill)) throw Error('Approve the compiled skill before execution.');
  const r = skill.rules;
  const result = (outcome, reason, ...keys) => ({outcome,reason,skillVersion:skill.version,
    source:keys.map(key=>r[key].source),externalActions:0});
  if (!input || typeof input.employee !== 'string' || !input.employee.trim() ||
      typeof input.asset !== 'string' || !input.asset.trim()) return result('NEEDS_INFO','Missing employee or asset ID.','required');
  if (!Number.isSafeInteger(input.days) || input.days < 1) return result('NEEDS_INFO','Enter a positive whole number of days.');
  if (typeof input.available !== 'boolean' || typeof input.approved !== 'boolean') return result('NEEDS_INFO','Availability and manager approval status must be confirmed.');
  if (!input.available) return result('REJECTED','The asset is unavailable.','availability');
  if (input.days > r.maxDays.value) return result('REJECTED','Request exceeds maximum loan duration.','maxDays');
  if (input.days > r.approvalAbove.value && !input.approved) return result('MANAGER_REVIEW','Manager approval is required.','approvalAbove');
  return result('READY','Policy checks passed. Simulation only; no asset was reserved.','required','availability','maxDays','approvalAbove');
}
export function evaluate(skill) {
  return CASES.map(c=>{
    const {name,expected,...props}=c;
    const actual=simulate(skill,{employee:'EMP-DEMO',asset:'ASSET-DEMO',available:true,approved:false,...props});
    return {name,expected,actual:actual.outcome,pass:actual.outcome===expected};
  });
}
