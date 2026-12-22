export interface TextAttachment{path:string;content:string}
export const ATTACHMENT_LIMITS:{count:number;perFile:number;total:number};
export function isTextFilename(name:string):boolean;
export function appendTextAttachment(items:TextAttachment[],entry:TextAttachment):TextAttachment[];
export function readSelectedAttachments(files:File[],items:TextAttachment[]):Promise<{items:TextAttachment[];errors:string[]}>;
export function attachmentContext(items:TextAttachment[]):string;
