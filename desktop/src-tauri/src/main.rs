#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use ai_chat_desktop::{Workspace, WriteProposal, FileEntry, Operation, CommandSpec, ProcessHandle, ProcessSnapshot, start_process, validate_preview_url};
use serde::Serialize;
use ai_chat_desktop::providers::{Provider,ProviderStore,Message,validate_messages,MAX_OUTPUT_TOKENS,http as provider_http};
use std::{collections::HashMap, sync::Mutex, time::{Duration, Instant}};
use tauri::{AppHandle, Manager, State, WebviewWindow};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};
use tauri_plugin_opener::OpenerExt;

type R<T>=Result<T,String>;
fn error(e:impl std::fmt::Display)->String{e.to_string()}
#[derive(Serialize,Clone)]
#[serde(rename_all="camelCase")]
struct Audit{action:String,detail:String,outcome:String,at:u64}
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct Rollback{ id:String,path:String }
#[derive(Serialize)]
#[serde(rename_all="camelCase")]
struct Scene{root:Option<String>,files:Vec<FileEntry>,routine_session:bool,seconds_remaining:u64,audit:Vec<Audit>,rollbacks:Vec<Rollback>}
#[derive(Default)]
struct Session{workspace:Option<Workspace>,pending:HashMap<String,WriteProposal>,processes:HashMap<String,ProcessHandle>,routine_until:Option<Instant>,audit:Vec<Audit>,journal:Vec<WriteProposal>}
type Shared=Mutex<Session>;
type PendingFolder=Mutex<Option<std::path::PathBuf>>;
impl Session {
    fn workspace(&self)->R<&Workspace>{self.workspace.as_ref().ok_or("Choose a project folder first".into())}
    fn routine(&self)->bool{self.routine_until.is_some_and(|until|Instant::now()<until)}
    fn scene(&self)->R<Scene>{Ok(Scene{
        root:self.workspace.as_ref().map(|w|w.root().display().to_string()),
        files:if let Some(w)=self.workspace.as_ref(){w.list()?}else{vec![]},
        routine_session:self.routine(),
        seconds_remaining:self.routine_until.map_or(0,|until|until.saturating_duration_since(Instant::now()).as_secs()),
        audit:self.audit.clone(),rollbacks:self.journal.iter().rev().filter(|p|p.before.is_some()).map(|p|Rollback{id:p.id.clone(),path:p.path.clone()}).collect()
    })}
    fn record(&mut self,action:&str,detail:String,outcome:&str){
        self.audit.push(Audit{action:action.into(),detail,outcome:outcome.into(),at:std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_secs()});
        if self.audit.len()>200{self.audit.remove(0);}
    }
    fn running(&self)->bool {self.processes.values().any(|p|p.snapshot.lock().map(|s|s.status=="running").unwrap_or(true))}
}
fn guard(window:&WebviewWindow)->R<()>{
    if window.label()=="main"{Ok(())}else{Err("Unavailable to this window".into())}
}
fn confirm(app:&AppHandle,title:&str,message:String,accept:&str)->bool{
    app.dialog().message(message).title(title).kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom(accept.into(),"Cancel".into())).blocking_show()
}
async fn background<T:Send+'static>(f:impl FnOnce()->R<T>+Send+'static)->R<T>{
    tauri::async_runtime::spawn_blocking(f).await.map_err(error)?
}
#[tauri::command]
async fn pick_workspace_folder(window:WebviewWindow,app:AppHandle)->R<String>{
 guard(&window)?;background(move||{
 let Some(p)=app.dialog().file().set_title("Select source folder").blocking_pick_folder() else{return Err("Folder selection cancelled".into())};
 let p=p.into_path().map_err(error)?;let w=Workspace::new(&p)?;
 let root=w.root().to_path_buf();let display=root.display().to_string();
 *app.state::<PendingFolder>().try_lock().map_err(error)?=Some(root);Ok(display)
 }).await
}
#[tauri::command]
async fn choose_workspace(window:WebviewWindow,app:AppHandle,expected_root:Option<String>,use_selected_folder:Option<bool>)->R<Scene>{
    guard(&window)?;
    background(move||{
        let state=app.state::<Shared>();let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;
        if s.running(){return Err("Stop running tasks before switching project".into());}
        let path=if use_selected_folder.unwrap_or(false){app.state::<PendingFolder>().try_lock().map_err(error)?.take().ok_or("No source folder selected")?}else{
            let mut dialog=app.dialog().file().set_title("Choose your project folder");
            if let Some(expected)=expected_root.as_ref(){dialog=dialog.set_directory(expected);}
            let Some(path)=dialog.blocking_pick_folder() else{return Err("Folder selection cancelled".into())};
            path.into_path().map_err(error)?
        };
        let workspace=Workspace::new(&path)?;
        let chosen=workspace.root().display().to_string();
        if expected_root.as_ref().is_some_and(|expected|expected!=&chosen){return Err("Select the original project folder. No workspace was changed.".into());}
        if !confirm(&app,"Grant access to this working folder?",format!("StoneContext AI can read eligible text files in this selected folder. Writes, commands, and cloud transfers have separate approvals. No access to other folders is granted.\n\n{chosen}"),"Grant folder access"){return Err("Folder access declined".into());}
        s.workspace=Some(workspace);s.pending.clear();s.processes.clear();s.routine_until=None;s.audit.clear();s.journal.clear();
        s.record("workspace",path.display().to_string(),"selected");
        s.scene()
    }).await
}
#[tauri::command]
async fn open_workspace_folder(window:WebviewWindow,app:AppHandle)->R<()>{
 guard(&window)?;background(move||{
 let state=app.state::<Shared>();let s=state.try_lock().map_err(error)?;let path=s.workspace()?.verified_root()?;
 if !confirm(&app,"Open project folder?",format!("Open this selected working folder in your file manager?\n{}",path.display()),"Open folder"){return Err("Cancelled".into());}
 let path=s.workspace()?.verified_root()?;app.opener().open_path(path.to_string_lossy().into_owned(),None::<&str>).map_err(error)
 }).await
}
#[tauri::command]
fn close_workspace(window:WebviewWindow,state:State<'_,Shared>)->R<Scene>{
 guard(&window)?;let mut s=state.try_lock().map_err(|_|"Workspace is busy".to_string())?;
 if s.running(){return Err("Stop running tasks before leaving the workspace".into());}
 *s=Session::default();s.scene()
}
#[tauri::command]
fn workspace_scene(window:WebviewWindow,state:State<'_,Shared>)->R<Scene>{guard(&window)?;state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?.scene()}
#[tauri::command]
async fn set_routine_session(window:WebviewWindow,app:AppHandle,enabled:bool)->R<Scene>{
    guard(&window)?;
    background(move||{
        let state=app.state::<Shared>();let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;
        let root=s.workspace()?.root().display().to_string();
        if enabled {
            let accepted=confirm(&app,"Enable scoped session permission?",format!("For 30 minutes only, allow bounded source/document edits and creation, plus ordinary workspace build/test/check/lint tasks without another native prompt. Existing text is retained in the in-memory rollback history. Significant truncation, build/configuration and dependency files, installs, servers and browser preview still require separate approval. This is not OS sandboxing; project scripts can access your system with your permissions.\n\nWorkspace: {root}"),"Enable for 30 minutes");
            if !accepted{s.record("session",root,"declined");return s.scene()}
            s.routine_until=Some(Instant::now()+Duration::from_secs(1800));s.record("session",root,"enabled for 30 minutes");
        }else{s.routine_until=None;s.record("session",root,"revoked");}
        s.scene()
    }).await
}
#[tauri::command]
fn read_file(window:WebviewWindow,state:State<'_,Shared>,path:String)->R<String>{
    guard(&window)?;state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?.workspace()?.read(&path)?.ok_or("File not found".into())
}
#[tauri::command]
fn propose_write(window:WebviewWindow,state:State<'_,Shared>,path:String,content:String)->R<WriteProposal>{
    guard(&window)?;let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;
    if s.pending.len()>=32{return Err("Review or dismiss existing proposals before creating more".into());}
    let p=s.workspace()?.propose(path,content)?;
    s.pending.insert(p.id.clone(),p.clone());Ok(p)
}
#[tauri::command]
fn dismiss_write(window:WebviewWindow,state:State<'_,Shared>,id:String)->R<()>{
    guard(&window)?;if let Some(p)=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?.pending.remove(&id){let _=p;}Ok(())
}
#[tauri::command]
async fn approve_write(window:WebviewWindow,app:AppHandle,id:String,session_only:Option<bool>)->R<Scene>{
    guard(&window)?;
    background(move||{
        let state=app.state::<Shared>();let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;
        let p=s.pending.get(&id).cloned().ok_or("Proposal expired; request it again")?;
        let root=s.workspace()?.root().display().to_string();
        let session_allowed=s.routine()&&p.routine_eligible;
        if session_only.unwrap_or(false)&&!session_allowed{return Err("Outside active routine session grant; review and approve separately".into());}
        if !session_allowed {
            let accepted=confirm(&app,"Approve this reviewed file change?",format!("Project: {root}\nFile: {}\n{} → {} bytes\n\nReview the full before/after contents in the app first. Only this specific draft will be written.",p.path,p.before.as_ref().map_or(0,|v|v.len()),p.after.len()),"Apply reviewed change");
            if !accepted{s.record("write",p.path.clone(),"declined");return Err("File approval cancelled".into());}
        }
        match s.workspace()?.apply(&p){
            Ok(())=>{s.pending.remove(&id);if p.before.is_some(){s.journal.push(p.clone());if s.journal.len()>32{s.journal.remove(0);}}s.record("write",p.path,if session_allowed{"applied under session permission"}else{"applied after confirmation"});s.scene()},
            Err(e)=>{s.pending.remove(&id);s.record("write",p.path,"failed");Err(e)}
        }
    }).await
}
#[tauri::command]
async fn restore_edit(window:WebviewWindow,app:AppHandle,id:String)->R<Scene>{
    guard(&window)?;
    background(move||{
        let state=app.state::<Shared>();let mut s=state.try_lock().map_err(|_|"Workspace is busy".to_string())?;
        let entry=s.journal.iter().find(|p|p.id==id).cloned().ok_or("Rollback record is no longer available")?;
        let previous=entry.before.ok_or("Automatic deletion of newly created files is not supported")?;
        if s.workspace()?.read(&entry.path)?.as_deref()!=Some(&entry.after){return Err("File has changed since this edit; restore would overwrite later work".into());}
        let restore=s.workspace()?.propose(entry.path.clone(),previous)?;
        if !confirm(&app,"Restore previous file contents?",format!("Workspace: {}
File: {}
Restore {} bytes from the selected session rollback record. Current contents must still match the original applied edit.",s.workspace()?.root().display(),entry.path,restore.after.len()),"Restore previous text"){
            return Err("Restore cancelled".into());
        }
        s.workspace()?.apply(&restore)?;
        s.journal.retain(|p|p.id!=id);
        s.record("restore",entry.path,"restored after confirmation");s.scene()
    }).await
}
#[tauri::command]
fn command_spec(window:WebviewWindow,state:State<'_,Shared>,operation:Operation)->R<CommandSpec>{
    guard(&window)?;Ok(operation.spec(state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?.workspace()?.root()))
}
fn routine_command(op:&Operation)->bool{
    matches!(op,Operation::NpmBuild|Operation::NpmTest|Operation::NpmLint|Operation::CargoCheck|Operation::CargoBuild|Operation::CargoTest|Operation::PythonTest)
}
#[tauri::command]
async fn run_command(window:WebviewWindow,app:AppHandle,operation:Operation,session_only:Option<bool>)->R<ProcessSnapshot>{
    guard(&window)?;
    background(move||{
        let state=app.state::<Shared>();let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;
        if s.running(){return Err("Only one approved process can be active. Stop or wait first.".into());}
        if s.processes.len()>=20{s.processes.retain(|_,p|p.snapshot.lock().map(|v|v.status=="running").unwrap_or(false));}
        let spec=operation.spec(s.workspace()?.root());
        let detail=format!("{} {}",spec.program,spec.args.join(" "));
        let allowed=s.routine()&&routine_command(&operation);
        if session_only.unwrap_or(false)&&!allowed{return Err("Active routine session required; review separately".into());}
        if !allowed&&!confirm(&app,"Approve local command?",format!("{}\n\nWorking directory: {}\nMaximum duration: {} seconds.\n\n{}",detail,spec.cwd,spec.timeout_seconds,spec.warning),"Run exact command"){
            s.record("command",detail,"declined");return Err("Command approval cancelled".into());
        }
        match start_process(s.workspace()?,operation){
            Ok(handle)=>{
                let snapshot=handle.snapshot.lock().map_err(error)?.clone();
                s.processes.insert(snapshot.id.clone(),handle);s.record("command",detail,if allowed{"started under session permission"}else{"started after confirmation"});Ok(snapshot)
            }
            Err(e)=>{s.record("command",detail,"failed to start");Err(e)}
        }
    }).await
}
#[tauri::command]
fn process_status(window:WebviewWindow,state:State<'_,Shared>,id:String)->R<ProcessSnapshot>{
    guard(&window)?;let s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;let p=s.processes.get(&id).ok_or("Unknown process")?;let snapshot=p.snapshot.lock().map_err(error)?.clone();Ok(snapshot)
}
#[tauri::command]
fn stop_process(window:WebviewWindow,state:State<'_,Shared>,id:String)->R<()>{
    guard(&window)?;let mut s=state.try_lock().map_err(|_|"Workspace is busy; finish the approval dialog first".to_string())?;let p=s.processes.get(&id).ok_or("Unknown process")?;p.request_stop();s.record("command",id,"stop requested");Ok(())
}
#[tauri::command]
async fn preview_url(window:WebviewWindow,app:AppHandle,url:String,integrated:Option<bool>)->R<()>{
    guard(&window)?;
    background(move||{
        let safe=validate_preview_url(&url)?;
        if !confirm(&app,"Open local preview?",format!("Open trusted localhost website preview?\n{safe}\n\nOnly open a server you started and trust."),"Open browser"){return Err("Preview cancelled".into());}
        if integrated.unwrap_or(false){
            let parsed:tauri::Url=safe.parse().map_err(error)?;
            let origin=parsed.origin(); let label=format!("preview-{}",uuid::Uuid::new_v4().simple());
            tauri::WebviewWindowBuilder::new(&app,label,tauri::WebviewUrl::External(parsed))
                .title("StoneContext AI — Local preview").inner_size(1000.0,720.0)
                .on_navigation(move|url|url.origin()==origin)
                .on_new_window(|_,_|tauri::webview::NewWindowResponse::Deny)
                .build().map_err(error)?;
            Ok(())
        }else{app.opener().open_url(safe,None::<&str>).map_err(error)}
    }).await
}

type ProviderShared=Mutex<ProviderStore>;
#[tauri::command]
fn provider_key_status(window:WebviewWindow,state:State<'_,ProviderShared>,provider:Provider)->R<bool>{
    guard(&window)?;Ok(state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.has_key(provider))
}
#[tauri::command]
fn set_provider_key(window:WebviewWindow,state:State<'_,ProviderShared>,provider:Provider,key:Option<String>)->R<()>{
    guard(&window)?;state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.update_key(provider,key)
}
fn model_catalog(state:&ProviderShared,provider:Provider,force:bool)->R<Vec<String>>{
    let (key,revision,cached)={
        let s=state.try_lock().map_err(|_|"Provider settings are busy".to_string())?;
        let (key,revision)=s.credentials(provider)?;(key,revision,if force{None}else{s.cached(provider)})
    };
    if let Some(models)=cached{return Ok(models);}
    let models=match provider_http::discover(provider,key.as_deref()){
        Ok(models)=>models,
        Err(e)=>{if let Ok(mut s)=state.try_lock(){s.invalidate(provider,revision);}return Err(e);}
    };
    state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.set_catalog(provider,revision,models.clone())?;
    Ok(models)
}
#[tauri::command]
async fn provider_models(window:WebviewWindow,app:AppHandle,provider:Provider)->R<Vec<String>>{
    guard(&window)?;background(move||{let state=app.state::<ProviderShared>();model_catalog(&state,provider,true)}).await
}
#[tauri::command]
async fn provider_chat(window:WebviewWindow,app:AppHandle,provider:Provider,model:String,messages:Vec<Message>,structured:bool)->R<String>{
    guard(&window)?;validate_messages(&messages)?;
    background(move||{
        let state=app.state::<ProviderShared>();
        let (key,revision)=state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.credentials(provider)?;
        let models=model_catalog(&state,provider,false)?;
        if !models.contains(&model){return Err(format!("Selected exact model is no longer listed by {}. Refresh models.",provider.name()));}
        if !state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.revision_matches(provider,revision){return Err("Provider settings changed; retry".into());}
        if provider.cloud(){
            let bytes=messages.iter().map(|m|m.content.len()).sum::<usize>();
            if !confirm(&app,"Approve cloud AI request?",format!("Send {} text messages ({} bytes) to {} using model {}? The request can include your current prompt, conversation history, selected saved project memory, selected file text, build output and workspace filenames in build mode. The external provider processes this data under its own privacy terms, and your API account may incur charges (up to {} output tokens per request). Local workspace command permissions do not authorize this transfer.\n\nEndpoint: {}",messages.len(),bytes,provider.name(),model,MAX_OUTPUT_TOKENS,provider.chat_url()),"Send to provider"){
                return Err("Cloud request cancelled. No chat data was sent.".into());
            }
        }
        if !state.try_lock().map_err(|_|"Provider settings are busy".to_string())?.revision_matches(provider,revision){return Err("Provider settings changed; retry".into());}
        let response=provider_http::send(provider,key.as_deref(),&model,&messages,structured);
        if response.is_err(){if let Ok(mut s)=state.try_lock(){s.invalidate(provider,revision);}}
        response
    }).await
}
type MemoryShared=Mutex<ai_chat_desktop::memory::MemoryVault>;
#[tauri::command]
fn memory_list(window:WebviewWindow,state:State<'_,MemoryShared>)->R<Vec<ai_chat_desktop::memory::MemoryEntry>>{guard(&window)?;state.try_lock().map_err(error)?.list()}
#[tauri::command]
fn memory_save(window:WebviewWindow,state:State<'_,MemoryShared>,draft:ai_chat_desktop::memory::MemoryDraft)->R<Vec<ai_chat_desktop::memory::MemoryEntry>>{guard(&window)?;state.try_lock().map_err(error)?.put(draft)}
#[tauri::command]
async fn memory_delete(window:WebviewWindow,app:AppHandle,id:Option<String>)->R<Vec<ai_chat_desktop::memory::MemoryEntry>>{guard(&window)?;background(move||{if !confirm(&app,"Remove local memory?",if id.is_some(){"Remove this saved record?".into()}else{"Clear all saved project memories?".into()},"Remove"){return Err("Cancelled".into());}app.state::<MemoryShared>().try_lock().map_err(error)?.delete(id.as_deref())}).await}
#[tauri::command]
async fn memory_export(window:WebviewWindow,app:AppHandle)->R<()>{guard(&window)?;background(move||{let p=app.dialog().file().set_file_name("stonecontext-memory.json").add_filter("JSON",&["json"]).blocking_save_file().ok_or("Export cancelled")?.into_path().map_err(error)?;app.state::<MemoryShared>().try_lock().map_err(error)?.export(&p)}).await}

#[tauri::command]
fn conversation_history(window:WebviewWindow,state:State<'_,MemoryShared>)->R<ai_chat_desktop::memory::ConversationHistory>{guard(&window)?;state.try_lock().map_err(error)?.history()}
#[tauri::command]
fn save_conversation_history(window:WebviewWindow,state:State<'_,MemoryShared>,data:ai_chat_desktop::memory::ConversationHistory)->R<()>{guard(&window)?;state.try_lock().map_err(error)?.save_history(&data)}
#[tauri::command]
async fn clear_conversation_history(window:WebviewWindow,app:AppHandle)->R<()>{guard(&window)?;background(move||{if !confirm(&app,"Clear conversation history?","Remove local projects and conversation history. Project files and saved project memories are not affected.".into(),"Clear history"){return Err("Cancelled".into());}app.state::<MemoryShared>().try_lock().map_err(error)?.save_history(&ai_chat_desktop::memory::ConversationHistory::default())}).await}
fn main(){
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::Builder::new().open_js_links_on_click(false).build())
        .manage(Shared::default())
        .manage(PendingFolder::default())
        .setup(|app|{let p=app.path().app_data_dir()?.join("private-memory");app.manage(Mutex::new(ai_chat_desktop::memory::MemoryVault::new(p)));Ok(())})
        .manage(ProviderShared::default())
        .invoke_handler(tauri::generate_handler![pick_workspace_folder,choose_workspace,close_workspace,open_workspace_folder,workspace_scene,set_routine_session,read_file,propose_write,dismiss_write,approve_write,restore_edit,command_spec,run_command,process_status,stop_process,preview_url,provider_key_status,set_provider_key,provider_models,provider_chat,memory_list,memory_save,memory_delete,memory_export,conversation_history,save_conversation_history,clear_conversation_history])
        .on_window_event(|w,event|if w.label()=="main"&&matches!(event,tauri::WindowEvent::Destroyed){
            if let Ok(s)=w.state::<Shared>().lock(){for p in s.processes.values(){p.request_stop();}}
        })
        .build(tauri::generate_context!()).expect("Unable to build StoneContext AI").run(|app,event|if let tauri::RunEvent::ExitRequested{..}=event{if let Ok(s)=app.state::<Shared>().try_lock(){for p in s.processes.values(){p.request_stop();}}});
}
