import {useState,useEffect,useLayoutEffect,useRef,useCallback} from 'react';
import {createPortal} from 'react-dom';
import {Plus,PanelLeftClose,PanelLeftOpen,Search,Folder,FolderPlus,ChevronDown,ChevronRight,MessageSquare,MoreHorizontal,Pin,Pencil,Trash2,Settings,Check,X,ArrowUpRight,Archive,ArchiveRestore,ArrowLeft,FolderInput,PinOff,LockKeyhole,LockKeyholeOpen} from 'lucide-react';
import {useChat} from '@/context/ChatContext';
import type {Chat} from '@/types';

interface Props {isMobileOpen:boolean;setIsMobileOpen:(open:boolean)=>void;onNewChat:(groupId?:string)=>void;onSettings:()=>void}
export default function Sidebar({isMobileOpen,setIsMobileOpen,onNewChat,onSettings}:Props){
 const {chats,currentChatId,selectChat,deleteChat,renameChat,togglePinChat,archiveChat,lockChat,groups,createGroup,renameGroup,togglePinGroup,archiveGroup,removeGroup,moveChatToGroup}=useChat();
 const [query,setQuery]=useState('');const [collapsed,setCollapsed]=useState<string[]>([]);const [drawerCollapsed,setDrawerCollapsed]=useState(false);
 const [editor,setEditor]=useState<{type:'new'|'group'|'chat';id?:string}|null>(null);const [draft,setDraft]=useState('');const [menu,setMenu]=useState<{kind:'chat'|'group';id:string;anchor:HTMLButtonElement}|null>(null);
 const [lockCandidate,setLockCandidate]=useState<string|null>(null);const lockDialog=useRef<HTMLDialogElement>(null);
 const [moveMode,setMoveMode]=useState(false);const [menuPos,setMenuPos]=useState({left:8,top:8});const popupRef=useRef<HTMLDivElement>(null);
 const [error,setError]=useState('');const [showArchived,setShowArchived]=useState(false);const [showArchivedChats,setShowArchivedChats]=useState(false);const [showLocked,setShowLocked]=useState(false);const editRef=useRef<HTMLInputElement>(null);const editorDialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(lockCandidate){if(!lockDialog.current?.open)lockDialog.current?.showModal();}else if(lockDialog.current?.open)lockDialog.current.close()},[lockCandidate]);
 useEffect(()=>{if(editor){if(!editorDialog.current?.open)editorDialog.current?.showModal();editRef.current?.focus()}else if(editorDialog.current?.open)editorDialog.current.close()},[editor]);
 const closeMenu=useCallback((restoreFocus=false)=>{if(restoreFocus)menu?.anchor.focus();setMenu(null);setMoveMode(false);},[menu]);
 const openMenu=(kind:'chat'|'group',id:string,anchor:HTMLButtonElement)=>{
  if(menu?.id===id&&menu.kind===kind){closeMenu();return;}
  const rect=anchor.getBoundingClientRect();setMenuPos({left:Math.max(8,Math.min(rect.left,window.innerWidth-236)),top:Math.max(8,Math.min(rect.bottom+5,window.innerHeight-200))});setMoveMode(false);setMenu({kind,id,anchor});
 };
 useEffect(()=>{const close=(e:KeyboardEvent)=>{if(e.key==='Escape'){if(lockCandidate){setLockCandidate(null);return;}if(menu){e.preventDefault();closeMenu(true);return;}setEditor(null);setIsMobileOpen(false)}};document.addEventListener('keydown',close);return()=>document.removeEventListener('keydown',close)},[setIsMobileOpen,menu,closeMenu,lockCandidate]);
 useLayoutEffect(()=>{
  if(!menu)return;
  const position=()=>{
    const anchor=menu.anchor;const popup=popupRef.current;if(!popup||!anchor.isConnected){closeMenu();return;}
    const r=anchor.getBoundingClientRect();if(r.bottom<0||r.top>window.innerHeight){closeMenu();return;}
    const width=popup.getBoundingClientRect().width,height=popup.getBoundingClientRect().height;
    const left=Math.max(8,Math.min(r.right-width,window.innerWidth-width-8));
    const below=r.bottom+5,above=r.top-height-5;
    const top=Math.max(8,Math.min(below+height<=window.innerHeight-8?below:above,window.innerHeight-height-8));
    setMenuPos({left,top});
  };
  position();const clickAway=(e:PointerEvent)=>{const t=e.target as Node;if(!popupRef.current?.contains(t)&&!menu.anchor.contains(t))closeMenu();};
  document.addEventListener('pointerdown',clickAway,true);window.addEventListener('resize',position);window.addEventListener('scroll',position,true);
  const focusFrame=requestAnimationFrame(()=>popupRef.current?.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true}));
  return()=>{cancelAnimationFrame(focusFrame);document.removeEventListener('pointerdown',clickAway,true);window.removeEventListener('resize',position);window.removeEventListener('scroll',position,true)};
 },[menu,moveMode,closeMenu]);
 const popupKeys=(e:React.KeyboardEvent)=>{
   if(e.key==='ArrowDown'||e.key==='ArrowUp'){const items=Array.from(popupRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);const active=items.indexOf(document.activeElement as HTMLButtonElement);if(items.length){e.preventDefault();items[(active+(e.key==='ArrowDown'?1:-1)+items.length)%items.length].focus();}}
 };

 const openEditor=(type:'new'|'group'|'chat',id?:string,name='')=>{setDraft(name);setEditor({type,id});setMenu(null);setError('')};
 const commit=(e:React.FormEvent)=>{e.preventDefault();const name=draft.trim();if(!name||!editor)return;
  if(editor.type==='new'){const id=createGroup(name);if(!id){setError('Project limit reached. Remove an unused group first.');return;}onNewChat(id);}
  else if(editor.type==='group'&&editor.id)renameGroup(editor.id,name);
  else if(editor.id)renameChat(editor.id,name);
  setEditor(null);setDraft('');};
 const lockedChats=chats.filter(c=>c.locked);
 const matched=chats.filter(c=>!c.locked).filter(c=>!query.trim()||[c.title,...c.messages.slice(-20).map(m=>m.content.slice(0,1200))].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
 const filtered=matched.filter(c=>!c.archived);const archivedChats=matched.filter(c=>c.archived);
 const groupMatches=(name:string)=>!query.trim()||name.toLowerCase().includes(query.trim().toLowerCase());
 const row=(chat:Chat)=>(
   <div key={chat.id} className={'sc-chat-row '+(chat.id===currentChatId?'is-active':'')}>
     <button className="sc-chat-target" title={chat.title} onClick={()=>{selectChat(chat.id);setMenu(null);setIsMobileOpen(false)}} aria-current={chat.id===currentChatId?'page':undefined}><MessageSquare size={15}/><span>{chat.title}</span>{chat.pinned&&<Pin size={12} className="shrink-0"/>}</button>
     <button aria-label={'Conversation actions: '+chat.title} title="Conversation actions" className="sc-row-menu" aria-expanded={menu?.kind==='chat'&&menu.id===chat.id} onClick={e=>openMenu('chat',chat.id,e.currentTarget)}><MoreHorizontal size={17}/></button>
   </div>);
 const activeChat=menu?.kind==='chat'?chats.find(c=>c.id===menu.id):undefined;
 const activeGroup=menu?.kind==='group'?groups.find(g=>g.id===menu.id):undefined;
 const popup=menu&&(activeChat||activeGroup)&&createPortal(
  <div ref={popupRef} className="sc-floating-menu" style={{left:menuPos.left,top:menuPos.top}} role="group" aria-label={activeChat?'Conversation actions':'Project actions'} onKeyDown={popupKeys}>
   {activeChat?(moveMode?<><button className="sc-menu-back" onClick={()=>setMoveMode(false)}><ArrowLeft size={16}/>Move to project</button><div className="sc-menu-rule"/><button onClick={()=>{moveChatToGroup(activeChat.id,undefined);closeMenu()}}><Folder size={16}/><span>No project</span>{!activeChat.folderId&&<Check size={15}/>}</button>{groups.filter(g=>!g.archived).map(g=><button key={g.id} onClick={()=>{moveChatToGroup(activeChat.id,g.id);closeMenu()}}><Folder size={16}/><span>{g.name}</span>{activeChat.folderId===g.id&&<Check size={15}/>}</button>)}</>:<>
    <button onClick={()=>{togglePinChat(activeChat.id);closeMenu()}}>{activeChat.pinned?<PinOff size={17}/>:<Pin size={17}/>}<span>{activeChat.pinned?'Unpin':'Pin'}</span></button>
    <button onClick={()=>openEditor('chat',activeChat.id,activeChat.title)}><Pencil size={17}/><span>Rename</span></button>
    <button onClick={()=>{if(activeChat.locked){lockChat(activeChat.id,false);closeMenu();}else{setLockCandidate(activeChat.id);closeMenu();}}}>{activeChat.locked?<LockKeyholeOpen size={17}/>:<LockKeyhole size={17}/>}<span>{activeChat.locked?'Unlock':'Lock'}</span></button>
    <button onClick={()=>setMoveMode(true)}><FolderInput size={17}/><span>Move to project</span><ChevronRight size={15}/></button>
    <button onClick={()=>{archiveChat(activeChat.id,!activeChat.archived);closeMenu()}}>{activeChat.archived?<ArchiveRestore size={17}/>:<Archive size={17}/>}<span>{activeChat.archived?'Restore':'Archive'}</span></button>
    <div className="sc-menu-rule"/><button className="sc-delete-action" onClick={()=>{if(confirm('Delete this conversation? This cannot be undone.'))deleteChat(activeChat.id);closeMenu()}}><Trash2 size={17}/><span>Delete</span></button>
   </>):activeGroup&&<>
    <button onClick={()=>{togglePinGroup(activeGroup.id);closeMenu()}}><Pin size={17}/><span>{activeGroup.pinned?'Unpin project':'Pin project'}</span></button>
    <button onClick={()=>openEditor('group',activeGroup.id,activeGroup.name)}><Pencil size={17}/><span>Rename project</span></button>
    <button onClick={()=>{archiveGroup(activeGroup.id,!activeGroup.archived);closeMenu()}}>{activeGroup.archived?<ArchiveRestore size={17}/>:<Archive size={17}/>}<span>{activeGroup.archived?'Restore project':'Archive project'}</span></button>
    <div className="sc-menu-rule"/><button className="sc-delete-action" onClick={()=>{if(confirm('Remove this project group? Its conversations will be kept.'))removeGroup(activeGroup.id);closeMenu()}}><Trash2 size={17}/><span>Remove group</span></button></>}
  </div>,document.body);
 return <>
   <button type="button" aria-label="Open navigation" className="sc-mobile-menu" onClick={()=>setIsMobileOpen(!isMobileOpen)}><PanelLeftOpen size={20}/></button>
   {isMobileOpen&&<button className="sc-sidebar-overlay" aria-label="Close navigation overlay" onClick={()=>setIsMobileOpen(false)}/>}
   <aside className={'sc-sidebar '+(isMobileOpen?'is-open ':'')+(drawerCollapsed?'is-collapsed':'')} aria-label="Workspace navigation">
    <div className="sc-sidebar-brand"><img src="/logo.png" alt="StoneContext AI"/><div className="sc-brand-text"><strong>StoneContext</strong><small>AI workspace</small></div><button aria-label={drawerCollapsed?'Expand sidebar':'Collapse sidebar'} className="sc-sidebar-collapse" onClick={()=>{setDrawerCollapsed(v=>!v);setIsMobileOpen(false)}}>{drawerCollapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}</button></div>
    <div className="sc-sidebar-body">
      <button className="sc-new-chat" onClick={()=>{onNewChat();setIsMobileOpen(false)}} title="New conversation"><Plus size={18}/><span>New conversation</span></button>
      <label className="sc-search"><Search size={16}/><input aria-label="Search conversations and projects" placeholder="Search workspace" value={query} onChange={e=>{setQuery(e.target.value);setMenu(null)}}/>{query&&<button type="button" onClick={()=>setQuery('')} aria-label="Clear search"><X size={14}/></button>}</label>
      <div className="sc-sidebar-scroll">
        <section className="sc-nav-section"><div className="sc-section-heading"><span>Projects</span><button onClick={()=>openEditor('new')} aria-label="New project" title="New project"><FolderPlus size={17}/></button></div>
        {groups.length===0&&!query&&<button onClick={()=>openEditor('new')} className="sc-empty-project"><FolderPlus size={15}/>Create a project<ArrowUpRight size={13}/></button>}
        {groups.filter(g=>(!g.archived||showArchived||!!query)&&(groupMatches(g.name)||filtered.some(c=>c.folderId===g.id))).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)).map(g=>{
          const members=filtered.filter(c=>c.folderId===g.id);const expanded=!collapsed.includes(g.id)||!!query;
          return <div key={g.id} className="sc-project-group"><div className="sc-project-row"><button className="sc-project-target" onClick={()=>setCollapsed(old=>expanded?old.concat(g.id):old.filter(x=>x!==g.id))} aria-expanded={expanded}><span>{expanded?<ChevronDown size={13}/>:<ChevronRight size={13}/>}</span><Folder size={16}/><span>{g.name}{g.archived?' (archived)':''}</span>{g.pinned&&<Pin size={11}/>}</button><button title="New conversation in project" aria-label={'New conversation in '+g.name} onClick={()=>onNewChat(g.id)}><Plus size={15}/></button><button title="Project actions" aria-label={'Project actions: '+g.name} aria-expanded={menu?.kind==='group'&&menu.id===g.id} onClick={e=>openMenu('group',g.id,e.currentTarget)}><MoreHorizontal size={16}/></button></div>
           {expanded&&<div className="sc-group-members">{members.length?members.map(row):<p>No conversations yet</p>}</div>}
          </div>
        })}
        {groups.some(g=>g.archived)&&<button className="sc-empty-project" aria-expanded={showArchived} onClick={()=>setShowArchived(v=>!v)}>{showArchived?<ChevronDown size={14}/>:<ChevronRight size={14}/>}Archived projects ({groups.filter(g=>g.archived).length})</button>}
        {!query.trim()&&lockedChats.length>0&&<div className="sc-locked-section"><button className="sc-empty-project" aria-expanded={showLocked} onClick={()=>setShowLocked(v=>!v)}>{showLocked?<ChevronDown size={14}/>:<ChevronRight size={14}/>}<LockKeyhole size={15}/>Locked chats ({lockedChats.length})</button>{showLocked&&<div className="sc-group-members"><p className="sc-locked-note">Hidden from ordinary navigation, not password protected.</p>{lockedChats.map(row)}</div>}</div>}
        </section>
        <section className="sc-nav-section"><div className="sc-section-heading"><span>Recents</span><span>{filtered.filter(c=>!groups.some(g=>g.id===c.folderId)).length}</span></div>{filtered.filter(c=>!groups.some(g=>g.id===c.folderId)).map(row)}{filtered.length===0&&<p className="sc-empty-nav">{query?'No matching conversations':'Your conversations will appear here.'}</p>}</section>
        {chats.some(c=>c.archived&&!c.locked)&&<section className="sc-nav-section"><button className="sc-empty-project" aria-expanded={showArchivedChats||!!query} onClick={()=>setShowArchivedChats(v=>!v)}>{showArchivedChats||query?<ChevronDown size={14}/>:<ChevronRight size={14}/>}Archived conversations ({chats.filter(c=>c.archived&&!c.locked).length})</button>{(showArchivedChats||!!query)&&archivedChats.map(row)}</section>}
      </div>
      <dialog ref={editorDialog} className="sc-project-modal" onCancel={e=>{e.preventDefault();setEditor(null)}}><form className="sc-inline-editor" onSubmit={commit}><div className="sc-dialog-heading"><div className="sc-dialog-icon"><FolderPlus size={22}/></div><div><h2>{editor?.type==='new'?'Create project':'Rename'}</h2><p>{editor?.type==='new'?'Organize conversations and source work in one place.':'Choose a clearer name.'}</p></div></div><label>{editor?.type==='new'?'Project name':'Name'}<input ref={editRef} aria-label={editor?.type==='new'?'Project name':'New name'} value={draft} maxLength={90} onChange={e=>setDraft(e.target.value)} placeholder="e.g. Website redesign"/></label>{editor?.type==='new'&&<p className="sc-project-note">This is a browser workspace. Generated source lives in the project builder; no access to your local folders is granted.</p>}{error&&<p role="alert">{error}</p>}<div><button type="button" onClick={()=>setEditor(null)}>Cancel</button><button type="submit" disabled={!draft.trim()}><Check size={14}/>{editor?.type==='new'?'Create project':'Save'}</button></div></form></dialog>
    </div>
    <dialog ref={lockDialog} aria-label="Lock this chat?" className="sc-project-modal sc-lock-dialog" onCancel={e=>{e.preventDefault();setLockCandidate(null)}}><div className="sc-inline-editor"><h2 className="text-lg font-semibold tracking-tight">Lock this chat?</h2><p className="text-sm text-slate-600 leading-relaxed">This chat will be hidden from recent chats and search. Find it anytime in Projects → Locked chats.</p><p className="text-xs text-slate-500">This does not password-protect or encrypt the chat.</p><div><button type="button" onClick={()=>setLockCandidate(null)}>Cancel</button><button type="submit" onClick={()=>{if(lockCandidate)lockChat(lockCandidate,true);setLockCandidate(null)}}>Lock chat</button></div></div></dialog>
    <div className="sc-sidebar-footer"><button aria-label="Provider settings" onClick={()=>{onSettings();setIsMobileOpen(false)}} title="Settings"><Settings size={17}/><span>Settings</span></button><div className="sc-local-badge"><span/> Local workspace</div></div>
   </aside>
   {popup}
 </>;
}
