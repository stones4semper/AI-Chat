import type {Operation,Plan} from "./plan.mjs";
export const MAX_REPAIR_RUNS:number;
export const repairOperations:readonly Operation[];
export function canRetry(result:{status:string;exitCode:number|null},runIndex:number,cancelled:boolean):boolean;
export function isScopedRepair(plan:Plan,files:string[]):boolean;
