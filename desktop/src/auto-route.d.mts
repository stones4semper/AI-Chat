import type {MediaPlan} from "./media.mjs";
import type {SystemPlan} from "./system-tasks.mjs";
export type AutoRoute={route:"chat"|"clarify"|"build";reply:string}|{route:"system";plan:SystemPlan}|({route:"media"}&MediaPlan);
export function autoPrompt(hasWorkspace:boolean,hint?:"auto"|"chat"|"build"|"system"):string;
export function validateAutoRoute(raw:string):AutoRoute;
