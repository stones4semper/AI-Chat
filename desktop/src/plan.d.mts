export type Operation = "npm_install"|"npm_ci"|"npm_build"|"npm_test"|"npm_lint"|"npm_dev"|"cargo_check"|"cargo_build"|"cargo_test"|"python_test"|"python_preview";
export type Draft={path:string;content:string};
export type Plan={summary:string;files:Draft[];commands:Operation[]};
export const OPERATIONS:Readonly<Record<Operation,readonly string[]>>;
export function validatePlan(raw:string):Plan;
