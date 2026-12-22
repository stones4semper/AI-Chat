// Bounded Debian system assistant. No caller-controlled programs, arguments,
// shell interpolation, environment overrides, passwords, or privilege APIs.
use serde::{Deserialize,Serialize};
use std::{fs,process::{Command,Stdio},time::{Duration,Instant},thread,path::Path};
type R<T>=Result<T,String>;
#[derive(Clone,Copy,Debug,Deserialize,Serialize,PartialEq,Eq)]
#[serde(rename_all="snake_case")]
pub enum SystemTask{
 CheckWebStack,CheckDevTools,CheckDesktopApps,CheckServices,CheckDiskMemory,
 InstallApache,InstallPhp,InstallPhpApache,InstallMariadb,InstallDefaultMysql,
 InstallGit,InstallNode,InstallPython,InstallFirefox,InstallTextEditor,InstallVlc,
 StartApache,StartMariadb,LaunchFirefox,LaunchTextEditor,LaunchVlc,GuideAndroidStudio,GuideCron,CheckVsCode,UpdateVsCode,GuidePlatform,AndroidAvds,
}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase")]
pub struct SystemSpec{pub task:SystemTask,pub title:String,pub description:String,pub category:String,pub commands:Vec<Vec<String>>,pub admin:bool,pub platform:String}
#[derive(Clone,Debug,Serialize)]
pub struct SystemResult{pub status:String,pub output:String}
const WEB:&[&str]=&["apache2","php","php-cli","libapache2-mod-php","php-mysql","mariadb-server","default-mysql-server"];
const DEV:&[&str]=&["git","nodejs","npm","python3","python3-venv"];
const DESKTOP:&[&str]=&["firefox-esr","gedit","vlc"];
const UNITS:&[&str]=&["apache2.service","mariadb.service","cron.service"];
impl SystemTask{
 pub const ALL:[Self;27]=[Self::CheckWebStack,Self::CheckDevTools,Self::CheckDesktopApps,Self::CheckServices,Self::CheckDiskMemory,
 Self::InstallApache,Self::InstallPhp,Self::InstallPhpApache,Self::InstallMariadb,Self::InstallDefaultMysql,
 Self::InstallGit,Self::InstallNode,Self::InstallPython,Self::InstallFirefox,Self::InstallTextEditor,Self::InstallVlc,
 Self::StartApache,Self::StartMariadb,Self::LaunchFirefox,Self::LaunchTextEditor,Self::LaunchVlc,Self::GuideAndroidStudio,Self::GuideCron,Self::CheckVsCode,Self::UpdateVsCode,Self::GuidePlatform,Self::AndroidAvds];
 fn packages(self)->Option<&'static [&'static str]>{Some(match self{
 Self::InstallApache=>&["apache2"],Self::InstallPhp=>&["php","php-cli","php-mysql"],Self::InstallPhpApache=>&["apache2","php","php-cli","libapache2-mod-php","php-mysql"],Self::InstallMariadb=>&["mariadb-server"],Self::InstallDefaultMysql=>&["default-mysql-server"],Self::InstallGit=>&["git"],Self::InstallNode=>&["nodejs","npm"],Self::InstallPython=>&["python3","python3-venv"],Self::InstallFirefox=>&["firefox-esr"],Self::InstallTextEditor=>&["gedit"],Self::InstallVlc=>&["vlc"],_=>return None})}
 fn checks(self)->Option<&'static [&'static str]>{match self{Self::CheckWebStack=>Some(WEB),Self::CheckDevTools=>Some(DEV),Self::CheckDesktopApps=>Some(DESKTOP),Self::CheckVsCode=>Some(&["code"]),_=>None}}
 fn unit(self)->Option<&'static str>{match self{Self::StartApache=>Some("apache2.service"),Self::StartMariadb=>Some("mariadb.service"),_=>None}}
 fn app(self)->Option<&'static str>{match self{Self::LaunchFirefox=>Some("/usr/bin/firefox-esr"),Self::LaunchTextEditor=>Some("/usr/bin/gedit"),Self::LaunchVlc=>Some("/usr/bin/vlc"),_=>None}}
 pub fn spec(self)->SystemSpec{
 let title=match self{Self::CheckWebStack=>"Check PHP / Apache / database packages",Self::CheckDevTools=>"Check development packages",Self::CheckDesktopApps=>"Check desktop applications",Self::CheckServices=>"Check Apache, MariaDB and cron service status",Self::CheckDiskMemory=>"Check disk and memory",Self::InstallApache=>"Install Apache",Self::InstallPhp=>"Install PHP CLI and MySQL extension",Self::InstallPhpApache=>"Install Apache and PHP integration",Self::InstallMariadb=>"Install MariaDB server",Self::InstallDefaultMysql=>"Install Debian default MySQL-compatible server (MariaDB)",Self::InstallGit=>"Install Git",Self::InstallNode=>"Install Debian Node.js and npm",Self::InstallPython=>"Install Python and venv",Self::InstallFirefox=>"Install Firefox ESR",Self::InstallTextEditor=>"Install Gedit",Self::InstallVlc=>"Install VLC",Self::StartApache=>"Start Apache service",Self::StartMariadb=>"Start MariaDB service",Self::LaunchFirefox=>"Launch Firefox ESR",Self::LaunchTextEditor=>"Launch Gedit",Self::LaunchVlc=>"Launch VLC",Self::GuideAndroidStudio=>"Android Studio installation guide",Self::GuideCron=>"Cron maintenance planning guide",Self::CheckVsCode=>"Check installed Visual Studio Code",Self::UpdateVsCode=>"Update installed Visual Studio Code",Self::GuidePlatform=>"System support on this operating system",Self::AndroidAvds=>"Find and launch an existing Android emulator"};
 let platform=platform();
 let (category,description,commands,admin)=if self==Self::AndroidAvds{("android","List installed virtual devices from the standard Android SDK and choose one to launch. No ADB, physical phone access, downloads or automatic boot verification.",vec![],false)}else if matches!(self,Self::CheckVsCode|Self::UpdateVsCode)&&platform=="Windows"&&windows_winget().is_some(){
 let exe=windows_winget().unwrap_or_default();if self==Self::CheckVsCode{
  ("diagnostic","Check the exact installed VS Code application through the protected WinGet package manager. No automatic source agreements.",vec![with_program(exe,WINGET_CHECK)],false)
 }else{
  ("install","Checks the exact installed VS Code package, then opens a separate WinGet console for the update. Save your work first; no forced closure, new source, force or auto agreement. Handle any UAC prompt yourself.",vec![with_program(exe,WINGET_UPGRADE)],true)
 }
 }else if matches!(self,Self::CheckVsCode|Self::UpdateVsCode)&&platform=="macOS"&&mac_brew().is_some(){
 let exe=mac_brew().unwrap_or_default();if self==Self::CheckVsCode{
  ("diagnostic","Check the exact installed Homebrew VS Code cask. No Homebrew installation.",vec![with_program(exe,BREW_CHECK)],false)
 }else{
  ("install","Checks the exact installed VS Code cask, then opens Terminal.app with a fixed reviewed Homebrew upgrade command. Save your work before continuing. No force-close or forced install.",vec![with_program(exe,BREW_UPGRADE)],true)
 }
 }else if !native_linux(){
   ("guide","Platform-aware manual guidance only. Native system administration is not available on this operating system in this build.",vec![],false)
 }else if self==Self::UpdateVsCode{
   ("install","Updates only an already-installed code package when the APT candidate is available from the existing official Microsoft HTTPS repository. Save your editor work first; no force-close, new repository or automatic confirmation.",vec![strings(&["/usr/bin/sudo","/usr/bin/apt-get","-o","APT::Get::AllowUnauthenticated=false","-o","Acquire::AllowInsecureRepositories=false","install","--only-upgrade","--","code"])],true)
 }else if let Some(packages)=self.packages(){
  let mut command=vec!["/usr/bin/sudo","/usr/bin/apt-get","-o","APT::Get::AllowUnauthenticated=false","-o","Acquire::AllowInsecureRepositories=false","install","--"];command.extend(packages);
  ("install","Opens an external terminal using Debian APT and its configured trusted repositories. Inspect the package and dependency list before confirming. APT maintainer scripts may configure/start services. No automatic APT confirmation or password capture.",vec![strings(&command)],true)
 }else if let Some(unit)=self.unit(){("service","Opens an external terminal for this single service start. Systemd changes running state, not boot enablement. Recheck service status afterward.",vec![strings(&["/usr/bin/sudo","/usr/bin/systemctl","start",unit])],true)}
 else if let Some(app)=self.app(){("launch","Launches only the fixed installed application with no arguments. Reports launch started, not application readiness.",vec![strings(&[app])],false)}
 else if let Some(packages)=self.checks(){("diagnostic","Read-only local package status from dpkg-query. No automatic transmission to AI.",packages.iter().map(|p|strings(&["/usr/bin/dpkg-query","-W","-f=${db:Status-Status}\\t${Version}\\n","--",p])).collect(),false)}
 else{match self{Self::CheckServices=>("diagnostic","Read-only status of three fixed services; does not read logs or secrets.",UNITS.iter().map(|u|strings(&["/usr/bin/systemctl","is-active",u])).collect(),false),
 Self::CheckDiskMemory=>("diagnostic","Reads root filesystem capacity and selected memory totals; omits file names, serial numbers and other mounts.",vec![strings(&["/usr/bin/df","-h","--output=size,used,avail,pcent","/"]),strings(&["Read /proc/meminfo (four selected totals only)"])],false),
 Self::GuideAndroidStudio=>("guide","Manual official platform instructions; no automatic third-party download or install.",vec![],false),
 Self::GuidePlatform=>("guide","Installed system capabilities and limits.",vec![],false),
 _=>("guide","Review a maintenance schedule and run only trusted scripts yourself. No automated crontab edits or system persistence.",vec![],false)}};
 SystemSpec{task:self,title:title.into(),description:description.into(),category:category.into(),commands,admin,platform}
 }
}
const WINGET_CHECK:&[&str]=&["list","--id","Microsoft.VisualStudioCode","--exact","--source","winget","--disable-interactivity"];
const WINGET_UPGRADE:&[&str]=&["upgrade","--id","Microsoft.VisualStudioCode","--exact","--source","winget"];
const BREW_CHECK:&[&str]=&["list","--cask","visual-studio-code"];
const BREW_UPGRADE:&[&str]=&["upgrade","--cask","visual-studio-code"];
fn with_program(program:String,args:&[&str])->Vec<String>{let mut cmd=vec![program];cmd.extend(strings(args));cmd}
fn strings(v:&[&str])->Vec<String>{v.iter().map(|v|v.to_string()).collect()}
pub fn platform()->String{
 if cfg!(target_os="windows"){return "Windows".into()}if cfg!(target_os="macos"){return "macOS".into()}
 if cfg!(target_os="linux"){let info=fs::read_to_string("/etc/os-release").unwrap_or_default();if info.lines().any(|l|l=="ID=debian"||l=="ID=\"debian\""){return "Debian".into()}if info.lines().any(|l|l=="ID=ubuntu"||l=="ID=\"ubuntu\""){return "Ubuntu".into()}return "Other Linux".into()} "Unsupported OS".into()
}
// Only a protected Microsoft Store DesktopAppInstaller executable is eligible.
fn windows_winget()->Option<String>{
 if !cfg!(target_os="windows"){return None}
 let root=Path::new(r"C:\Program Files\WindowsApps");let canonical=root.canonicalize().ok()?;
 let mut candidates=vec![];
 for entry in fs::read_dir(root).ok()?.flatten(){
  let name=entry.file_name().to_string_lossy().into_owned();
  if !name.starts_with("Microsoft.DesktopAppInstaller_")||!name.ends_with("__8wekyb3d8bbwe"){continue}
  if cfg!(target_arch="x86_64")&&!name.contains("_x64_"){continue}
  if cfg!(target_arch="aarch64")&&!name.contains("_arm64_"){continue}
  let binary=entry.path().join("winget.exe");
  if fs::symlink_metadata(&binary).map(|m|m.is_file()&&!m.file_type().is_symlink()).unwrap_or(false){
   if let Ok(path)=binary.canonicalize(){if path.starts_with(&canonical){candidates.push((name,path));}}
  }
 }
 candidates.sort_by(|a,b|a.0.cmp(&b.0));candidates.pop().map(|(_,p)|p.display().to_string())
}
fn mac_brew()->Option<String>{
 if !cfg!(target_os="macos"){return None}
 for (program,prefix) in [("/opt/homebrew/bin/brew","/opt/homebrew"),("/usr/local/bin/brew","/usr/local/Homebrew")]{
  if Path::new(program).is_file()&&Path::new(program).canonicalize().map(|p|p.starts_with(prefix)).unwrap_or(false){return Some(program.into())}
 }
 None
}
pub fn native_linux()->bool{matches!(platform().as_str(),"Debian"|"Ubuntu")}

fn restricted_command(program:&str)->Command{
 let mut c=Command::new(program);c.current_dir("/").env_clear().env("PATH","/usr/bin:/bin").env("LANG","C").env("LC_ALL","C");c
}
fn desktop_command(program:&str)->Command{
 let mut c=restricted_command(program);
 for key in ["HOME","USER","LOGNAME","DISPLAY","WAYLAND_DISPLAY","XAUTHORITY","XDG_RUNTIME_DIR","DBUS_SESSION_BUS_ADDRESS","XDG_CURRENT_DESKTOP","TERM","LANG","LC_ALL"]{if let Some(v)=std::env::var_os(key){c.env(key,v);}}
 c.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());c
}
fn capture(program:&str,args:&[&str])->R<(bool,String)>{
 let mut c=if cfg!(target_os="windows"){let mut c=Command::new(program);if let Some(parent)=Path::new(program).parent(){c.current_dir(parent);}c}else if cfg!(target_os="macos"){let mut c=desktop_command(program);c.env("HOMEBREW_NO_AUTO_UPDATE","1").env("HOMEBREW_NO_ANALYTICS","1");c}else{restricted_command(program)};let mut child=c.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|format!("Unable to start fixed diagnostic {program}"))?;
 let now=Instant::now();loop{match child.try_wait(){
  Ok(Some(_))=>{let output=child.wait_with_output().map_err(|_|"Diagnostic output unavailable")?;if output.stdout.len()>8192{return Err("Diagnostic exceeded output limit".into())}return Ok((output.status.success(),String::from_utf8_lossy(&output.stdout).trim().to_string()))},
  Ok(None) if now.elapsed()<Duration::from_secs(8)=>thread::sleep(Duration::from_millis(50)),
  _=>{let _=child.kill();let _=child.wait();return Err("Diagnostic timed out or failed".into())}
 }}
}
fn launch_fixed(program:&str,args:&[String])->R<()>{
 if !Path::new(program).is_file(){return Err(format!("Required application is not installed at {program}"))}
 let mut child=desktop_command(program).args(args).spawn().map_err(|_|format!("Could not launch {program}"))?;
 thread::spawn(move||{let _=child.wait();});Ok(())
}
fn code_origin_allowed(policy:&str)->bool{
 let candidate=policy.lines().find_map(|l|l.trim().strip_prefix("Candidate:")).map(str::trim).unwrap_or("");
 if candidate.is_empty()||candidate=="(none)"{return false}
 let mut in_candidate=false;let mut official=false;
 for line in policy.lines(){
   let parts=line.split_whitespace().collect::<Vec<_>>();
   let version=if parts.first()==Some(&"***"){parts.get(1).copied()}else if parts.len()==2&&parts[1].parse::<i32>().is_ok(){parts.first().copied()}else{None};
   if let Some(v)=version{if in_candidate&&v!=candidate{break}in_candidate=v==candidate;continue}
   if in_candidate{for source in parts.iter().filter(|p|p.contains("://")){if matches!(*source,"https://packages.microsoft.com/repos/code"|"https://packages.microsoft.com/repos/code/"|"https://packages.microsoft.com/repos/vscode"|"https://packages.microsoft.com/repos/vscode/"){official=true}else{return false}}}
 }
 official
}
fn guide(task:SystemTask)->SystemResult{
 let os=platform();
 let output=match task{
 SystemTask::CheckVsCode|SystemTask::UpdateVsCode if os=="Windows"=>"Save your work and use Windows Terminal. Check WinGet availability: winget --version. If installed, verify the exact existing application: winget list --id Microsoft.VisualStudioCode --exact --source winget. To update that installed app only: winget upgrade --id Microsoft.VisualStudioCode --exact --source winget. Review prompts and any Windows UAC request yourself. If WinGet is unavailable or VS Code isn't listed, use VS Code's built-in update or official installer. Official guidance: https://learn.microsoft.com/windows/package-manager/winget/upgrade . StoneContext has not executed any command.".into(),
 SystemTask::CheckVsCode|SystemTask::UpdateVsCode if os=="macOS"=>format!("Save your work. {} In Terminal, confirm an existing Homebrew cask: brew list --cask visual-studio-code. Only if listed, run brew upgrade --cask visual-studio-code. Otherwise use VS Code's built-in update or official download. No automatic Homebrew installation. Official guidance: https://formulae.brew.sh/cask/visual-studio-code . StoneContext has not executed any command.",if ["/opt/homebrew/bin/brew","/usr/local/bin/brew"].iter().any(|p|Path::new(p).is_file()){"A standard Homebrew executable was found; confirm it in Terminal."}else{"No Homebrew executable detected at standard paths."}),
 SystemTask::CheckVsCode|SystemTask::UpdateVsCode=>"Use Visual Studio Code's own update flow or the official package instructions for your OS: https://code.visualstudio.com/docs/setup/linux . No update was executed.".into(),
 SystemTask::GuideAndroidStudio=>format!("Open Google's official installation guide: https://developer.android.com/studio/install . Select the instructions for {os}. Download only from the official page, check system requirements, and follow the setup wizard. StoneContext has not downloaded or installed anything."),
 SystemTask::GuideCron if os=="Windows"=>"Windows uses Task Scheduler, not Unix cron. Review a benign recurring maintenance plan and use your trusted Windows interface to configure it manually. StoneContext does not modify scheduled tasks.".into(),
 SystemTask::GuideCron=>"Plan a benign maintenance schedule first: name, intended purpose, frequency, account, and expected output. Use your trusted terminal to inspect existing schedules (crontab -l), then independently review any specific trusted maintenance script and schedule before modifying your own crontab. Avoid secrets, root cron, downloads, untrusted commands, or destructive actions. StoneContext does not install or alter cron jobs.".into(),
 SystemTask::GuidePlatform=>format!("Detected {os}. {}
APT available at fixed path: {}
System terminal available: {}
Sudo available: {}. Windows/macOS can run the installed-only VS Code adapter when its standard approved package manager is available; other administration remains guidance-only.",if native_linux(){"Bounded native APT, service and diagnostic tasks are available when the fixed system executables are installed."}else{"General native system administration is not available on this OS; check the VS Code adapter and Android virtual devices separately."},Path::new("/usr/bin/apt-get").is_file(),Path::new("/usr/bin/x-terminal-emulator").is_file(),Path::new("/usr/bin/sudo").is_file()),
 _=>format!("{} is not an executable StoneContext system task on {os}. Use trusted official OS or software documentation; native administration currently supports Debian and Ubuntu only. Nothing was executed.",task.spec().title)
 };
 SystemResult{status:"guidance_only".into(),output}
}
#[cfg(target_os="windows")]
fn launch_winget(exe:&str)->R<()>{
 use std::os::windows::process::CommandExt;
 let mut child=Command::new(exe).args(WINGET_UPGRADE).creation_flags(0x00000010).spawn().map_err(|_|"Could not open WinGet console")?;
 thread::spawn(move||{let _=child.wait();});Ok(())
}
#[cfg(not(target_os="windows"))]fn launch_winget(_: &str)->R<()>{Err("WinGet only supported on Windows".into())}
#[cfg(target_os="macos")]
fn launch_brew(exe:&str)->R<()>{
 let script=match exe{
  "/opt/homebrew/bin/brew"=>r#"tell application "Terminal"
activate
do script "HOMEBREW_NO_AUTO_UPDATE=1 /opt/homebrew/bin/brew upgrade --cask visual-studio-code"
end tell"#,
  "/usr/local/bin/brew"=>r#"tell application "Terminal"
activate
do script "HOMEBREW_NO_AUTO_UPDATE=1 /usr/local/bin/brew upgrade --cask visual-studio-code"
end tell"#,
  _=>return Err("Unknown Homebrew path".into())
 };
 let mut child=desktop_command("/usr/bin/osascript").args(["-e",script]).spawn().map_err(|_|"Could not request Terminal.app")?;
 thread::spawn(move||{let _=child.wait();});Ok(())
}
#[cfg(not(target_os="macos"))]fn launch_brew(_: &str)->R<()>{Err("Homebrew adapter only supported on macOS".into())}
fn launch_status()->SystemResult{SystemResult{status:"started_unverified".into(),output:"Update process requested in the system's terminal. Review any native prompts there; save work first. Completion is unverified. Run Check installed Visual Studio Code again after the terminal finishes.".into()}}
pub fn execute(task:SystemTask,reviewed:&SystemSpec)->R<SystemResult>{
 let spec=task.spec();if task==SystemTask::AndroidAvds{return Err("Use the reviewed Android virtual device picker".into())}if &spec!=reviewed{return Err("System task availability changed; review the exact command again".into())}
 if spec.category=="guide"{return Ok(guide(task))}
 if matches!(task,SystemTask::CheckVsCode|SystemTask::UpdateVsCode)&&spec.platform=="Windows"{
   let exe=windows_winget().ok_or("Protected WinGet executable is not available")?;
   if spec.commands.first().and_then(|c|c.first())!=Some(&exe){return Err("WinGet executable changed; review again".into())}
   let (ok,out)=capture(&exe,WINGET_CHECK)?;
   let installed=ok&&out.split_whitespace().any(|x|x=="Microsoft.VisualStudioCode");
   if task==SystemTask::CheckVsCode{return Ok(SystemResult{status:"checked".into(),output:if installed{"WinGet reports Microsoft.VisualStudioCode installed.".into()}else{"WinGet could not verify an installed Microsoft.VisualStudioCode; check your source consent or installation manually.".into()}})}
   if !installed{return Err("WinGet could not verify installed VS Code; no update was started.".into())}
   launch_winget(&exe)?;return Ok(launch_status())
 }
 if matches!(task,SystemTask::CheckVsCode|SystemTask::UpdateVsCode)&&spec.platform=="macOS"{
   let exe=mac_brew().ok_or("Standard Homebrew executable is not available")?;
   if spec.commands.first().and_then(|c|c.first())!=Some(&exe){return Err("Homebrew executable changed; review again".into())}
   let (installed,_)=capture(&exe,BREW_CHECK)?;
   if task==SystemTask::CheckVsCode{return Ok(SystemResult{status:"checked".into(),output:if installed{"Homebrew reports visual-studio-code cask installed.".into()}else{"Homebrew could not verify installed visual-studio-code cask.".into()}})}
   if !installed{return Err("Homebrew did not confirm installed visual-studio-code cask; no update was started.".into())}
   launch_brew(&exe)?;return Ok(launch_status())
 }
 if !native_linux(){return Err("Native system tasks require Debian or Ubuntu Linux".into())}
 if task==SystemTask::UpdateVsCode{
   let (installed,out)=capture("/usr/bin/dpkg-query",&["-W","-f=${db:Status-Status}\t${Version}\n","--","code"])?;
   if !installed||out.split_whitespace().next()!=Some("installed"){return Err("Visual Studio Code is not installed as the Debian code package. Use the official installer or built-in update.".into())}
   let (ok,policy)=capture("/usr/bin/apt-cache",&["policy","code"])?;
   if !ok||!code_origin_allowed(&policy){return Err("No existing official Microsoft APT candidate confirmed. Use the built-in update or official documentation; no repository was changed.".into())}
 }
 if spec.admin{
  if !Path::new("/usr/bin/sudo").is_file(){return Err("sudo is not available; use your normal administrative terminal manually".into())}
  let command=spec.commands.first().ok_or("No fixed command")?;
  if !Path::new(&command[1]).is_file(){return Err("Required Debian system tool is unavailable".into())}
  let mut args=vec!["-e".to_string()];args.extend(command.clone());
  launch_fixed("/usr/bin/x-terminal-emulator",&args)?;
  return Ok(SystemResult{status:"started_unverified".into(),output:"External terminal launched. Enter your sudo password only in the system terminal if requested; review APT prompts there. Completion is unverified until you run the corresponding package or service status check.".into()})
 }
 if let Some(app)=task.app(){launch_fixed(app,&[])?;return Ok(SystemResult{status:"started_unverified".into(),output:"Application launch requested; window readiness is unverified.".into()})}
 if let Some(packages)=task.checks(){
  let mut rows=vec![];for p in packages{
   let (success,out)=capture("/usr/bin/dpkg-query",&["-W","-f=${db:Status-Status}\\t${Version}\\n","--",p])?;
   let mut fields=out.split_whitespace();let state=fields.next().unwrap_or("");let version=fields.next().unwrap_or("");
   rows.push(if success&&state=="installed"{format!("{p}: installed ({version})")}else{format!("{p}: not installed (or package status unavailable)")});
  }
  return Ok(SystemResult{status:"checked".into(),output:rows.join("\n")});
 }
 match task{
 SystemTask::CheckServices=>{let mut rows=vec![];for u in UNITS{let (_,out)=capture("/usr/bin/systemctl",&["is-active",u])?;let state=match out.as_str(){"active"|"inactive"|"failed"|"activating"|"deactivating"|"reloading"|"maintenance"|"unknown"=>out,_=>"unavailable".into()};rows.push(format!("{u}: {state}"));}Ok(SystemResult{status:"checked".into(),output:rows.join("\n")})},
 SystemTask::CheckDiskMemory=>{let (ok,disk)=capture("/usr/bin/df",&["-h","--output=size,used,avail,pcent","/"])?;let memory=fs::read_to_string("/proc/meminfo").map_err(|_|"Memory totals unavailable")?;let totals=memory.lines().filter(|l|["MemTotal:","MemAvailable:","SwapTotal:","SwapFree:"].iter().any(|key|l.starts_with(key))).collect::<Vec<_>>().join("\n");Ok(SystemResult{status:"checked".into(),output:format!("Root filesystem capacity:\n{}\n\nMemory totals:\n{totals}",if ok{disk}else{"Unavailable".into()})})},
 SystemTask::GuideAndroidStudio|SystemTask::GuideCron|SystemTask::GuidePlatform=>Ok(guide(task)),
 _=>Err("Unsupported task".into())}
}
#[derive(Clone,Debug,Serialize,PartialEq,Eq)]
#[serde(rename_all="camelCase")]
pub struct AndroidInventory{pub executable:String,pub avds:Vec<String>}
fn emulator_path()->Option<(std::path::PathBuf,std::path::PathBuf)>{
 let base=if cfg!(target_os="windows"){std::path::PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join("Android").join("Sdk")}
  else if cfg!(target_os="macos"){std::path::PathBuf::from(std::env::var_os("HOME")?).join("Library").join("Android").join("sdk")}
  else if cfg!(target_os="linux"){std::path::PathBuf::from(std::env::var_os("HOME")?).join("Android").join("Sdk")}
  else{return None};
 let canonical=base.canonicalize().ok()?;let dir=canonical.join("emulator");let program=dir.join(if cfg!(target_os="windows"){"emulator.exe"}else{"emulator"});
 let meta=fs::symlink_metadata(&program).ok()?;if !meta.is_file()||meta.file_type().is_symlink(){return None}
 let real=program.canonicalize().ok()?;if !real.starts_with(&canonical)||!real.starts_with(&dir){return None}
 Some((canonical,real))
}
pub fn valid_avd(name:&str)->bool{
 !name.is_empty()&&name.len()<=120&&name.as_bytes().first().is_some_and(|b|b.is_ascii_alphanumeric()||*b==b'_')&&name.bytes().all(|b|b.is_ascii_alphanumeric()||matches!(b,b'_'|b'.'|b'-'))
}
fn emulator_command(root:&Path,binary:&Path)->Command{
 let mut c=if cfg!(target_os="windows"){Command::new(binary)}else{desktop_command(&binary.display().to_string())};
 if let Some(p)=binary.parent(){c.current_dir(p);}
 c.env("ANDROID_SDK_ROOT",root).env("ANDROID_HOME",root).env_remove("ANDROID_AVD_HOME").env_remove("ANDROID_EMULATOR_HOME").env_remove("ANDROID_USER_HOME").env_remove("ANDROID_SDK_HOME");c
}
pub fn list_android_avds()->R<AndroidInventory>{
 let (root,binary)=emulator_path().ok_or("No emulator executable found in the standard Android SDK location. Install Android Studio/SDK emulator manually first.")?;
 let mut cmd=emulator_command(&root,&binary);
 let mut child=cmd.arg("-list-avds").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|_|"Could not list local Android virtual devices")?;
 let start=Instant::now();let output=loop{match child.try_wait(){
  Ok(Some(_))=>break child.wait_with_output().map_err(|_|"AVD output unavailable")?,
  Ok(None) if start.elapsed()<Duration::from_secs(10)=>thread::sleep(Duration::from_millis(50)),
  _=>{let _=child.kill();let _=child.wait();return Err("AVD listing timed out".into())}
 }};
 if !output.status.success()||output.stdout.len()>8192{return Err("AVD listing failed or exceeded the output limit".into())}
 let mut avds=String::from_utf8_lossy(&output.stdout).lines().map(str::trim).filter(|s|valid_avd(s)).take(100).map(str::to_owned).collect::<Vec<_>>();
 avds.sort();avds.dedup();Ok(AndroidInventory{executable:binary.display().to_string(),avds})
}
pub fn launch_android_avd(name:&str,reviewed:&AndroidInventory)->R<SystemResult>{
 if !valid_avd(name)||!reviewed.avds.iter().any(|n|n==name){return Err("Select an installed AVD from the reviewed list".into())}
 let current=list_android_avds()?;if current.executable!=reviewed.executable||!current.avds.iter().any(|n|n==name){return Err("AVD inventory changed; select again".into())}
 let (root,binary)=emulator_path().ok_or("SDK emulator disappeared")?;if binary.display().to_string()!=reviewed.executable{return Err("SDK emulator changed; select again".into())}
 let mut child=emulator_command(&root,&binary).args(["-avd",name]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_|"Could not launch selected emulator")?;
 thread::spawn(move||{let _=child.wait();});
 Ok(SystemResult{status:"started_unverified".into(),output:format!("Requested launch of installed Android AVD {name}. Boot readiness and project execution are unverified. No ADB or physical device commands were issued.")})
}
#[cfg(test)] mod tests{
 use super::*;
 #[test]fn catalog_has_only_fixed_safe_executables_and_noninteractive_diagnostics(){
 for task in SystemTask::ALL{let spec=task.spec();assert_eq!(task,spec.task);for cmd in &spec.commands{assert!(!cmd.iter().any(|arg|arg=="-y"||arg=="-S"||arg=="--allow-unauthenticated"||arg.contains("bash")||arg.contains("/bin/sh")));if spec.admin&&native_linux(){assert_eq!(cmd[0],"/usr/bin/sudo");assert!(["/usr/bin/apt-get","/usr/bin/systemctl"].contains(&cmd[1].as_str()));}}}
 assert!(SystemTask::GuideCron.spec().commands.is_empty());assert!(SystemTask::GuideAndroidStudio.spec().commands.is_empty());
 }
 #[test]fn vscode_platform_commands_are_installed_only_exact_identifiers(){
  assert_eq!(WINGET_UPGRADE,&["upgrade","--id","Microsoft.VisualStudioCode","--exact","--source","winget"]);
  assert_eq!(WINGET_CHECK,&["list","--id","Microsoft.VisualStudioCode","--exact","--source","winget","--disable-interactivity"]);
  assert_eq!(BREW_UPGRADE,&["upgrade","--cask","visual-studio-code"]);assert_eq!(BREW_CHECK,&["list","--cask","visual-studio-code"]);
 }
 #[test]fn vscode_candidate_requires_official_url(){
 let fixture="code:\n  Installed: 1.1\n  Candidate: 1.2\n  Version table:\n     1.2 500\n        500 https://packages.microsoft.com/repos/code stable/main amd64 Packages\n *** 1.1 100\n        100 /var/lib/dpkg/status";
 assert!(code_origin_allowed(fixture));assert!(!code_origin_allowed(&fixture.replace("https://packages.microsoft.com/repos/code","https://evil.test/repos/code")));assert!(!code_origin_allowed(&fixture.replace("Candidate: 1.2","Candidate: 1.1")));
 }
 #[test]fn avd_names_are_single_safe_tokens(){for name in ["Pixel_8_API_35","Small-Phone.1"]{assert!(valid_avd(name));}for name in ["","-wipe-data","..","../folder","name;sh","a b","name&command","X\nY"]{assert!(!valid_avd(name));}}
 #[test]fn unknown_task_and_dynamic_arguments_not_deserializable(){assert!(serde_json::from_str::<SystemTask>(r#""delete_everything""#).is_err());assert!(serde_json::from_str::<SystemTask>(r#"{"task":"install_php","args":["--force-yes"]}"#).is_err());}
}
