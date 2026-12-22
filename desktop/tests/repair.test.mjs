import {test} from "node:test";
import assert from "node:assert/strict";
import {MAX_REPAIR_RUNS,repairOperations,canRetry,isScopedRepair} from "../src/repair.mjs";
test("actual failed exit only, max two retries, no retry after timeout or stop",()=>{
 assert.equal(MAX_REPAIR_RUNS,3);
 assert.equal(canRetry({status:"failed",exitCode:1},0,false),true);
 assert.equal(canRetry({status:"failed",exitCode:1},1,false),true);
 assert.equal(canRetry({status:"failed",exitCode:1},2,false),false);
 for(const status of ["completed","timed_out","stopped","running"])assert.equal(canRetry({status,exitCode:1},0,false),false);
 assert.equal(canRetry({status:"failed",exitCode:null},0,false),false);
 assert.equal(canRetry({status:"failed",exitCode:1},0,true),false);
});
test("repair refuses commands and unselected file changes",()=>{
 const files=["src/app.ts"];const p={files:[{path:"src/app.ts",content:"fixed"}],commands:[]};
 assert.equal(isScopedRepair(p,files),true);
 assert.equal(isScopedRepair({...p,commands:["npm_install"]},files),false);
 assert.equal(isScopedRepair({...p,files:[{path:"package.json",content:"x"}]},files),false);
 assert.equal(isScopedRepair({...p,files:[]},files),false);
 assert.equal(repairOperations.includes("npm_install"),false);
 assert.equal(repairOperations.includes("npm_dev"),false);
});
