export const MAX_REPAIR_RUNS=3;
export const repairOperations=Object.freeze(["npm_build","npm_test","npm_lint","cargo_check","cargo_build","cargo_test","python_test"]);
export function canRetry(result,runIndex,cancelled){
 return !cancelled&&result.status==="failed"&&Number.isInteger(result.exitCode)&&result.exitCode!==0&&runIndex<MAX_REPAIR_RUNS-1;
}
export function isScopedRepair(plan,files){
 return plan.files.length>0&&plan.commands.length===0&&plan.files.every(f=>files.includes(f.path));
}
