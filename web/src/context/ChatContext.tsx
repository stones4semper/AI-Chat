import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { normalizeProvider } from '@/services/providers';
import type {ProviderId} from '@/services/providers';
import type { Chat, Message, ResponseTone, ResponseVerbosity } from '@/types';

export interface WorkspaceGroup {id:string;name:string;pinned?:boolean;archived?:boolean;}
interface ChatContextType {
  groups:WorkspaceGroup[];
  createGroup:(name:string)=>string|null;
  renameGroup:(id:string,name:string)=>void;
  togglePinGroup:(id:string)=>void;
  archiveGroup:(id:string,archived:boolean)=>void;
  removeGroup:(id:string)=>void;
  moveChatToGroup:(chatId:string,groupId?:string)=>void;
  chats: Chat[];
  currentChatId: string | null;
  currentChat: Chat | undefined;
  isLoading: boolean;
  storageError: string;
  createNewChat: (model?: string, provider?: ProviderId, groupId?:string) => void;
  deleteChat: (id: string) => void;
  renameChat: (id: string, newTitle: string) => void;
  togglePinChat: (id: string) => void;
  archiveChat:(id:string,archived:boolean)=>void;
  lockChat:(id:string,locked:boolean)=>void;
  selectChat: (id: string) => void;
  changeModel: (chatId: string, model: string, manualModel?:boolean) => void;
  changeProvider: (chatId:string, provider:ProviderId) => void;
  addMessage: (chatId: string, message: Message) => void;
  updateMessage: (chatId: string, messageId: string, content: string) => void;
  deleteMessage: (chatId: string, messageId: string) => void;
  toggleStarMessage: (chatId: string, messageId: string) => void;
  addReaction: (chatId: string, messageId: string, emoji: string) => void;
  setFeedback: (chatId: string, messageId: string, feedback: 'like' | 'dislike' | null) => void;
  setChatTone: (chatId: string, tone: ResponseTone) => void;
  setChatVerbosity: (chatId: string, verbosity: ResponseVerbosity) => void;
  setChatSystemPrompt: (chatId: string, prompt: string) => void;
  updateMessageReasoning: (chatId: string, messageId: string, reasoning: string, duration?: number) => void;
  getMessages: (chatId: string) => Message[];
  truncateMessages: (chatId: string, index: number) => void;
  setLoading: (loading: boolean) => void;
  clearAllChats: () => void;
}

const ChatContext = createContext<ChatContextType | undefined>(undefined);

export const useChat = () => {
  const context = useContext(ChatContext);
  if (!context) {
    throw new Error('useChat must be used within a ChatProvider');
  }
  return context;
};

interface ChatProviderProps {
  children: React.ReactNode;
}

export const ChatProvider: React.FC<ChatProviderProps> = ({ children }) => {
  const [storageError,setStorageError]=useState('');
  const storageBlocked=useRef(false);
  const [chats, setChats] = useState<Chat[]>(() => {
    let saved: string|null;
    try { saved=localStorage.getItem('chats'); } catch { storageBlocked.current=true; return []; }
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        return parsed.map((chat: any) => ({
          ...chat,
          provider:normalizeProvider(chat.provider),
          tone: (chat.tone as string) === "customs" ? "custom" : chat.tone,
          createdAt: new Date(chat.createdAt),
          updatedAt: new Date(chat.updatedAt),
          messages: chat.messages.map((msg: any) => ({
            ...msg,
            timestamp: new Date(msg.timestamp)
          }))
        }));
      } catch {
        storageBlocked.current=true; return [];
      }
    }
    return [];
  });

  const groupStorageBlocked=useRef(false);
  const [groups,setGroups]=useState<WorkspaceGroup[]>(()=>{
    try{const data=JSON.parse(localStorage.getItem('stonecontext-workspaces-v1')||'[]');if(!Array.isArray(data)||data.length>100||data.some(g=>!g||typeof g.id!=='string'||typeof g.name!=='string'))throw new Error('Invalid project groups');return data;}catch{groupStorageBlocked.current=true;return [];}
  });
  const [groupStorageError,setGroupStorageError]=useState('');
  useEffect(()=>{if(groupStorageBlocked.current){setGroupStorageError('Existing project groups cannot be read; they will not be overwritten.');return;}try{localStorage.setItem('stonecontext-workspaces-v1',JSON.stringify(groups));setGroupStorageError('');}catch{setGroupStorageError('Project groups could not be saved locally.');}},[groups]);
  const createGroup=useCallback((name:string)=>{
    const clean=name.trim().slice(0,90);if(!clean||groups.length>=100)return null;
    const id=globalThis.crypto?.randomUUID?.()||Date.now().toString()+'-'+Math.random().toString(36).slice(2);
    setGroups(prev=>[...prev,{id,name:clean}]);return id;
  },[groups.length]);
  const renameGroup=useCallback((id:string,name:string)=>{const clean=name.trim().slice(0,90);if(clean)setGroups(prev=>prev.map(g=>g.id===id?{...g,name:clean}:g));},[]);
  const togglePinGroup=useCallback((id:string)=>setGroups(prev=>prev.map(g=>g.id===id?{...g,pinned:!g.pinned}:g)),[]);
  const archiveGroup=useCallback((id:string,archived:boolean)=>setGroups(prev=>prev.map(g=>g.id===id?{...g,archived}:g)),[]);
  const removeGroup=useCallback((id:string)=>{setGroups(prev=>prev.filter(g=>g.id!==id));setChats(prev=>prev.map(c=>c.folderId===id?{...c,folderId:undefined}:c));},[]);
  const moveChatToGroup=useCallback((chatId:string,groupId?:string)=>{setChats(prev=>prev.map(c=>c.id===chatId?{...c,folderId:groupId}:c));},[]);
  const [currentChatId, setCurrentChatId] = useState<string | null>(() => {
    return chats.find(c=>!c.locked&&!c.archived)?.id ?? null;
  });

  const [isLoading, setIsLoading] = useState(false);

  const currentChat = chats.find(chat => chat.id === currentChatId);

  useEffect(() => {
    if(storageBlocked.current){setStorageError('Existing conversation history cannot be read. Writes are disabled to protect it; this session is temporary.');return;}
    try { localStorage.setItem('chats', JSON.stringify(chats)); setStorageError(''); }
    catch {setStorageError('Conversation history could not be saved. Storage may be full or disabled; export important chats before leaving.');}
  }, [chats]);

  const createNewChat = useCallback((model: string = '', provider:ProviderId='ollama', groupId?:string) => {
    const newChat: Chat = {
      id: globalThis.crypto?.randomUUID?.() || Date.now().toString()+'-'+Math.random().toString(36).slice(2),
      title: 'New Conversation',
      messages: [],
      pinned: false,
      model: model,
      provider,
      folderId:groupId,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    setChats(prev => [newChat, ...prev]);
    setCurrentChatId(newChat.id);
  }, []);

  const deleteChat = useCallback((id: string) => {
    setChats(prev => prev.filter(chat => chat.id !== id));
    if (currentChatId === id) {
      const remaining = chats.filter(chat => chat.id !== id&&!chat.locked&&!chat.archived);
      setCurrentChatId(remaining.length > 0 ? remaining[0].id : null);
    }
  }, [currentChatId, chats]);

  const renameChat = useCallback((id: string, newTitle: string) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === id) {
        return {
          ...chat,
          title: newTitle.trim() || 'Untitled',
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const togglePinChat = useCallback((id: string) => {
    setChats(prev => {
      const updatedChats = prev.map(chat => {
        if (chat.id === id) {
          return {
            ...chat,
            pinned: !chat.pinned,
            updatedAt: new Date()
          };
        }
        return chat;
      });
      
      return updatedChats.sort((a, b) => {
        if (a.pinned && !b.pinned) return -1;
        if (!a.pinned && b.pinned) return 1;
        return b.updatedAt.getTime() - a.updatedAt.getTime();
      });
    });
  }, []);

  const archiveChat=useCallback((id:string,archived:boolean)=>{
    setChats(prev=>prev.map(chat=>chat.id===id?{...chat,archived,updatedAt:new Date()}:chat));
  },[]);
  const lockChat=useCallback((id:string,locked:boolean)=>{
    setChats(prev=>prev.map(chat=>chat.id===id?{...chat,locked}:chat));
    if(locked&&currentChatId===id)setCurrentChatId(chats.find(c=>c.id!==id&&!c.locked&&!c.archived)?.id??null);
  },[chats,currentChatId]);
  const selectChat = useCallback((id: string) => {
    setCurrentChatId(id);
  }, []);

  const changeProvider=useCallback((chatId:string,provider:ProviderId)=>{
    setChats(prev=>prev.map(chat=>chat.id===chatId?{...chat,provider,model:'',manualModel:false,updatedAt:new Date()}:chat));
  },[]);
  const changeModel = useCallback((chatId: string, model: string,manualModel=false) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          model: model,
          manualModel,
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const addMessage = useCallback((chatId: string, message: Message) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        // Auto-generate title from first user message
        let newTitle = chat.title;
        if (chat.messages.length === 0 && message.role === 'user') {
          newTitle = message.content.slice(0, 30) + (message.content.length > 30 ? '...' : '');
        }
        return {
          ...chat,
          messages: [...chat.messages, message],
          title: newTitle,
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const updateMessage = useCallback((chatId: string, messageId: string, content: string) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        const messages = chat.messages.map(msg => {
          if (msg.id === messageId) {
            return { ...msg, content };
          }
          return msg;
        });
        return {
          ...chat,
          messages,
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const deleteMessage = useCallback((chatId: string, messageId: string) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.filter(m => m.id !== messageId),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const getMessages = useCallback((chatId: string) => {
    const chat = chats.find(c => c.id === chatId);
    return chat ? chat.messages : [];
  }, [chats]);

  const toggleStarMessage = useCallback((chatId: string, messageId: string) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.map(m => m.id === messageId ? { ...m, starred: !m.starred } : m),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const addReaction = useCallback((chatId: string, messageId: string, emoji: string) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.map(m => {
            if (m.id !== messageId) return m;
            const currentReactions = { ...(m.reactions || {}) };
            const userReactions = [...(m.userReactions || [])];
            
            if (userReactions.includes(emoji)) {
              // Toggle off
              currentReactions[emoji] = Math.max(0, (currentReactions[emoji] || 1) - 1);
              if (currentReactions[emoji] === 0) delete currentReactions[emoji];
              return {
                ...m,
                reactions: currentReactions,
                userReactions: userReactions.filter(r => r !== emoji)
              };
            } else {
              // Add reaction
              currentReactions[emoji] = (currentReactions[emoji] || 0) + 1;
              return {
                ...m,
                reactions: currentReactions,
                userReactions: [...userReactions, emoji]
              };
            }
          }),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const setFeedback = useCallback((chatId: string, messageId: string, feedback: 'like' | 'dislike' | null) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.map(m => m.id === messageId ? { ...m, userFeedback: feedback } : m),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const setChatTone = useCallback((chatId: string, tone: ResponseTone) => {
    setChats(prev => prev.map(chat => chat.id === chatId ? { ...chat, tone, updatedAt: new Date() } : chat));
  }, []);

  const setChatVerbosity = useCallback((chatId: string, verbosity: ResponseVerbosity) => {
    setChats(prev => prev.map(chat => chat.id === chatId ? { ...chat, verbosity, updatedAt: new Date() } : chat));
  }, []);

  const setChatSystemPrompt = useCallback((chatId: string, prompt: string) => {
    setChats(prev => prev.map(chat => chat.id === chatId ? { ...chat, systemPrompt: prompt, updatedAt: new Date() } : chat));
  }, []);

  const updateMessageReasoning = useCallback((chatId: string, messageId: string, reasoning: string, duration?: number) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.map(m => m.id === messageId ? { ...m, reasoning, reasoningDuration: duration } : m),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const truncateMessages = useCallback((chatId: string, index: number) => {
    setChats(prev => prev.map(chat => {
      if (chat.id === chatId) {
        return {
          ...chat,
          messages: chat.messages.slice(0, index),
          updatedAt: new Date()
        };
      }
      return chat;
    }));
  }, []);

  const setLoading = useCallback((loading: boolean) => {
    setIsLoading(loading);
  }, []);

  const clearAllChats = useCallback(() => {
    if (window.confirm('Delete all chats?')) {
      setChats([]);
      setCurrentChatId(null);
    }
  }, []);

  const value = {
    chats,
    currentChatId,
    currentChat,
    isLoading,
    storageError:storageError||groupStorageError,
    groups,createGroup,renameGroup,togglePinGroup,archiveGroup,removeGroup,moveChatToGroup,
    createNewChat,
    deleteChat,
    renameChat,
    togglePinChat,
    archiveChat,
    lockChat,
    selectChat,
    changeModel,
    changeProvider,
    addMessage,
    updateMessage,
    deleteMessage,
    toggleStarMessage,
    addReaction,
    setFeedback,
    setChatTone,
    setChatVerbosity,
    setChatSystemPrompt,
    updateMessageReasoning,
    getMessages,
    truncateMessages,
    setLoading,
    clearAllChats
  };

  return (
    <ChatContext.Provider value={value}>
      {children}
    </ChatContext.Provider>
  );
};