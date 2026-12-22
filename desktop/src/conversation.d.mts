import type {Plan} from "./plan.mjs";
type Chat={role:"user"|"assistant";content:string;plan?:Plan;error?:boolean};
type PortableMessage={role:"user"|"assistant";content:string};
type ProjectScene={files:{path:string}[];audit:{action:string;detail:string;outcome:string}[]};
export function byteLength(value:string):number;
export function boundedHistory(messages:Chat[],maxBytes:number):PortableMessage[];
export function projectProgress(scene:ProjectScene,process:{status:string;exitCode:number|null}|null):string;
export function shouldConfirmSwitch(isCloud:boolean,messages:Chat[],prompt:string,attachment:unknown,root:string|null):boolean;
