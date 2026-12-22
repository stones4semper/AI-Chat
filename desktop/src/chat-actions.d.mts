export function sortPinnedThreads<T extends {pinned?:boolean}>(threads:T[]):T[];
export function moveChatThread<T extends {root:string|null;prompt:string;attachment:unknown[];messages:{plan?:unknown}[]}>(thread:T,root:string|null):T;
