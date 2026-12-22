use serde::{Deserialize,Serialize};
use std::{fs,io::{Read,Write},path::{Path,PathBuf}};
type R<T>=Result<T,String>;
const LIMIT:usize=4*1024*1024;
#[derive(Clone,Debug,Serialize,Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct MemoryEntry {pub id:String,pub project:String,pub notes:String,pub transcript:String,pub updated_at:u64}
#[derive(Deserialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct MemoryDraft {pub project:String,pub notes:String,pub transcript:String}
pub struct MemoryVault {dir:PathBuf}
fn err(e:impl std::fmt::Display)->String{e.to_string()}
fn verify(path:&Path,dir:bool)->R<()> {
 let m=fs::symlink_metadata(path).map_err(err)?;
 if m.file_type().is_symlink()||if dir{!m.is_dir()}else{!m.is_file()}{return Err("Unsafe memory storage path".into())}
 #[cfg(unix)] {use std::os::unix::fs::MetadataExt; if m.uid()!=unsafe{libc::geteuid()}||(!dir&&m.nlink()!=1){return Err("Memory must be privately owned".into())} if m.mode()&0o077!=0{return Err("Memory path permissions must be private".into())}}
 Ok(())
}
impl MemoryVault {
 pub fn new(dir:PathBuf)->Self{Self{dir}}
 fn file(&self)->PathBuf{self.dir.join("project-memory.json")}
 fn prepare(&self)->R<()>{
  if !self.dir.exists(){let parent=self.dir.parent().ok_or("Memory directory has no parent")?;fs::create_dir_all(parent).map_err(err)?;let mut b=fs::DirBuilder::new();#[cfg(unix)]{use std::os::unix::fs::DirBuilderExt;b.mode(0o700);}b.create(&self.dir).map_err(err)?;}
  verify(&self.dir,true)
 }
 pub fn list(&self)->R<Vec<MemoryEntry>>{
  if !self.dir.exists(){return Ok(vec![])}verify(&self.dir,true)?;
  let p=self.file();match fs::symlink_metadata(&p){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(vec![]),Err(e)=>return Err(err(e)),_=>()}
  verify(&p,false)?;
  let mut opts=fs::OpenOptions::new();opts.read(true);
  #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;opts.custom_flags(libc::O_NOFOLLOW);}
  let mut raw=vec![];opts.open(p).map_err(err)?.take((LIMIT+1) as u64).read_to_end(&mut raw).map_err(err)?;
  if raw.len()>LIMIT{return Err("Memory store exceeds size limit".into())}
  serde_json::from_slice(&raw).map_err(err)
 }
 fn save(&self,entries:&[MemoryEntry])->R<()>{
  self.prepare()?;let p=self.file();if fs::symlink_metadata(&p).is_ok(){verify(&p,false)?;}
  let raw=serde_json::to_vec(entries).map_err(err)?;
  if raw.len()>LIMIT||entries.len()>100{return Err("Memory full: remove or shorten old records".into())}
  let mut f=tempfile::NamedTempFile::new_in(&self.dir).map_err(err)?;f.write_all(&raw).map_err(err)?;f.as_file().sync_all().map_err(err)?;f.persist(p).map_err(err)?;Ok(())
 }
 pub fn put(&self,d:MemoryDraft)->R<Vec<MemoryEntry>>{
  if d.project.trim().is_empty()||d.project.len()>120||d.notes.len()>16*1024||d.transcript.len()>64*1024{return Err("Memory fields exceed limits or project name is missing".into())}
  let mut v=self.list()?;v.insert(0,MemoryEntry{id:uuid::Uuid::new_v4().to_string(),project:d.project.trim().into(),notes:d.notes,transcript:d.transcript,updated_at:std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs()});self.save(&v)?;Ok(v)
 }
 pub fn delete(&self,id:Option<&str>)->R<Vec<MemoryEntry>>{let mut v=self.list()?;if let Some(id)=id{v.retain(|e|e.id!=id)}else{v.clear()}self.save(&v)?;Ok(v)}
 pub fn export(&self,path:&Path)->R<()>{
  let v=self.list()?;let mut opts=fs::OpenOptions::new();opts.write(true).create_new(true);
  #[cfg(unix)] {use std::os::unix::fs::OpenOptionsExt;opts.mode(0o600).custom_flags(libc::O_NOFOLLOW);}
  let mut f=opts.open(path).map_err(err)?;f.write_all(&serde_json::to_vec_pretty(&v).map_err(err)?).map_err(err)
 }
}
#[cfg(test)] mod tests{
 use super::*;
 #[test]fn persistence_and_removal(){let t=tempfile::tempdir().unwrap();let d=t.path().join("private");let v=MemoryVault::new(d.clone());let r=v.put(MemoryDraft{project:"Forex AI".into(),notes:"decision".into(),transcript:"chat".into()}).unwrap();assert_eq!(MemoryVault::new(d).list().unwrap()[0].notes,"decision");assert!(v.delete(Some(&r[0].id)).unwrap().is_empty());}
 #[cfg(unix)]#[test]fn refuse_symlink(){let t=tempfile::tempdir().unwrap();let d=t.path().join("private");std::os::unix::fs::symlink(t.path(),&d).unwrap();assert!(MemoryVault::new(d).list().is_err());}
}

// Conversation records are separate from manually curated project memories.
#[derive(Clone,Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct HistoryProject {pub name:String,pub root:String,#[serde(default)] pub pinned:bool,#[serde(default)] pub folders:Vec<String>}
#[derive(Clone,Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct HistoryMessage {pub role:String,pub content:String,pub provider:Option<String>,pub model:Option<String>,pub error:Option<bool>,#[serde(default)] pub local_only:bool}
#[derive(Clone,Debug,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct HistoryThread {pub id:u64,pub title:String,pub root:Option<String>,pub messages:Vec<HistoryMessage>,#[serde(default)] pub archived:bool,#[serde(default)] pub pinned:bool,#[serde(default)] pub locked:bool}
#[derive(Clone,Debug,Default,Deserialize,Serialize)]
#[serde(rename_all="camelCase",deny_unknown_fields)]
pub struct ConversationHistory {pub projects:Vec<HistoryProject>,pub threads:Vec<HistoryThread>}
const HISTORY_LIMIT:usize=12*1024*1024;
impl ConversationHistory{
 fn validate(&self)->R<()>{
  if self.projects.len()>150||self.threads.len()>151{return Err("Too many conversation records".into())}
  for p in &self.projects{if p.name.trim().is_empty()||p.name.len()>400||p.root.len()>4096||!Path::new(&p.root).is_absolute()||p.folders.len()>12||p.folders.iter().any(|f|f.len()>4096||!Path::new(f).is_absolute()){return Err("Invalid project metadata".into())}}
  for t in &self.threads{
   if t.title.len()>400||t.messages.len()>60||t.root.as_ref().is_some_and(|r|!self.projects.iter().any(|p|p.root==*r||p.folders.contains(r))){return Err("Invalid conversation metadata".into())}
   for m in &t.messages{if !matches!(m.role.as_str(),"user"|"assistant")||m.content.len()>32768||m.model.as_ref().is_some_and(|v|v.len()>512)||m.provider.as_ref().is_some_and(|v|!matches!(v.as_str(),"ollama"|"lm_studio"|"openai"|"anthropic"|"deepseek")){return Err("Invalid conversation message".into())}}
  }
  Ok(())
 }
}
impl MemoryVault{
 pub fn history(&self)->R<ConversationHistory>{
  if !self.dir.exists(){return Ok(ConversationHistory::default())}verify(&self.dir,true)?;
  let p=self.dir.join("conversation-history.json");
  match fs::symlink_metadata(&p){Err(e) if e.kind()==std::io::ErrorKind::NotFound=>return Ok(ConversationHistory::default()),Err(e)=>return Err(err(e)),_=>()}
  verify(&p,false)?;
  let mut opts=fs::OpenOptions::new();opts.read(true);
  #[cfg(unix)]{use std::os::unix::fs::OpenOptionsExt;opts.custom_flags(libc::O_NOFOLLOW);}
  let mut raw=vec![];opts.open(p).map_err(err)?.take((HISTORY_LIMIT+1) as u64).read_to_end(&mut raw).map_err(err)?;
  if raw.len()>HISTORY_LIMIT{return Err("Conversation history exceeds storage limit".into())}
  let data:ConversationHistory=serde_json::from_slice(&raw).map_err(err)?;data.validate()?;Ok(data)
 }
 pub fn save_history(&self,data:&ConversationHistory)->R<()>{
  data.validate()?;self.prepare()?;let p=self.dir.join("conversation-history.json");
  if fs::symlink_metadata(&p).is_ok(){verify(&p,false)?;}
  let raw=serde_json::to_vec(data).map_err(err)?;if raw.len()>HISTORY_LIMIT{return Err("Conversation history exceeds storage limit".into())}
  let mut f=tempfile::NamedTempFile::new_in(&self.dir).map_err(err)?;f.write_all(&raw).map_err(err)?;f.as_file().sync_all().map_err(err)?;f.persist(p).map_err(err)?;Ok(())
 }
}
#[cfg(test)]mod history_tests{
 use super::*;
 #[test]fn history_round_trip_private_and_no_attachment_fields(){
  let t=tempfile::tempdir().unwrap();let d=t.path().join("private");let vault=MemoryVault::new(d.clone());
  let h=ConversationHistory{projects:vec![HistoryProject{name:"Project".into(),root:d.to_string_lossy().into(),pinned:false,folders:vec![]}],threads:vec![HistoryThread{id:1,title:"Test".into(),root:Some(d.to_string_lossy().into()),archived:false,pinned:false,locked:false,messages:vec![HistoryMessage{role:"user".into(),content:"hello".into(),provider:None,model:None,error:None,local_only:false}]}]};
  vault.save_history(&h).unwrap();assert_eq!(MemoryVault::new(d).history().unwrap().threads[0].messages[0].content,"hello");
  assert!(serde_json::from_str::<HistoryMessage>(r#"{"role":"user","content":"a","provider":null,"model":null,"error":null,"attachment":"secret"}"#).is_err());
  assert!(vault.save_history(&ConversationHistory::default()).is_ok());assert!(vault.history().unwrap().threads.is_empty());
 }
}
