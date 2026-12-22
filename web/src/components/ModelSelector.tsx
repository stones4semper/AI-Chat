import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check, Cpu, Sparkles, Zap, Brain, Database } from 'lucide-react';
import type { OllamaModel } from '@/types';

interface ModelSelectorProps {
  currentModel: string;
  onModelChange: (model: string, manual?:boolean) => void;
  allowManual?:boolean;
  manualModel?:boolean;
  className?: string;
  onRefresh: () => Promise<OllamaModel[]>;
}

const ModelSelector: React.FC<ModelSelectorProps> = ({
  currentModel,
  onModelChange,
  onRefresh,
  allowManual=false,
  manualModel=false,
  className = ''
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [manualId,setManualId]=useState('');
  const [models, setModels] = useState<OllamaModel[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const menuRef=useRef<HTMLDivElement>(null);
  const buttonRef=useRef<HTMLButtonElement>(null);
  const [menuBounds,setMenuBounds]=useState<React.CSSProperties>({});

  // Get model icon
  const getModelIcon = (modelName: string) => {
    const name = modelName.toLowerCase();
    if (name.includes('qwen')) return <Sparkles size={14} />;
    if (name.includes('llama')) return <Brain size={14} />;
    if (name.includes('mistral')) return <Zap size={14} />;
    if (name.includes('gemma')) return <Database size={14} />;
    return <Cpu size={14} />;
  };

  // Get model display name
  const getModelDisplayName = (modelName:string)=>modelName || 'Select model';

  // Get model color
  const getModelColor = (modelName: string) => {
    const name = modelName.toLowerCase();
    if (name.includes('qwen')) return 'text-blue-600 bg-blue-50 border-blue-200';
    if (name.includes('llama')) return 'text-purple-600 bg-purple-50 border-purple-200';
    if (name.includes('mistral')) return 'text-orange-600 bg-orange-50 border-orange-200';
    if (name.includes('gemma')) return 'text-green-600 bg-green-50 border-green-200';
    return 'text-gray-600 bg-gray-50 border-gray-200';
  };

  // Load available models
  const loadModels = async () => {
    setIsLoading(true);
    try {
      const availableModels = await onRefresh();
      setModels(availableModels);
    } catch (error) {
      console.error('Failed to load models:', error);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadModels();
  }, []);

  // The backdrop-filter header and scrolling chat establish independent stacking
  // contexts. Portal to the document and anchor in viewport coordinates.
  const positionMenu=()=>{
    const rect=buttonRef.current?.getBoundingClientRect();
    if(!rect)return;
    const width=Math.min(Math.max(280,rect.width),Math.max(120,window.innerWidth-16));
    const left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8));
    const below=window.innerHeight-rect.bottom-16;
    const above=rect.top-16;
    const upward=below<160&&above>below;
    setMenuBounds({position:'fixed',left,width,maxHeight:Math.max(80,Math.min(420,upward?above:below)),
      ...(upward?{bottom:window.innerHeight-rect.top+8}:{top:rect.bottom+8})});
  };
  useEffect(()=>{
    if(!isOpen)return;
    positionMenu();
    window.addEventListener('resize',positionMenu);
    window.addEventListener('scroll',positionMenu,true);
    const outside=(event:MouseEvent)=>{
      const target=event.target as Node;
      if(!dropdownRef.current?.contains(target)&&!menuRef.current?.contains(target))setIsOpen(false);
    };
    const key=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){setIsOpen(false);buttonRef.current?.focus();}
    };
    document.addEventListener('mousedown',outside);
    document.addEventListener('keydown',key);
    return()=>{window.removeEventListener('resize',positionMenu);window.removeEventListener('scroll',positionMenu,true);
      document.removeEventListener('mousedown',outside);document.removeEventListener('keydown',key);};
  },[isOpen]);


  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      <button
        ref={buttonRef}
        type="button"
        aria-label="Select model"
        aria-expanded={isOpen}
        aria-controls={isOpen?'installed-model-menu':undefined}
        onClick={() => {
          if (!isOpen) {positionMenu();void loadModels();}
          setIsOpen(!isOpen);
        }}
        className={`
          flex items-center gap-2 px-3 py-1.5 rounded-xl
          border transition-all duration-200
          ${getModelColor(currentModel)}
          hover:shadow-premium-sm
          ${isOpen ? 'ring-2 ring-offset-2 ring-[#0f766e]/20' : ''}
        `}
        disabled={isLoading}
      >
        {getModelIcon(currentModel)}
        <span className="text-xs font-medium max-w-[180px] truncate" title={currentModel}>
          {getModelDisplayName(currentModel)}{manualModel?' (manual)':''}
        </span>
        <ChevronDown 
          size={12} 
          className={`
            transition-transform duration-200
            ${isOpen ? 'rotate-180' : ''}
          `}
        />
        {isLoading && (
          <div className="w-3 h-3 border-2 border-[#0f766e]/30 border-t-[#0f766e] rounded-full animate-spin" />
        )}
      </button>

      {/* Dropdown */}
      {isOpen && createPortal(
        <div id="installed-model-menu" ref={menuRef} role="group" aria-label="Installed models" style={menuBounds} className="flex flex-col bg-white rounded-xl shadow-premium-lg border border-[#0f766e]/10 overflow-hidden z-[90]">
          <div className="p-2 border-b border-[#0f766e]/10 bg-[#0f766e]/5">
            <p className="text-[10px] font-medium text-[#0f766e]/60 uppercase tracking-wider px-2">
              Available Models
            </p>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto py-1">
            {models.length === 0 ? (
              <div className="px-4 py-3 text-sm text-gray-500 text-center">
                No installed models found. Refresh when Ollama is ready.
              </div>
            ) : (
              models.map((model) => {
                const isActive = model.name === currentModel;
                const modelColor = getModelColor(model.name);
                
                return (
                  <button
                    key={model.name}
                    type="button"
                    aria-label={model.name}
                    aria-pressed={isActive}
                    onClick={() => {
                      onModelChange(model.name);
                      setIsOpen(false);
                    }}
                    className={`
                      w-full flex items-center gap-3 px-4 py-2.5
                      hover:bg-[#0f766e]/5 transition-colors duration-150
                      ${isActive ? 'bg-[#0f766e]/10' : ''}
                    `}
                  >
                    <div className={`
                      p-1.5 rounded-lg border
                      ${isActive ? modelColor : 'bg-gray-50 border-gray-200'}
                    `}>
                      {getModelIcon(model.name)}
                    </div>
                    <div className="flex-1 min-w-0 text-left">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium break-all text-gray-900">
                          {getModelDisplayName(model.name)}
                        </span>
                        {isActive && (
                          <Check size={12} className="text-[#0f766e]" />
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-[10px] text-gray-400">
                        <span>{model.details?.parameter_size || 'Unknown size'}</span>
                        <span>·</span>
                        <span>{model.details?.quantization_level || 'Default'}</span>
                      </div>
                    </div>
                    {model.details?.family && (
                      <span className="text-[8px] font-medium text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">
                        {model.details.family}
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
          {allowManual&&<div className="p-2 border-t border-gray-200 space-y-1"><label className="text-xs text-gray-600 block">Exact cloud model ID (manual, not verified)<input aria-label="Manual cloud model ID" value={manualId} onChange={e=>setManualId(e.target.value)} maxLength={256} placeholder="Provider model ID" className="block w-full border rounded-md p-1.5 mt-1"/></label><button type="button" disabled={!manualId.trim()||/[\x00-\x1f]/.test(manualId)} onClick={()=>{onModelChange(manualId.trim(),true);setIsOpen(false);}} className="w-full rounded-md py-1 text-xs bg-gray-800 text-white disabled:opacity-50">Use exact model ID</button></div>}
          <div className="p-2 border-t border-[#0f766e]/10 bg-[#0f766e]/5">
            <button
              onClick={() => {
                void loadModels();
              }}
              className="w-full text-xs text-[#0f766e]/60 hover:text-[#0f766e] text-center py-1"
            >
              Refresh Models
            </button>
          </div>
        </div>,document.body
      )}
    </div>
  );
};

export default ModelSelector;