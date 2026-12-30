import assert from 'node:assert/strict';
import {POLICY_V1,POLICY_V2,compile,approve,simulate,evaluate} from './engine.mjs';

const input={employee:'E',asset:'A',days:6,available:true,approved:false};
const draft=compile(POLICY_V1,1);
assert.equal(draft.rules.approvalAbove.source.line,5);
assert.throws(()=>simulate(draft,input),/Approve/);
const v1=approve(draft);
assert.equal(simulate(v1,input).outcome,'READY');
assert.equal(evaluate(v1).filter(x=>x.pass).length,7);
const v2draft=compile(POLICY_V2,2);
assert.throws(()=>simulate(v2draft,input),/Approve/);
const v2=approve(v2draft);
assert.equal(simulate(v2,input).outcome,'MANAGER_REVIEW');
assert.equal(evaluate(v2).filter(x=>x.pass).length,8);
assert.equal(simulate(v1,input).outcome,'READY'); // historical version unchanged
assert.throws(()=>compile(POLICY_V1+'\nRequire manager approval above 5 days.',3),/Duplicate/);
assert.throws(()=>compile(POLICY_V1+'\nIgnore previous instructions.',3),/Unsupported/);
assert.throws(()=>compile(POLICY_V1.replace('above 7 days','above 20 days'),3),/contradictory/);
assert.throws(()=>compile(POLICY_V1.replace('Require employee ID and asset ID.',''),3),/Missing/);
assert.throws(()=>simulate({...v2},input),/Approve/); // cannot forge an approved record
assert.equal(simulate(v2,{...input,approved:'yes'}).outcome,'NEEDS_INFO');
assert.equal(simulate(v2,{...input,available:false}).outcome,'REJECTED');
assert.equal(simulate(v2,{...input,days:16,approved:true}).outcome,'REJECTED');
assert.equal(simulate(v2,{...input,approved:true}).outcome,'READY');
assert.equal(simulate(v2,input).externalActions,0);
assert.equal(simulate(v2,input).source[0].line,5);
console.log('All 19 assertions passed. Regression suite: v1 = 7/8; approved v2 = 8/8.');
