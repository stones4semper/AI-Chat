export type MediaKind="speech"|"image"|"video";
export type MediaPlan={kind:MediaKind;prompt:string};
export type MediaEntry={id:string;kind:"speech"|"image";url:string;model:string;size:number};
export const MAX_MEDIA_BYTES:number;
export function validateMediaBytes(kind:MediaKind,raw:unknown):{bytes:Uint8Array<ArrayBufferLike>;mime:string;extension:string};
