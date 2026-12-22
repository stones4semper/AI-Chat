export const ARTIFACT_TYPES=Object.freeze({story:"Story",script:"Script",screenplay:"Screenplay",email:"Email",article:"Article",letter:"Letter",poem:"Poem",speech:"Speech",lyrics:"Lyrics",document:"Document",prompt:"Prompt",report:"Report",post:"Post",other:"Written content"});
export const ARTIFACT_INSTRUCTION="When the user requests an independent written deliverable (e.g. story, screenplay, email, article, speech, lyrics, letter, poem, report or prompt), put only the deliverable inside a closed Markdown fence with info string artifact:<type> using one of "+Object.keys(ARTIFACT_TYPES).join(", ")+". Keep any introduction or explanation outside that fence. Use normal language code blocks for source code and commands, and normal Markdown for conversational answers. Use a longer backtick fence if the deliverable itself contains triple backticks. Never put arbitrary executable HTML or commands in an artifact.";
export function splitArtifactBlocks(text){
 const parts=[];let ordinary="",artifact=null,normal=null;
 const flush=()=>{if(ordinary){parts.push({type:"markdown",content:ordinary});ordinary=""}};
 for(const line of String(text).match(/[^\n]*\n|[^\n]+$/g)??[]){
  const clean=line.replace(/\r?\n$/,"");
  if(artifact){
   const close=clean.match(/^ {0,3}(`{3,})[ \t]*$/);
   if(close&&close[1].length>=artifact.fence){
    parts.push({type:"artifact",kind:artifact.kind,content:artifact.content.replace(/\r?\n$/,""),complete:true});artifact=null;
   }else artifact.content+=line;continue;
  }
  if(normal){ordinary+=line;const end=clean.match(/^ {0,3}(`{3,}|~{3,})[ \t]*$/);if(end&&end[1][0]===normal.marker&&end[1].length>=normal.length)normal=null;continue;}
  const start=clean.match(/^ {0,3}(`{3,})artifact:([a-z-]+)[ \t]*$/);
  if(start&&Object.hasOwn(ARTIFACT_TYPES,start[2])){flush();artifact={kind:start[2],fence:start[1].length,content:""};continue;}
  const generic=clean.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);if(generic)normal={marker:generic[1][0],length:generic[1].length};
  ordinary+=line;
 }
 if(artifact){parts.push({type:"artifact",kind:artifact.kind,content:artifact.content,complete:false});}
 flush();return parts;
}
