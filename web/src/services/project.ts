/** A source-only project manifest. Generated text is untrusted and never executed. */
export interface ProjectFile { path: string; content: string }
export interface SourceProject { version: 1; name: string; files: ProjectFile[] }
export const PROJECT_LIMITS = { files: 48, fileBytes: 256 * 1024, totalBytes: 2 * 1024 * 1024, manifestChars: 8 * 1024 * 1024, promptChars: 8000 };
const enc = new TextEncoder();
const reservedName = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
export function validProjectPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path || path.length > 240 || path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every(part => part.length > 0 && part.length <= 100 &&
    /^[A-Za-z0-9._@+() -]+$/.test(part) && !part.startsWith(' ') && !/[. ]$/.test(part) &&
    part !== '.' && part !== '..' && !reservedName.test(part) &&
    !['.git', 'node_modules', '.svn', '.hg'].includes(part.toLowerCase()));
}
export function validateProject(value: unknown): SourceProject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Project must be a JSON object.');
  const raw = value as Record<string, unknown>;
  if (raw.version !== 1 || typeof raw.name !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(raw.name) || reservedName.test(raw.name)) {
    throw new Error('Project name or manifest version is invalid.');
  }
  if (!Array.isArray(raw.files) || raw.files.length === 0 || raw.files.length > PROJECT_LIMITS.files) {
    throw new Error('Project must contain between 1 and 48 source files.');
  }
  const files: ProjectFile[] = [];
  const seen = new Set<string>();
  const directories = new Map<string, string>();
  let total = 0;
  for (const item of raw.files) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Invalid file entry.');
    const { path, content } = item as Record<string, unknown>;
    if (!validProjectPath(path)) throw new Error('A generated file path is invalid or unsafe.');
    if (typeof content !== 'string' || content.includes('\0')) throw new Error(`File ${path} must contain plain text.`);
    const key = path.toLowerCase();
    if (seen.has(key) || directories.has(key)) throw new Error(`Duplicate or conflicting file path: ${path}`);
    const parts = path.split('/');
    for(let i=1;i<parts.length;i++){
      const prefix=parts.slice(0,i).join('/');
      const lower=prefix.toLowerCase();
      if(seen.has(lower) || (directories.has(lower) && directories.get(lower)!==prefix)) throw new Error(`Conflicting directory path: ${path}`);
      directories.set(lower,prefix);
    }
    seen.add(key);
    const encoded = enc.encode(content);
    if (new TextDecoder('utf-8',{ignoreBOM:true}).decode(encoded) !== content) throw new Error(`File ${path} contains invalid Unicode.`);
    const bytes = encoded.byteLength;
    total += bytes;
    if (bytes > PROJECT_LIMITS.fileBytes || total > PROJECT_LIMITS.totalBytes) throw new Error('Generated source exceeds the file or project size limit.');
    files.push({ path, content });
  }
  return {version:1,name:raw.name,files};
}
export function parseProject(raw: string): SourceProject {
  if (raw.length > PROJECT_LIMITS.manifestChars) throw new Error('Generated manifest exceeds the response limit.');
  let json = raw.trim();
  // Some local models still put their JSON in a single fence; no prose or partial recovery.
  const fence = /^\`\`\`(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\`\`\`$/i.exec(json);
  if (fence) json = fence[1];
  let value: unknown;
  try { value = JSON.parse(json); }
  catch { throw new Error('The model did not return a complete JSON project. Retry with a smaller project or a stronger installed coding model.'); }
  return validateProject(value);
}

export const PROJECT_SYSTEM_PROMPT = 'You are a source-code project generator. Output only one complete JSON object with this exact shape: {"version":1,"name":"short-safe-project-name","files":[{"path":"index.html","content":"full file text"}]}. Use forward-slash relative paths, unique ASCII filenames and no path traversal. Write complete text files, do not omit code, do not use placeholders, and include a README.md with run instructions. Keep the project within 48 text files, 256 KiB each and 2 MiB total. If a larger project is requested, produce a smaller usable source scope and describe limits honestly in README.md. Do not produce binary files, secret credentials, generated dependency directories or claim to have run tests, built, installed or deployed anything. File content must be JSON-escaped; no Markdown around JSON.';

const CRC_TABLE = Array.from({length:256},(_,n)=>{
  for(let k=0;k<8;k++) n=n&1 ? 0xedb88320 ^ (n>>>1) : n>>>1;
  return n>>>0;
});
export function crc32(bytes: Uint8Array): number {
  let crc=0xffffffff;
  for(const b of bytes) crc=CRC_TABLE[(crc^b)&0xff]^(crc>>>8);
  return (crc^0xffffffff)>>>0;
}
/** Standard ZIP STORE method, UTF-8 filenames, no native dependency or generated-code execution. */
export function createProjectZip(project: SourceProject): Uint8Array<ArrayBuffer> {
  const valid=validateProject(project);
  const entries=valid.files.map(f=>({ name:enc.encode(`${valid.name}/${f.path}`), data:enc.encode(f.content) }));
  const localSize=entries.reduce((sum,e)=>sum+30+e.name.length+e.data.length,0);
  const centralSize=entries.reduce((sum,e)=>sum+46+e.name.length,0);
  const output=new Uint8Array(localSize+centralSize+22);
  const view=new DataView(output.buffer);
  const w16=(at:number,v:number)=>view.setUint16(at,v,true);
  const w32=(at:number,v:number)=>view.setUint32(at,v,true);
  let offset=0;
  let central=localSize;
  for(const {name,data} of entries){
    const checksum=crc32(data);
    // local file header
    w32(offset,0x04034b50);w16(offset+4,20);w16(offset+6,0x800);
    w16(offset+8,0);w16(offset+10,0);w16(offset+12,0x21);
    w32(offset+14,checksum);w32(offset+18,data.length);w32(offset+22,data.length);
    w16(offset+26,name.length);w16(offset+28,0);
    output.set(name,offset+30);output.set(data,offset+30+name.length);
    // central directory
    w32(central,0x02014b50);w16(central+4,20);w16(central+6,20);w16(central+8,0x800);
    w16(central+10,0);w16(central+12,0);w16(central+14,0x21);
    w32(central+16,checksum);w32(central+20,data.length);w32(central+24,data.length);
    w16(central+28,name.length);w16(central+30,0);w16(central+32,0);
    w16(central+34,0);w16(central+36,0);w32(central+38,0);w32(central+42,offset);
    output.set(name,central+46);
    offset+=30+name.length+data.length;central+=46+name.length;
  }
  w32(central,0x06054b50);w16(central+4,0);w16(central+6,0);
  w16(central+8,entries.length);w16(central+10,entries.length);
  w32(central+12,centralSize);w32(central+16,localSize);w16(central+20,0);
  return output;
}
