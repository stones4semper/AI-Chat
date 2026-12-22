export const ARTIFACT_TYPES:Readonly<Record<string,string>>;
export const ARTIFACT_INSTRUCTION:string;
export type ArtifactPart={type:"artifact";kind:string;content:string;complete:boolean}|{type:"markdown";content:string};
export function splitArtifactBlocks(text:string):ArtifactPart[];
