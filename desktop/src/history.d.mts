type Message={role:"user"|"assistant";content:string;provider?:string|null;model?:string|null;error?:boolean|null;localOnly?:boolean};
type Project={name:string;root:string;pinned?:boolean;folders?:string[]};
type Thread={id:number;title:string;root:string|null;messages:Message[];archived?:boolean;pinned?:boolean;locked?:boolean};
export function historySnapshot(projects:Project[],threads:Thread[],active:Thread|null):{projects:Project[];threads:Thread[]};
