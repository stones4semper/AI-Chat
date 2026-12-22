import test from 'node:test';import assert from 'node:assert/strict';import {validatePlan} from '../src/plan.mjs';
test('valid plan',()=>assert.equal(validatePlan(JSON.stringify({summary:'ok',files:[{path:'src/main.js',content:'const foo=1'}],commands:['npm_build']})).files[0].path,'src/main.js'));
test('invalid paths and commands denied',()=>{for(const path of ['../x','/x','C:/x','x\\y','x//y'])assert.throws(()=>validatePlan(JSON.stringify({files:[{path,content:'x'}],commands:[]})));assert.throws(()=>validatePlan(JSON.stringify({files:[],commands:['sh -c anything']})))});
test('collision denied',()=>assert.throws(()=>validatePlan(JSON.stringify({files:[{path:'X.txt',content:'1'},{path:'x.txt',content:'2'}],commands:[]}))));
