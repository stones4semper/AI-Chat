pub mod providers;
use serde::{Deserialize, Serialize};
use std::{fs, io::{Read, Write}, path::{Component, Path, PathBuf}, process::{Command, Stdio}, time::{Duration, Instant}, sync::{Arc, Mutex}, thread};
use tempfile::NamedTempFile;

pub type Result<T> = std::result::Result<T, String>;
const MAX_TEXT: usize = 512 * 1024;
const MAX_OUTPUT: usize = 128 * 1024;
const MAX_FILES: usize = 1000;
const MAX_SCAN_ENTRIES:usize=10000;
fn err(e: impl std::fmt::Display) -> String { e.to_string() }

#[derive(Clone)]
pub struct Workspace { root: PathBuf, #[cfg(unix)] identity:(u64,u64) }
#[derive(Clone, Serialize, Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry { pub path: String, pub size: u64 }
#[derive(Clone, Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WriteProposal { pub id: String, pub path: String, pub before: Option<String>, pub after: String, pub routine_eligible: bool }

fn protected(part: &str) -> bool {
    let s = part.to_ascii_lowercase();
    matches!(s.as_str(), ".git" | "node_modules" | "target" | "dist" | "build" | ".next" | ".venv" | "venv" | "__pycache__" | "vendor" | "credentials.json" | "secrets.json" | "id_rsa" | "id_ed25519" | "auth.json" | "service-account.json")
       || s.starts_with(".env") || s.starts_with(".ssh")
       || (s.starts_with('.') && !matches!(s.as_str(), ".gitignore" | ".editorconfig"))
       || s.ends_with(".pem") || s.ends_with(".key") || s.ends_with(".p12") || s.ends_with(".pfx") || s.ends_with(".kdbx")
}
pub fn validate_relative(path: &str) -> Result<PathBuf> {
    if path.is_empty() || path.len() > 1024 || path.contains('\\') || path.contains(':') || path.chars().any(char::is_control) {
        return Err("Use a plain relative project path".into());
    }
    let mut out = PathBuf::new();
    for p in path.split('/') {
        if p.is_empty() || p == "." || p == ".." || protected(p) || p.ends_with('.') || p.ends_with(' ') {
            return Err("Path contains a blocked component (hidden, sensitive, generated, or traversal)".into());
        }
        let stem = p.split('.').next().unwrap_or("").to_ascii_uppercase();
        if matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "COM1" | "COM2" | "COM3" | "COM4" | "COM5" | "COM6" | "COM7" | "COM8" | "COM9" | "LPT1" | "LPT2" | "LPT3" | "LPT4" | "LPT5" | "LPT6" | "LPT7" | "LPT8" | "LPT9") {
            return Err("Reserved file name".into());
        }
        out.push(p)
    }
    if out.components().any(|c| !matches!(c, Component::Normal(_))) {
        return Err("Path must be relative".into());
    }
    Ok(out)
}
fn file_is_safe(meta: &fs::Metadata) -> bool {
    #[cfg(unix)] { use std::os::unix::fs::MetadataExt; if meta.nlink() != 1 { return false; } }
    meta.is_file() && !meta.file_type().is_symlink()
}
fn safe_text(s: &str) -> bool {
    s.len() <= MAX_TEXT && !s.contains('\0') && !s.chars().any(|c| c.is_control() && !matches!(c,'\n'|'\r'|'\t'))
}
// A heuristic for the limited session grant, not an assertion that code is safe.
// Changes to build/dependency/configuration files and large reductions always ask.
pub fn is_routine_edit(path:&str,before:Option<&str>,after:&str)->bool{
    let p=path.to_ascii_lowercase();
    let Some(name)=p.rsplit('/').next() else{return false};
    if p.split('/').any(|part|matches!(part,"scripts"|"bin"|"config"|"configs"|"hooks")) ||
        name.contains("lock") || name.contains("config") || name.contains("credential") || name.contains("secret") ||
        matches!(name,"package.json"|"cargo.toml"|"makefile"|"dockerfile"|"docker-compose.yml"|"pyproject.toml"|"requirements.txt"|"composer.json"|"gemfile") {
        return false;
    }
    if ![".rs",".ts",".tsx",".js",".jsx",".html",".css",".scss",".md",".txt",".py",".php",".vue",".svelte"].iter().any(|ext|name.ends_with(ext)){return false;}
    !after.trim().is_empty() && before.is_none_or(|old|old.trim().is_empty() || after.len().saturating_mul(2)>=old.len())
}
impl Workspace {
    pub fn new(root: &Path) -> Result<Self> {
        if fs::symlink_metadata(root).map_err(err)?.file_type().is_symlink() { return Err("Select a real project directory, not a symlink".into()); }
        let root = root.canonicalize().map_err(err)?;
        if !root.is_dir() || root.parent().is_none() { return Err("Select a project folder, not the root directory".into()); }
        if ["HOME", "USERPROFILE"].iter().any(|key| std::env::var_os(key).and_then(|p| PathBuf::from(p).canonicalize().ok()).as_ref()==Some(&root)) {
            return Err("Select a specific project folder, not your whole home folder".into());
        }
        #[cfg(unix)] let identity={use std::os::unix::fs::MetadataExt;let meta=root.metadata().map_err(err)?;(meta.dev(),meta.ino())};
        Ok(Self{root,#[cfg(unix)] identity})
    }
    pub fn root(&self)->&Path { &self.root }
    pub fn verified_root(&self)->Result<PathBuf>{self.check_root()?;Ok(self.root.clone())}
    fn check_root(&self) -> Result<()> {
        if fs::symlink_metadata(&self.root).map_err(err)?.file_type().is_symlink() || !self.root.is_dir() || self.root.canonicalize().map_err(err)? != self.root {
            return Err("Project directory moved or was replaced; choose it again".into());
        }
        #[cfg(unix)]{use std::os::unix::fs::MetadataExt;let meta=self.root.metadata().map_err(err)?;if (meta.dev(),meta.ino())!=self.identity{return Err("Project directory was replaced; choose it again".into());}}
        Ok(())
    }
    fn checked(&self, path:&str, create_parents:bool)->Result<PathBuf>{
        self.check_root()?;
        let rel=validate_relative(path)?;
        let count=rel.components().count();
        let mut out=self.root.clone();
        let mut missing=false;
        for (i,c) in rel.components().enumerate() {
            out.push(c.as_os_str());
            let last=i+1==count;
            if missing && !create_parents { continue; }
            match fs::symlink_metadata(&out) {
                Ok(meta) => {
                    if meta.file_type().is_symlink() || (!last && !meta.is_dir()) || (last && !file_is_safe(&meta)) {
                        return Err("Symlink, hardlink, directory or other special file blocked".into());
                    }
                    if !out.canonicalize().map_err(err)?.starts_with(&self.root) { return Err("Path leaves project".into()); }
                }
                Err(e) if e.kind()==std::io::ErrorKind::NotFound=>{
                    if !last && create_parents {
                        fs::create_dir(&out).map_err(err)?;
                        let m=fs::symlink_metadata(&out).map_err(err)?;
                        if !m.is_dir() || m.file_type().is_symlink() || !out.canonicalize().map_err(err)?.starts_with(&self.root) { return Err("Unsafe new directory".into()); }
                    } else { missing=true; }
                }
                Err(e)=>return Err(err(e)),
            }
        }
        Ok(out)
    }
    pub fn read(&self,path:&str)->Result<Option<String>>{
        let file=self.checked(path,false)?;
        match fs::symlink_metadata(&file) {
            Ok(m) if !file_is_safe(&m) || m.len()>MAX_TEXT as u64 => return Err("File is not a supported text file or exceeds 512 KiB".into()),
            Ok(_)=>{},
            Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(None),
            Err(e)=>return Err(err(e))
        }
        let mut bytes=Vec::new();
        let mut options=fs::OpenOptions::new();options.read(true);
        #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;options.custom_flags(libc::O_NOFOLLOW|libc::O_NONBLOCK);}
        let handle=options.open(file).map_err(err)?;
        if !file_is_safe(&handle.metadata().map_err(err)?){return Err("File became unsafe".into());}
        handle.take((MAX_TEXT+1) as u64).read_to_end(&mut bytes).map_err(err)?;
        let text=String::from_utf8(bytes).map_err(|_|"Binary / non-UTF-8 file blocked".to_string())?;
        if !safe_text(&text) {return Err("Binary / oversized text file blocked".into());}
        Ok(Some(text))
    }
    pub fn list(&self)->Result<Vec<FileEntry>>{
        self.check_root()?;
        let mut out=Vec::new();
        let mut visited=0;
        self.walk(&self.root,0,&mut out,&mut visited)?;
        out.sort_by(|a,b|a.path.cmp(&b.path));Ok(out)
    }
    fn walk(&self,dir:&Path,depth:usize,out:&mut Vec<FileEntry>,visited:&mut usize)->Result<()>{
        if depth>8 || out.len()>=MAX_FILES || *visited>=MAX_SCAN_ENTRIES {return Ok(());}
        let iter=match fs::read_dir(dir){Ok(v)=>v,Err(e) if depth>0 && e.kind()==std::io::ErrorKind::PermissionDenied=>return Ok(()),Err(e)=>return Err(err(e))};
        for entry in iter {
            if out.len()>=MAX_FILES || *visited>=MAX_SCAN_ENTRIES {break;}
            *visited+=1;
            let e=entry.map_err(err)?;
            let name=e.file_name();let name=name.to_string_lossy();if protected(&name){continue;}
            let path=e.path();let meta=fs::symlink_metadata(&path).map_err(err)?;
            if meta.file_type().is_symlink(){continue;}
            let relative=path.strip_prefix(&self.root).map_err(err)?.to_string_lossy().replace('\\',"/");
            if validate_relative(&relative).is_err(){continue;}
            if meta.is_dir(){self.walk(&path,depth+1,out,visited)?;}
            else if file_is_safe(&meta)&&meta.len()<=MAX_TEXT as u64 {out.push(FileEntry{path:relative,size:meta.len()});}
        } Ok(())
    }
    // Python's standard static server does not filter hidden files or links.
    // Refuse the entire preview whenever the preflight cannot establish a small,
    // non-sensitive, link-free project. This cannot prevent later OS-side changes.
    pub fn preview_preflight(&self)->Result<()> {
        self.check_root()?;
        let mut visited=0usize;
        self.preview_walk(&self.root,0,&mut visited)
    }
    fn preview_walk(&self,dir:&Path,depth:usize,visited:&mut usize)->Result<()>{
        if depth>8{return Err("Preview refused: directory depth exceeds preflight limit".into());}
        for entry in fs::read_dir(dir).map_err(err)?{
            *visited+=1;if *visited>MAX_SCAN_ENTRIES{return Err("Preview refused: project too large to inspect".into());}
            let entry=entry.map_err(err)?;
            let name=entry.file_name();let name=name.to_str().ok_or("Non-UTF-8 path in preview directory")?;
            if protected(name) || name.starts_with('.') {return Err(format!("Preview refused: protected or hidden entry {name}. Use a separate non-sensitive static export folder."));}
            let path=entry.path();let meta=fs::symlink_metadata(&path).map_err(err)?;
            if meta.file_type().is_symlink(){return Err("Preview refused: symbolic link in project".into());}
            if meta.is_dir(){self.preview_walk(&path,depth+1,visited)?;}
            else if !file_is_safe(&meta){return Err("Preview refused: hardlink or special file in project".into());}
        }
        Ok(())
    }
    pub fn propose(&self,path:String,after:String)->Result<WriteProposal>{
        if !safe_text(&after){return Err("Draft is binary/oversized; text limit is 512 KiB".into());}
        let before=self.read(&path)?;
        if before.as_ref()==Some(&after){return Err("No changes".into());}
        let routine_eligible=is_routine_edit(&path,before.as_deref(),&after);
        Ok(WriteProposal{id:uuid::Uuid::new_v4().to_string(),path,before,after,routine_eligible})
    }
    pub fn apply(&self,proposal:&WriteProposal)->Result<()>{
        if self.read(&proposal.path)? != proposal.before {return Err("File changed since review; request a fresh proposal".into());}
        let target=self.checked(&proposal.path,true)?;
        let parent=target.parent().ok_or("Invalid file")?;
        if self.read(&proposal.path)? != proposal.before {return Err("File changed since review".into());}
        let mut tmp=NamedTempFile::new_in(parent).map_err(err)?;
        tmp.write_all(proposal.after.as_bytes()).map_err(err)?;
        tmp.as_file().sync_all().map_err(err)?;
        // New files may not replace a file appearing concurrently.
        if proposal.before.is_none(){tmp.persist_noclobber(&target).map_err(err)?;}
        else {
            let meta=fs::symlink_metadata(&target).map_err(err)?;
            if !file_is_safe(&meta){return Err("Existing path is no longer safe".into());}
            tmp.as_file().set_permissions(meta.permissions()).map_err(err)?;
            if self.read(&proposal.path)? != proposal.before {return Err("File changed during review".into());}
            tmp.persist(&target).map_err(err)?;
        }
        Ok(())
    }
}

#[derive(Clone, Serialize, Deserialize, Debug, PartialEq, Eq)]
#[serde(rename_all="snake_case")]
pub enum Operation { NpmInstall, NpmCi, NpmBuild, NpmTest, NpmLint, NpmDev, CargoCheck, CargoBuild, CargoTest, PythonTest, PythonPreview }
#[derive(Clone, Serialize, Debug)]
#[serde(rename_all="camelCase")]
pub struct CommandSpec {pub program:String,pub args:Vec<String>, pub cwd:String,pub warning:String, pub timeout_seconds:u64}
impl Operation{
    pub fn spec(&self,root:&Path)->CommandSpec{
        let (program,args,secs):(&str,&[&str],u64)=match self {
            Self::NpmInstall=>("npm",&["install","--ignore-scripts","--no-audit","--no-fund"],300),
            Self::NpmCi=>("npm",&["ci","--ignore-scripts","--no-audit","--no-fund"],300),
            Self::NpmBuild=>("npm",&["run","build"],180),
            Self::NpmTest=>("npm",&["test"],180),
            Self::NpmLint=>("npm",&["run","lint"],180),
            Self::NpmDev=>("npm",&["run","dev","--","--host","127.0.0.1"],900),
            Self::CargoCheck=>("cargo",&["check","--offline"],300),
            Self::CargoBuild=>("cargo",&["build","--offline"],300),
            Self::CargoTest=>("cargo",&["test","--offline"],300),
            Self::PythonTest=>("python3",&["-m","pytest"],180),
            Self::PythonPreview=>("python3",&["-I","-m","http.server","8765","--bind","127.0.0.1"],900),
        };
        let warning=if matches!(self,Self::NpmInstall|Self::NpmCi){
            "Downloads and changes dependencies in this project. npm lifecycle scripts are disabled. Registry and lockfile contents may be untrusted."
        }else if matches!(self,Self::PythonPreview){
            "Starts a local HTTP server only after a conservative preflight rejects hidden/protected paths, links and large trees. The server serves any subsequent changes too; use only a non-sensitive static export folder. Stop after previewing."
        }else{
            "Runs project-controlled code with your normal OS permissions. A command can access files or network beyond the workspace; this is not an OS sandbox. Inspect the project before approval."
        }.to_string();
        CommandSpec{program:program.into(),args:args.iter().map(|s|s.to_string()).collect(),cwd:root.display().to_string(),warning,timeout_seconds:secs}
    }
}
pub fn validate_preview_url(url:&str)->Result<String>{
    // Exact numeric loopback address, explicit numeric port, no userinfo/path trick.
    let rest=url.strip_prefix("http://127.0.0.1:").ok_or("Only http://127.0.0.1:<port>/ URLs are accepted")?;
    let (port,path)=rest.split_once('/').unwrap_or((rest,""));
    if port.is_empty() || !port.bytes().all(|x|x.is_ascii_digit()) || port.parse::<u16>().map_or(true,|p|p<1024) || path.contains('\\') || url.chars().any(|c|c.is_control()||c.is_whitespace()) {
        return Err("Invalid or privileged loopback URL".into());
    }
    Ok(url.to_string())
}

#[derive(Clone,Serialize,Debug)]
#[serde(rename_all="camelCase")]
pub struct ProcessSnapshot{pub id:String,pub status:String,pub stdout:String,pub stderr:String,pub exit_code:Option<i32>,pub truncated:bool}
#[derive(Clone)]
pub struct ProcessHandle{pub snapshot:Arc<Mutex<ProcessSnapshot>>, stop:Arc<std::sync::atomic::AtomicBool>, #[cfg(unix)] pid:u32}
impl ProcessHandle { pub fn request_stop(&self){
    let running=self.snapshot.lock().map(|s|s.status=="running").unwrap_or(false);
    if running {self.stop.store(true,std::sync::atomic::Ordering::Relaxed); #[cfg(unix)] unsafe{libc::kill(-(self.pid as i32),libc::SIGKILL);}}
}}
fn filtered_path(root:&Path)->Result<(PathBuf,Vec<PathBuf>)>{
    let raw=std::env::var_os("PATH").ok_or("PATH not set")?;
    let dirs=std::env::split_paths(&raw).filter_map(|p|p.canonicalize().ok()).filter(|p|p.is_absolute()&&p.is_dir()&&!p.starts_with(root)).collect::<Vec<_>>();
    if dirs.is_empty(){return Err("No trusted PATH entries outside the project".into());}
    let path=std::env::join_paths(&dirs).map_err(err)?;
    Ok((PathBuf::from(path),dirs))
}
#[cfg(unix)]
fn resolve_program(root:&Path,name:&str)->Result<(PathBuf,PathBuf)>{
    let (path,dirs)=filtered_path(root)?;
    for d in dirs {
        let candidate=d.join(name);
        if let Ok(p)=candidate.canonicalize(){
            if p.is_file()&&!p.starts_with(root){return Ok((p,path));}
        }
    }
    Err(format!("{} is not installed or outside the allowed PATH",name))
}
#[cfg(not(unix))]
fn resolve_program(_root:&Path,_name:&str)->Result<(PathBuf,PathBuf)>{
    Err("This initial native runner supports Linux/macOS only. Windows command execution is not enabled.".into())
}
fn append_output(s:&mut ProcessSnapshot,bytes:&[u8],stderr:bool){
    let target=if stderr{&mut s.stderr}else{&mut s.stdout};
    let left=MAX_OUTPUT.saturating_sub(target.len());
    let n=left.min(bytes.len());
    if n>0{
        let text=String::from_utf8_lossy(&bytes[..n]);
        let mut len=left.min(text.len());while !text.is_char_boundary(len){len-=1;}
        target.push_str(&text[..len]);if len<text.len(){s.truncated=true;}
    }
    if n<bytes.len(){s.truncated=true;}
}
fn read_output(mut reader:impl Read+Send+'static,snapshot:Arc<Mutex<ProcessSnapshot>>,stderr:bool)->thread::JoinHandle<()>{
    thread::spawn(move||{let mut buf=[0u8;4096];loop{match reader.read(&mut buf){Ok(n) if n>0=>{if let Ok(mut state)=snapshot.lock(){append_output(&mut state,&buf[..n],stderr);}},_=>break}}})
}
pub fn start_process(workspace:&Workspace,operation:Operation)->Result<ProcessHandle>{
    workspace.check_root()?;
    if operation==Operation::PythonPreview{workspace.preview_preflight()?;}
    let spec=operation.spec(workspace.root());
    let (exe,path)=resolve_program(workspace.root(),&spec.program)?;
    let mut cmd=Command::new(exe);
    cmd.args(&spec.args).current_dir(workspace.root()).env_clear().env("PATH",path).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    for key in ["HOME","USERPROFILE","LANG","LC_ALL","TMPDIR","TMP","TEMP","CARGO_HOME","RUSTUP_HOME","SystemRoot"]{
        if let Some(v)=std::env::var_os(key){cmd.env(key,v);}
    }
    #[cfg(unix)] {use std::os::unix::process::CommandExt;cmd.process_group(0);}
    let mut child=cmd.spawn().map_err(err)?;
    let id=uuid::Uuid::new_v4().to_string();
    let snapshot=Arc::new(Mutex::new(ProcessSnapshot{id,status:"running".into(),stdout:String::new(),stderr:String::new(),exit_code:None,truncated:false}));
    #[cfg(unix)] let pid=child.id();
    let readers=vec![child.stdout.take().map(|out|read_output(out,snapshot.clone(),false)),child.stderr.take().map(|out|read_output(out,snapshot.clone(),true))];
    let stop=Arc::new(std::sync::atomic::AtomicBool::new(false));let stop_worker=stop.clone();let snap=snapshot.clone();
    thread::spawn(move||{
        use std::sync::atomic::Ordering;
        let start=Instant::now();
        let (status,code)=loop{
            if stop_worker.load(Ordering::Relaxed)||start.elapsed()>Duration::from_secs(spec.timeout_seconds){
                #[cfg(unix)] {unsafe{libc::kill(-(child.id() as i32),libc::SIGKILL);}}
                let _=child.kill();let _=child.wait();
                break (if stop_worker.load(Ordering::Relaxed){"stopped"}else{"timed_out"},None)
            }
            match child.try_wait(){
                Ok(Some(s))=>{break (if s.success(){"completed"}else{"failed"},s.code());},
                Ok(None)=>thread::sleep(Duration::from_millis(100)),
                Err(_)=>{let _=child.kill();let _=child.wait();break ("failed",None)}
            }
        };
        #[cfg(unix)] unsafe{libc::kill(-(child.id() as i32),libc::SIGKILL);}
        let wait=Instant::now();
        for reader in readers.into_iter().flatten(){while !reader.is_finished()&&wait.elapsed()<Duration::from_secs(1){thread::sleep(Duration::from_millis(10));}if reader.is_finished(){let _=reader.join();}}
        if let Ok(mut s)=snap.lock(){s.status=status.into();s.exit_code=code;}
    });
    Ok(ProcessHandle{snapshot,stop,#[cfg(unix)] pid})
}

#[cfg(test)]
mod tests{
    use super::*;
    #[test] fn paths_block_escape_and_secrets(){
        for p in ["../x","/etc/passwd","a/../x","C:/test","a\\b",".env.local","a/.git/config","node_modules/foo","test.pem","foo//bar","CON","a/"]{assert!(validate_relative(p).is_err(),"{p}");}
        assert!(validate_relative("src/App.jsx").is_ok());
    }
    #[test] fn reviews_and_race(){
        let temp=tempfile::tempdir().unwrap();let w=Workspace::new(temp.path()).unwrap();
        let p=w.propose("nested/a.txt".into(),"hello".into()).unwrap();assert_eq!(p.before,None);assert!(!temp.path().join("nested").exists());w.apply(&p).unwrap();assert_eq!(w.read("nested/a.txt").unwrap().unwrap(),"hello");
        let edit=w.propose("nested/a.txt".into(),"new".into()).unwrap();fs::write(temp.path().join("nested/a.txt"),"changed").unwrap();assert!(w.apply(&edit).is_err());assert_eq!(w.read("nested/a.txt").unwrap().unwrap(),"changed");
        assert!(w.propose("x".into(),"a\0b".into()).is_err());
    }
    #[cfg(unix)]
    #[test] fn symlink_and_hardlink_rejected(){
        use std::os::unix::fs::symlink;let a=tempfile::tempdir().unwrap();let b=tempfile::tempdir().unwrap();let target=b.path().join("secret");fs::write(&target,"secret").unwrap();symlink(b.path(),a.path().join("escape")).unwrap();assert!(Workspace::new(a.path()).unwrap().read("escape/secret").is_err());fs::hard_link(&target,a.path().join("copy")).unwrap();assert!(Workspace::new(a.path()).unwrap().read("copy").is_err());
    }
    #[cfg(unix)]
    #[test] fn root_identity_replacement_is_denied(){
        let temp=tempfile::tempdir().unwrap();let p=temp.path().join("project");fs::create_dir(&p).unwrap();let w=Workspace::new(&p).unwrap();fs::rename(&p,temp.path().join("original")).unwrap();fs::create_dir(&p).unwrap();assert!(w.list().is_err());
    }
    #[test] fn command_is_finite_and_preview_local(){
        let x=Operation::NpmInstall.spec(Path::new("/project"));assert_eq!(x.program,"npm");assert!(x.args.contains(&"--ignore-scripts".into()));assert!(serde_json::from_str::<Operation>("\"sh\"").is_err());
        assert!(validate_preview_url("http://127.0.0.1:8765/").is_ok());
        for x in ["https://example.org","http://localhost:8080","http://127.0.0.1:80/","http://127.0.0.1:8080@evil.org/","http://127.0.0.1:8080/\\evil","file:///etc/passwd"]{assert!(validate_preview_url(x).is_err());}
    }
    #[test] fn routine_grant_conservative(){
        assert!(is_routine_edit("src/app.ts",Some("const x=1;"),"const x=2;"));
        assert!(is_routine_edit("src/new.ts",None,"export const X=2;"));
        assert!(!is_routine_edit("package.json",None,"{}"));
        assert!(!is_routine_edit("src/a.ts",Some("abcdefghijk"),"x"));
        assert!(!is_routine_edit("build.config.js",None,"x"));
        assert!(!is_routine_edit("src/a.ts",Some("one"),""));
    }
    #[cfg(unix)]
    #[test] fn safe_fixture_command_returns_output(){
        let temp=tempfile::tempdir().unwrap();
        let workspace=Workspace::new(temp.path()).unwrap();
        if resolve_program(workspace.root(),"npm").is_err(){eprintln!("npm unavailable; skip fixture");return;}
        fs::write(temp.path().join("package.json"),r#"{ "name":"approved-test-fixture","version":"1.0.0","scripts":{"test":"node test.cjs"} }"#).unwrap();
        fs::write(temp.path().join("test.cjs"),"console.log('APPROVED_FIXTURE_OK');").unwrap();
        let process=start_process(&workspace,Operation::NpmTest).unwrap();
        let deadline=Instant::now()+Duration::from_secs(15);
        loop{
            let s=process.snapshot.lock().unwrap().clone();
            if s.status!="running"{assert_eq!(s.status,"completed","{}",s.stderr);assert_eq!(s.exit_code,Some(0));assert!(s.stdout.contains("APPROVED_FIXTURE_OK"),"{}",s.stdout);break;}
            if Instant::now()>deadline{process.request_stop();panic!("fixture timed out");}
            thread::sleep(Duration::from_millis(100));
        }
    }
    #[test] fn preview_preflight_denies_private_workspace(){
        let tmp=tempfile::tempdir().unwrap();let root=Workspace::new(tmp.path()).unwrap();
        fs::write(tmp.path().join("index.html"),"<h1>test</h1>").unwrap();assert!(root.preview_preflight().is_ok());
        fs::write(tmp.path().join(".env"),"SECRET=fixture").unwrap();assert!(root.preview_preflight().is_err());
        fs::remove_file(tmp.path().join(".env")).unwrap();
        fs::create_dir(tmp.path().join(".git")).unwrap();assert!(root.preview_preflight().is_err());
    }
    #[test] fn output_cap(){let mut s=ProcessSnapshot{id:"x".into(),status:"running".into(),stdout:String::new(),stderr:String::new(),exit_code:None,truncated:false};append_output(&mut s,&vec![b'a';MAX_OUTPUT+1],false);assert_eq!(s.stdout.len(),MAX_OUTPUT);assert!(s.truncated);}
}

pub mod memory;

pub mod system_tasks;
