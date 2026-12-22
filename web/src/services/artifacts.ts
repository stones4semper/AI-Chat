/** Explicit, bounded text-deliverable types; never infer a code block is an artifact. */
export const ARTIFACT_TYPES = {
  story:'Story', script:'Script', screenplay:'Screenplay', email:'Email', article:'Article',
  letter:'Letter', poem:'Poem', speech:'Speech', lyrics:'Lyrics', document:'Document',
  prompt:'Prompt', report:'Report', post:'Post', other:'Draft',
} as const;
export type ArtifactType=keyof typeof ARTIFACT_TYPES;
export function artifactType(language:unknown):ArtifactType|null{
  if(typeof language!=='string')return null;
  const match=/^artifact:([a-z]+)$/.exec(language);
  return match&&Object.prototype.hasOwnProperty.call(ARTIFACT_TYPES,match[1])?match[1] as ArtifactType:null;
}
/** A model stream may end mid-fence. CommonMark renders those as code too, so require the
 * closing marker from the original source before enabling the artifact actions. */
export function completeArtifactFence(raw:unknown,expected:ArtifactType):boolean{
  if(typeof raw!=='string'||!raw)return false;
  const lines=raw.replace(/\r\n/g,'\n').split('\n');
  while(lines.length&&lines[lines.length-1]==='')lines.pop();
  const opening=/^ {0,3}(`{3,}|~{3,})(artifact:[a-z]+)[ \t]*$/.exec(lines[0]||'');
  if(!opening||artifactType(opening[2])!==expected||lines.length<3)return false;
  const marker=opening[1][0],count=opening[1].length;
  const close=new RegExp('^ {0,3}'+marker+'{'+count+',}[ \\t]*$');
  return close.test(lines[lines.length-1]||'');
}
export function artifactFilename(type:ArtifactType):string{return 'stonecontext-'+type+'.txt';}
