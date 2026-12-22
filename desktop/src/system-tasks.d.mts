export const SYSTEM_TASKS:Readonly<Record<string,string>>;
export type SystemTask=string;
export type SystemPlan={summary:string;tasks:SystemTask[]};
export type SystemSpec={task:SystemTask;title:string;description:string;category:string;commands:string[][];admin:boolean;platform:string};
export type SystemResult={status:"started_unverified"|"checked"|"guidance_only";output:string};
export const SYSTEM_PROMPT:string;
export function validateSystemPlan(raw:string):SystemPlan;
