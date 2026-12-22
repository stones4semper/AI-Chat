import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Sparkles, AlertCircle, Loader2, Star } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import ChatInterface from '@/components/ChatInterface';
import LoadingScreen from '@/components/LoadingScreen';
import Logo from '@/components/Logo';
import ModelSelector from '@/components/ModelSelector';
import {ProviderSettings} from '@/components/ProviderSettings';
import {PROVIDERS,getProvider,normalizeProvider,isCloud} from '@/services/providers';
import type {ProviderId} from '@/services/providers';
import ConnectionStatus from '@/components/ConnectionStatus';
import { StyleToneSelector } from '@/components/StyleToneSelector';
import { StarredDrawer } from '@/components/StarredDrawer';
import { ChatProvider, useChat } from '@/context/ChatContext';
import { useOllama } from '@/hooks/useOllama';
import { buildSystemPrompt } from '@/services/ollama';
import { preferredModel } from '@/services/model-selection';
import type { Message, Attachment } from '@/types';

const ChatApp: React.FC = () => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [settingsOpen,setSettingsOpen]=useState(false);
  const [pendingProvider,setPendingProvider]=useState<ProviderId|null>(null);
  const [isInitialized, setIsInitialized] = useState(false);
  const [isStarredDrawerOpen, setIsStarredDrawerOpen] = useState(false);
  const isProcessing = useRef(false);
  const [activeResponseId,setActiveResponseId]=useState<string|null>(null);
  
  const { 
    chats,
    storageError,
    currentChat, 
    currentChatId,
    addMessage, 
    updateMessage,
    changeModel,
    changeProvider,
    setLoading,
    isLoading,
    truncateMessages,
    createNewChat,
    selectChat,
    setChatTone,
    setChatVerbosity,
    setChatSystemPrompt
  } = useChat();

  const totalStarredCount = chats.filter(chat=>!chat.locked).reduce(
    (acc, chat) => acc + chat.messages.filter(m => m.starred).length,
    0
  );
  
  const provider=normalizeProvider(currentChat?.provider);
  const { 
    isLoading: ollamaLoading, 
    error, 
    contextNotice,
    isConnected, 
    availableModels,
    checkConnection,
    sendMessage,
    stopGeneration,
    refreshModels
  } = useOllama(provider);

  // Initialize app
  useEffect(() => {
    const initializeApp = async () => {
      console.log('🚀 Initializing app...');
      await checkConnection();
      setIsInitialized(true);
      console.log('✅ App initialized');
    };
    
    initializeApp();
    
    const interval = !isCloud(provider)?setInterval(() => { void checkConnection(); }, 30000):undefined;
    return () => { if(interval)clearInterval(interval); };
  }, [checkConnection, provider]);

  // Sync loading states
  useEffect(() => {
    setLoading(ollamaLoading);
  }, [ollamaLoading, setLoading]);

  // Auto-create first chat if none exists
  useEffect(() => {
    if (isInitialized && chats.length === 0 && isConnected && availableModels.length > 0) {
      console.log('📝 Creating first chat...');
      const defaultModel = preferredModel(availableModels);
      createNewChat(defaultModel,provider);
    }
  }, [isInitialized, chats.length, isConnected, availableModels, createNewChat, provider]);

  useEffect(()=>{
    if(currentChatId&&currentChat&&availableModels.length&&(!currentChat.model||(!currentChat.messages.length&&!currentChat.manualModel&&!availableModels.includes(currentChat.model)))){
      changeModel(currentChatId,preferredModel(availableModels));
    }
  },[currentChatId,currentChat,availableModels,changeModel]);

  const handleModelChange = useCallback((model: string,manual=false) => {
    if (currentChatId) {
      console.log(`🔄 Changing model to: ${model}`);
      changeModel(currentChatId, model,manual);
    }
  }, [currentChatId, changeModel]);

  const handleStopGeneration = useCallback(() => {
    console.log('🛑 Stop generation requested');
    stopGeneration();
  }, [stopGeneration]);

  const handleSendMessage = useCallback(async (
    content: string, 
    editMessageId?: string,
    replyToId?: string,
    attachments?: Attachment[],
    images?: string[]
  ) => {
    // Prevent double submission
    if (isProcessing.current) {
      console.log('⏳ Already processing a message, please wait...');
      return;
    }

    if (!currentChatId || !currentChat) {
      console.warn('⚠️ No active chat to send message');
      return;
    }

    if (!content || content.trim() === '') {
      console.warn('⚠️ Empty message');
      return;
    }

    console.log(`📤 Sending message: "${content.slice(0, 50)}..."`);
    isProcessing.current = true;

    const assistantMessageId = `assistant_${Date.now()}`;

    try {
      let messagesToSend: Message[] = [];

      // Handle edit mode
      if (editMessageId) {
        const messageIndex = currentChat.messages.findIndex(m => m.id === editMessageId);
        if (messageIndex === -1) {
          isProcessing.current = false;
          return;
        }
        
        truncateMessages(currentChatId, messageIndex);
        
        const updatedUserMessage: Message = {
          ...currentChat.messages[messageIndex],
          content: content,
          edited: true,
          timestamp: new Date(),
          attachments: attachments && attachments.length > 0 ? attachments : currentChat.messages[messageIndex].attachments,
          images: images && images.length > 0 ? images : currentChat.messages[messageIndex].images
        };
        addMessage(currentChatId, updatedUserMessage);

        messagesToSend = [
          ...currentChat.messages.slice(0, messageIndex),
          updatedUserMessage
        ];
      } else {
        const userMessage: Message = {
          id: `user_${Date.now()}`,
          role: 'user',
          content: content,
          timestamp: new Date(),
          replyToId: replyToId || undefined,
          attachments: attachments && attachments.length > 0 ? attachments : undefined,
          images: images && images.length > 0 ? images : undefined
        };
        addMessage(currentChatId, userMessage);

        messagesToSend = [...currentChat.messages, userMessage];
      }

      const model = currentChat.model || preferredModel(availableModels);
      
      const assistantMessage: Message = {
        id: assistantMessageId,
        role: 'assistant',
        model,provider,
        content: '',
        timestamp: new Date()
      };
      
      addMessage(currentChatId, assistantMessage);
      setActiveResponseId(assistantMessageId);

      console.log(`🤖 Generating response with model: ${model}`);
      
      let fullResponse = '';
      const systemPrompt = buildSystemPrompt(
        currentChat.systemPrompt,
        currentChat.tone,
        currentChat.verbosity
      );

      await sendMessage(
        messagesToSend,
        model,
        (chunk) => {
          fullResponse += chunk;
          updateMessage(currentChatId, assistantMessageId, fullResponse);
        },
        systemPrompt,undefined,!!currentChat.manualModel
      );
      
      console.log('✅ Message sent successfully');
      
    } catch (error) {
      // Check if it was stopped by user
      if (error instanceof Error && error.message === 'Generation stopped by user') {
        console.log('🛑 Generation stopped by user');
        updateMessage(currentChatId, assistantMessageId, '⏹️ Generation stopped by user');
      } else {
        console.error('❌ Error sending message:', error);
        const errorMsg = error instanceof Error ? error.message : 'Failed to get response';
        updateMessage(currentChatId, assistantMessageId, `❌ Error: ${errorMsg}`);
      }
    } finally {
      isProcessing.current = false;
      setActiveResponseId(null);
    }
  }, [currentChatId, currentChat, addMessage, updateMessage, sendMessage, truncateMessages, availableModels,provider]);

  const handleRegenerateMessage = useCallback(async (messageId: string) => {
    if (isProcessing.current) {
      console.log('⏳ Already processing a message, please wait...');
      return;
    }

    if (!currentChatId || !currentChat) {
      console.warn('⚠️ No active chat to regenerate');
      return;
    }

    console.log(`🔄 Regenerating message: ${messageId}`);
    isProcessing.current = true;

    const newAssistantId = `assistant_${Date.now()}`;

    try {
      const assistantIndex = currentChat.messages.findIndex(m => m.id === messageId);
      if (assistantIndex === -1) {
        isProcessing.current = false;
        return;
      }

      const userMessage = currentChat.messages[assistantIndex - 1];
      if (!userMessage || userMessage.role !== 'user') {
        console.error('❌ No user message found before assistant message');
        isProcessing.current = false;
        return;
      }

      truncateMessages(currentChatId, assistantIndex);

      const model = currentChat.model || preferredModel(availableModels);
      const newAssistant: Message = {
        id: newAssistantId,
        role: 'assistant',
        model,provider,
        content: '',
        timestamp: new Date()
      };
      addMessage(currentChatId, newAssistant);
      setActiveResponseId(newAssistantId);

      const messagesToSend = [
        ...currentChat.messages.slice(0, assistantIndex)
      ];

      console.log(`🤖 Regenerating response with model: ${model}`);
      
      let fullResponse = '';
      const systemPrompt = buildSystemPrompt(
        currentChat.systemPrompt,
        currentChat.tone,
        currentChat.verbosity
      );

      await sendMessage(
        messagesToSend,
        model,
        (chunk) => {
          fullResponse += chunk;
          updateMessage(currentChatId, newAssistantId, fullResponse);
        },
        systemPrompt,undefined,!!currentChat.manualModel
      );
      
      console.log('✅ Message regenerated successfully');
    } catch (error) {
      if (error instanceof Error && error.message === 'Generation stopped by user') {
        console.log('🛑 Regeneration stopped by user');
      } else {
        console.error('❌ Error regenerating message:', error);
        const errorMsg = error instanceof Error ? error.message : 'Failed to regenerate';
        updateMessage(currentChatId, newAssistantId, `❌ Error: ${errorMsg}`);
      }
    } finally {
      isProcessing.current = false;
      setActiveResponseId(null);
    }
  }, [currentChatId, currentChat, addMessage, updateMessage, sendMessage, truncateMessages, availableModels,provider]);

  const handleCreateNewChat = useCallback((groupId?:string) => {
    console.log('📝 Creating new chat...');
    const defaultModel = preferredModel(availableModels, currentChat?.model);
    createNewChat(defaultModel,provider,groupId);
    setIsMobileOpen(false);
  }, [availableModels, createNewChat, currentChat?.model, provider]);

  const switchProvider=(next:ProviderId)=>{
    if(next===provider||isProcessing.current||isLoading||ollamaLoading)return;
    if(isCloud(next)){setPendingProvider(next);return;}
    if(currentChatId)changeProvider(currentChatId,next);
    else createNewChat('',next);
  };
  const confirmProvider=(keepHistory:boolean)=>{
    if(!pendingProvider)return;
    if(keepHistory&&currentChatId)changeProvider(currentChatId,pendingProvider);
    else createNewChat('',pendingProvider);
    setPendingProvider(null);
  };

  // Loading state
  if (!isInitialized) {
    return <LoadingScreen isLoading={true} />;
  }

  const providerControls=<div className="sc-model-controls">
    <select aria-label="AI provider" value={provider} disabled={isLoading||ollamaLoading} onChange={e=>switchProvider(e.target.value as ProviderId)}>
      {PROVIDERS.map(p=><option key={p.id} value={p.id}>{p.name}{p.cloud?' (cloud)':''}</option>)}
    </select>
    {currentChat&&<ModelSelector key={provider} currentModel={currentChat.model||''} allowManual={isCloud(provider)} manualModel={currentChat.manualModel} onModelChange={handleModelChange} onRefresh={refreshModels}/>}
  </div>;
  return (
    <div className="sc-app">
      <Sidebar isMobileOpen={isMobileOpen} setIsMobileOpen={setIsMobileOpen} onNewChat={handleCreateNewChat} onSettings={()=>setSettingsOpen(true)}/>
      <main className="sc-main">
        <header className="sc-main-header">
          <div className="sc-header-title"><h1>{currentChat?.title||'New conversation'}</h1><span>{currentChat?.messages.length ? currentChat.messages.length+' messages':'Personal workspace'}</span></div>
          <div className="sc-header-actions">
            {!currentChat&&providerControls}
            {currentChat&&<StyleToneSelector currentTone={currentChat.tone||'default'} currentVerbosity={currentChat.verbosity||'balanced'} customSystemPrompt={currentChat.systemPrompt||''} onSelectTone={tone=>currentChatId&&setChatTone(currentChatId,tone)} onSelectVerbosity={verb=>currentChatId&&setChatVerbosity(currentChatId,verb)} onSaveSystemPrompt={prompt=>currentChatId&&setChatSystemPrompt(currentChatId,prompt)}/>}
            <button className="sc-icon" aria-label="View bookmarked messages" title="View bookmarked messages" onClick={()=>setIsStarredDrawerOpen(true)}><Star size={17} fill={totalStarredCount?'currentColor':'none'}/></button>
            <ConnectionStatus provider={provider} showDetails={true} isConnected={isConnected} availableModels={availableModels} error={error} onRefresh={async()=>{await checkConnection();await refreshModels();}}/>
          </div>
        </header>
        {isConnected&&currentChat?.model&&!currentChat.manualModel&&!availableModels.includes(currentChat.model)&&<p className="sc-notice" role="alert">Choose an installed model.</p>}
        <ProviderSettings activeProvider={provider} open={settingsOpen} onClose={()=>setSettingsOpen(false)} onChanged={()=>void refreshModels()}/>
        {pendingProvider&&<div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Confirm cloud provider"><section className="max-w-lg bg-white rounded-2xl shadow-2xl p-5"><h2 className="text-lg font-semibold text-[#0f766e]">Switch to {getProvider(pendingProvider).name}?</h2><p className="text-sm mt-2 text-gray-700">This cloud service will receive your prompts, relevant existing conversation history and attachments on future requests. API usage may incur charges. Choose whether to keep context; older messages beyond the context limit remain saved locally.</p><div className="flex flex-wrap gap-2 mt-4">{currentChat&&<button onClick={()=>confirmProvider(true)} className="px-3 py-2 bg-[#0f766e] text-white rounded-lg">Continue with history</button>}<button onClick={()=>confirmProvider(false)} className="px-3 py-2 border border-[#0f766e]/30 text-[#0f766e] rounded-lg">Start new chat</button><button onClick={()=>setPendingProvider(null)} className="px-3 py-2 border rounded-lg">Cancel</button></div></section></div>}
        {contextNotice&&<p role="status" className="px-4 py-2 text-xs bg-blue-50 text-blue-900">{contextNotice}</p>}
        {isCloud(provider)&&<p role="status" className="text-xs px-4 py-2 bg-amber-50 border-b border-amber-200 text-amber-900">{getProvider(provider).name} · Cloud mode: messages and attachments are sent externally. API charges may apply.</p>}
        {/* Main Content */}
        {storageError&&<p role="alert" className="px-4 py-2 text-sm bg-amber-50 border-b border-amber-200 text-amber-800">{storageError}</p>}
        <div className="flex-1 overflow-hidden">
          {currentChat ? (
            <ChatInterface
              messages={currentChat.messages}
              onSendMessage={handleSendMessage}
              onRegenerateMessage={handleRegenerateMessage}
              onStopGeneration={handleStopGeneration}
              isLoading={isProcessing.current || isLoading}
              activeResponseId={activeResponseId}
              chatId={currentChatId}
              availableModels={availableModels}
              provider={provider}
              composerControls={providerControls}
            />
          ) : (
            <div className="h-full flex items-center justify-center p-8">
              <div className="text-center max-w-md">
                <div className="flex justify-center mb-6">
                  <Logo size="xl" animated variant="icon" />
                </div>
                <h2 className="text-2xl font-bold text-[#0f766e] mb-2">
                  StoneContext AI
                </h2>
                <p className="text-[#0f766e]/70 mb-6 text-sm">
                  Your models, your projects, your personal AI workspace.
                </p>
                {isConnected ? (
                  <button
                    onClick={()=>handleCreateNewChat()}
                    className="inline-flex items-center gap-2 px-6 py-3 bg-[#0f766e] hover:bg-[#0f172a] text-white font-medium rounded-xl transition-all duration-200 shadow-premium-sm hover:shadow-premium text-sm"
                  >
                    <Sparkles size={16} />
                    Start New Chat
                  </button>
                ) : (
                  <div className="flex flex-col items-center gap-3">
                    <div className="flex items-center gap-2 text-amber-600 bg-amber-50 px-4 py-2 rounded-xl">
                      <AlertCircle size={16} />
                      <span className="text-sm">Connect an AI provider to get started.</span>
                    </div>
                    <button
                      onClick={async () => {
                        await checkConnection();
                        await refreshModels();
                      }}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 font-medium rounded-xl transition-all duration-200 text-sm"
                    >
                      <Loader2 size={14} className={isLoading ? 'animate-spin' : ''} />
                      Retry Connection
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </main>

      <StarredDrawer
        isOpen={isStarredDrawerOpen}
        onClose={() => setIsStarredDrawerOpen(false)}
        onJumpToMessage={(chatId, messageId) => {
          selectChat(chatId);
          setTimeout(() => {
            const el = document.getElementById(`message-${messageId}`);
            if (el) {
              el.scrollIntoView({ behavior: 'smooth', block: 'center' });
              el.classList.add('ring-2', 'ring-amber-400', 'ring-offset-2');
              setTimeout(() => {
                el.classList.remove('ring-2', 'ring-amber-400', 'ring-offset-2');
              }, 2000);
            }
          }, 300);
        }}
      />
    </div>
  );
};

// Main App Component with Loading Screen
const App: React.FC = () => {
  const [isAppLoading, setIsAppLoading] = useState(true);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsAppLoading(false);
    }, 1500);

    return () => clearTimeout(timer);
  }, []);

  if (isAppLoading) {
    return <LoadingScreen isLoading={true} />;
  }

  return (
    <ChatProvider>
      <ChatApp />
    </ChatProvider>
  );
};

export default App;