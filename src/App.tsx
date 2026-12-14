import React, { useState, useEffect, useRef } from 'react';
import { 
  Heart, 
  Sparkles, 
  ShieldCheck, 
  Clock, 
  BookOpen, 
  RotateCcw, 
  Send, 
  Menu, 
  X, 
  Wind, 
  Flame, 
  UserCheck, 
  Database,
  FileText,
  ArrowRight,
  Compass
} from 'lucide-react';

interface Message {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

interface UserProfile {
  habit: string;
  stage: string;
}

interface ResearchQueryItem {
  id: string;
  query: string;
  timestamp: string;
  userProfile?: {
    habit: string;
    stage: string;
  };
}

export default function App() {
  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'assistant',
      content: "Hello. Take a slow, deep breath, and welcome. Whether you are still smoking or vaping right now, exploring your options, or working through a difficult moment, you are in a safe, completely judgment-free space.\n\nTake all the time you need. How are you feeling today?",
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    }
  ]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfile>(() => {
    const saved = localStorage.getItem('breathe_free_profile');
    return saved ? JSON.parse(saved) : { habit: 'Not specified', stage: 'Still using & exploring' };
  });
  
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [showResearchModal, setShowResearchModal] = useState(false);
  const [showHowItWorksModal, setShowHowItWorksModal] = useState(false);
  const [researchQueries, setResearchQueries] = useState<ResearchQueryItem[]>([]);
  const [researchLoading, setResearchLoading] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'mindset' | 'timer' | 'breathing'>('mindset');
  
  // Freedom Timer state
  const [finalDose, setFinalDose] = useState<string | null>(() => {
    return localStorage.getItem('breathe_free_final_dose');
  });
  const [showDoseModal, setShowDoseModal] = useState(false);
  
  // Breathing exercise state
  const [breathingActive, setBreathingActive] = useState(false);
  const [breathPhase, setBreathPhase] = useState<'Inhale (4s)' | 'Hold (7s)' | 'Exhale (8s)'>('Inhale (4s)');
  const [breathCount, setBreathCount] = useState(4);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    localStorage.setItem('breathe_free_messages', JSON.stringify(messages));
  }, [messages]);

  useEffect(() => {
    localStorage.setItem('breathe_free_profile', JSON.stringify(userProfile));
  }, [userProfile]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isLoading]);

  // Breathing timer effect
  useEffect(() => {
    if (!breathingActive) return;
    let timer: NodeJS.Timeout;
    const cycle = () => {
      setBreathPhase('Inhale (4s)');
      setBreathCount(4);
      timer = setTimeout(() => {
        setBreathPhase('Hold (7s)');
        setBreathCount(7);
        timer = setTimeout(() => {
          setBreathPhase('Exhale (8s)');
          setBreathCount(8);
          timer = setTimeout(cycle, 8000);
        }, 7000);
      }, 4000);
    };
    cycle();
    return () => clearTimeout(timer);
  }, [breathingActive]);

  const fetchResearchQueries = async () => {
    setResearchLoading(true);
    try {
      const res = await fetch('/api/research/queries');
      const data = await res.json();
      if (res.ok) {
        setResearchQueries(data.queries || []);
      }
    } catch (err) {
      console.error('Failed to fetch research queries:', err);
    } finally {
      setResearchLoading(false);
    }
    setShowResearchModal(true);
  };

  const handleSend = async (textToSend?: string) => {
    const query = textToSend || input;
    if (!query.trim() || isLoading) return;

    const userMsg: Message = {
      role: 'user',
      content: query.trim(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    const updatedMessages = [...messages, userMsg];
    setMessages(updatedMessages);
    if (!textToSend) setInput('');
    setIsLoading(true);

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: updatedMessages.map(m => ({ role: m.role, content: m.content })),
          userProfile
        })
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error((errData as any).error || 'Failed to generate response');
      }

      const contentType = response.headers.get('content-type') || '';

      if (contentType.includes('application/json')) {
        const data = await response.json();
        const replyText = data.reply || '';
        setMessages(prev => [...prev, {
          role: 'assistant',
          content: replyText,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);
      } else {
        const reader = response.body?.getReader();
        if (!reader) throw new Error('No response body reader available');

        const decoder = new TextDecoder();
        let assistantContent = '';

        setMessages(prev => [...prev, {
          role: 'assistant',
          content: '',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }]);

        let buffer = '';
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';

          for (const line of lines) {
            const trimmed = line.trim();
            if (!trimmed) continue;

            let dataStr = trimmed;
            if (trimmed.startsWith('data:')) {
              dataStr = trimmed.replace(/^data:\s*/, '');
            }
            if (dataStr === '[DONE]') break;

            try {
              const parsed = JSON.parse(dataStr);
              const choice = parsed.choices?.[0];
              const delta = choice?.delta;

              if (choice?.finish_reason === 'length') {
                console.warn('Stream completion finished due to token length limit (finish_reason: length)');
              }

              if (delta) {
                const contentChunk = delta.content || '';
                if (contentChunk) {
                  assistantContent += contentChunk;
                  setMessages(prev => {
                    const copy = [...prev];
                    copy[copy.length - 1] = {
                      ...copy[copy.length - 1],
                      content: assistantContent
                    };
                    return copy;
                  });
                }
              } else if (parsed.reply) {
                assistantContent = parsed.reply;
                setMessages(prev => {
                  const copy = [...prev];
                  copy[copy.length - 1] = {
                    ...copy[copy.length - 1],
                    content: assistantContent
                  };
                  return copy;
                });
              }
            } catch (parseErr) {
              if (!dataStr.startsWith(':')) {
                assistantContent += dataStr;
                setMessages(prev => {
                  const copy = [...prev];
                  copy[copy.length - 1] = {
                    ...copy[copy.length - 1],
                    content: assistantContent
                  };
                  return copy;
                });
              }
            }
          }
        }
      }

    } catch (err: any) {
      const errorMsg: Message = {
        role: 'assistant',
        content: err.message || "I am feeling a slight connection pause right now. Please take a deep breath and share your thought with me again—I am right here with you.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages(prev => [...prev, errorMsg]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleStartFresh = () => {
    if (window.confirm("Would you like to start a fresh session? Your previous conversation history will be cleared.")) {
      const freshMsg: Message = {
        role: 'assistant',
        content: "We have a clean slate. Whenever you are ready, share what's on your mind. There is no rush and no pressure here.",
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      };
      setMessages([freshMsg]);
      localStorage.removeItem('breathe_free_messages');
    }
  };

  const handleLogFinalDose = () => {
    const now = new Date().toISOString();
    localStorage.setItem('breathe_free_final_dose', now);
    setFinalDose(now);
    setShowDoseModal(false);
  };

  const handleResetFinalDose = () => {
    if (window.confirm("Reset your freedom timer? Remember, slips or resets do not erase your wisdom. Would you like to record a new starting point?")) {
      localStorage.removeItem('breathe_free_final_dose');
      setFinalDose(null);
    }
  };

  const getTimeFree = (doseIso: string) => {
    const diff = Date.now() - new Date(doseIso).getTime();
    if (diff < 0) return 'Just started';
    const hours = Math.floor(diff / (1000 * 60 * 60));
    const days = Math.floor(hours / 24);
    const remHours = hours % 24;
    const minutes = Math.floor((diff / (1000 * 60)) % 60);

    if (days === 0 && hours === 0) {
      return `${minutes} minute${minutes !== 1 ? 's' : ''}`;
    }
    if (days === 0) {
      return `${hours} hour${hours !== 1 ? 's' : ''} ${minutes}m`;
    }
    return `${days} day${days !== 1 ? 's' : ''}, ${remHours} hr${remHours !== 1 ? 's' : ''}`;
  };

  const starterChips = [
    "I'm stressed and craving right now",
    "I only vape—why is it so hard to stop?",
    "I cut down to 3 cigarettes + vape, is that okay?",
    "I slipped up and had a puff after quitting",
    "I'm scared life won't be enjoyable without it"
  ];

  return (
    <div className="flex h-[100dvh] w-screen max-w-full bg-[#F4F7F5] text-[#2C3E35] font-sans overflow-x-hidden antialiased selection:bg-[#4A7C59]/20">
      
      {/* MOBILE BACKDROP OVERLAY */}
      {sidebarOpen && (
        <div 
          onClick={() => setSidebarOpen(false)}
          className="fixed inset-0 bg-black/40 backdrop-blur-xs z-40 lg:hidden"
        />
      )}

      {/* SIDEBAR / DRAWER */}
      <aside className={`
        fixed inset-y-0 left-0 z-50 w-80 sm:w-84 bg-white border-r border-[#E2E8E4] flex flex-col transition-transform duration-300 ease-in-out shadow-2xl lg:shadow-none lg:translate-x-0
        ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        {/* Brand Header */}
        <div className="p-5 sm:p-6 border-b border-[#E8F0EC] flex items-center justify-between bg-gradient-to-r from-[#E8F0EC]/70 to-transparent shrink-0">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-2xl bg-[#4A7C59] flex items-center justify-center text-white shadow-md shadow-[#4A7C59]/20">
              <Wind className="w-5 h-5 sm:w-6 sm:h-6 animate-pulse" />
            </div>
            <h1 className="font-bold text-sm sm:text-base text-[#2C3E35] tracking-tight">Breathe Free</h1>
          </div>
          <button 
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden p-2 text-[#5C7065] hover:text-[#2C3E35] rounded-xl hover:bg-[#E2E8E4]/50 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* User Context Card */}
        <div className="p-3 sm:p-4 border-b border-[#E8F0EC] bg-[#F9F8F6]/60 mx-3 sm:mx-4 mt-3 sm:mt-4 rounded-2xl border shrink-0">
          <div className="flex items-center justify-between mb-1.5 sm:mb-2">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[#5C7065]">Your Personal Profile</span>
            <button 
              onClick={() => setShowProfileModal(true)}
              className="text-xs text-[#4A7C59] hover:underline font-semibold flex items-center space-x-0.5"
            >
              <span>Edit</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between bg-white px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border border-[#E2E8E4]">
              <span className="text-[#5C7065]">Habit:</span>
              <span className="font-semibold text-[#2C3E35] capitalize">{userProfile.habit}</span>
            </div>
            <div className="flex items-center justify-between bg-white px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl border border-[#E2E8E4]">
              <span className="text-[#5C7065]">Stage:</span>
              <span className="font-semibold text-[#2C3E35] truncate max-w-[140px]" title={userProfile.stage}>{userProfile.stage}</span>
            </div>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex px-3 sm:px-4 pt-3 sm:pt-4 pb-2 space-x-1 shrink-0">
          <button
            onClick={() => setActiveTab('mindset')}
            className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center space-x-1 ${
              activeTab === 'mindset' 
                ? 'bg-[#4A7C59] text-white shadow-sm shadow-[#4A7C59]/20' 
                : 'bg-[#F4F7F5] text-[#5C7065] hover:bg-[#E8F0EC]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>Mindset</span>
          </button>
          <button
            onClick={() => setActiveTab('timer')}
            className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center space-x-1 ${
              activeTab === 'timer' 
                ? 'bg-[#4A7C59] text-white shadow-sm shadow-[#4A7C59]/20' 
                : 'bg-[#F4F7F5] text-[#5C7065] hover:bg-[#E8F0EC]'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Timer</span>
          </button>
          <button
            onClick={() => setActiveTab('breathing')}
            className={`flex-1 py-2 sm:py-2.5 rounded-xl text-xs font-semibold transition-all flex items-center justify-center space-x-1 ${
              activeTab === 'breathing' 
                ? 'bg-[#4A7C59] text-white shadow-sm shadow-[#4A7C59]/20' 
                : 'bg-[#F4F7F5] text-[#5C7065] hover:bg-[#E8F0EC]'
            }`}
          >
            <Wind className="w-3.5 h-3.5" />
            <span>Breath</span>
          </button>
        </div>

        {/* Tab Content Area */}
        <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3 sm:space-y-4">
          {activeTab === 'mindset' && (
            <div className="space-y-3 text-xs">
              <div className="p-3.5 sm:p-4 bg-gradient-to-br from-[#E8F0EC]/80 to-[#D5E2DA]/40 rounded-2xl border border-[#D5E2DA] space-y-2">
                <h3 className="font-bold text-[#2C3E35] flex items-center text-sm">
                  <Flame className="w-4 h-4 text-[#4A7C59] mr-2 shrink-0" />
                  The Two Monsters
                </h3>
                <p className="text-[#5C7065] leading-relaxed">
                  <strong>Little Monster (Physical):</strong> Mild, painless empty hunger that clears in days.<br/><br/>
                  <strong>Big Monster (Mental):</strong> The illusion that nicotine gives pleasure or relieves stress. Starve both with logic.
                </p>
              </div>

              <div className="p-3.5 sm:p-4 bg-white rounded-2xl border border-[#E2E8E4] space-y-2 shadow-2xs">
                <h3 className="font-bold text-[#2C3E35] flex items-center text-sm">
                  <ShieldCheck className="w-4 h-4 text-[#4A7C59] mr-2 shrink-0" />
                  The Tight Shoes Analogy
                </h3>
                <p className="text-[#5C7065] leading-relaxed">
                  Smoking is like wearing tight, uncomfortable shoes all day just for the relief of taking them off. Non-smokers live free of pain permanently!
                </p>
              </div>
            </div>
          )}

          {activeTab === 'timer' && (
            <div className="space-y-4">
              {finalDose ? (
                <div className="p-4 sm:p-5 bg-gradient-to-br from-[#E8F0EC] to-[#D5E2DA] rounded-3xl border border-[#C5D8CE] text-center space-y-3 shadow-md">
                  <span className="inline-block px-3 py-1 bg-[#4A7C59] text-white text-[10px] font-bold rounded-full uppercase tracking-wider">
                    Time Free From The Trap
                  </span>
                  <div className="text-xl sm:text-2xl font-bold text-[#2C3E35]">
                    {getTimeFree(finalDose)}
                  </div>
                  <p className="text-[11px] text-[#5C7065]">
                    Celebrating clarity, oxygen, and natural peace.
                  </p>
                  <button
                    onClick={handleResetFinalDose}
                    className="text-[11px] text-[#4A7C59] hover:underline font-semibold block mx-auto pt-1"
                  >
                    Reset or log new starting point
                  </button>
                </div>
              ) : (
                <div className="p-4 sm:p-5 bg-white rounded-3xl border border-[#E2E8E4] text-center space-y-3 shadow-2xs">
                  <div className="w-12 h-12 bg-[#E8F0EC] text-[#4A7C59] rounded-2xl flex items-center justify-center mx-auto">
                    <Clock className="w-6 h-6" />
                  </div>
                  <h3 className="font-semibold text-sm text-[#2C3E35]">Ready for your freedom timer?</h3>
                  <p className="text-[11px] text-[#5C7065]">
                    Log your final dose to begin tracking your journey of pure freedom.
                  </p>
                  <button
                    onClick={() => setShowDoseModal(true)}
                    className="w-full py-2.5 bg-[#4A7C59] hover:bg-[#3d6849] text-white text-xs font-semibold rounded-xl transition-all shadow-sm"
                  >
                    Log Final Dose Now
                  </button>
                </div>
              )}
            </div>
          )}

          {activeTab === 'breathing' && (
            <div className="p-4 sm:p-5 bg-white rounded-3xl border border-[#E2E8E4] text-center space-y-4 shadow-2xs">
              <div className="w-12 h-12 bg-[#E8F0EC] text-[#4A7C59] rounded-2xl flex items-center justify-center mx-auto animate-pulse">
                <Wind className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-semibold text-sm text-[#2C3E35] mb-1">4-7-8 Calm Breathing</h3>
                <p className="text-[11px] text-[#5C7065]">
                  Let acute craving waves pass peacefully in 3 minutes.
                </p>
              </div>

              <div className="p-5 sm:p-6 bg-[#E8F0EC]/60 rounded-2xl border border-[#D5E2DA] flex flex-col items-center justify-center space-y-1">
                <span className="text-[10px] uppercase tracking-wider text-[#4A7C59] font-bold">
                  {breathPhase}
                </span>
                <div className="text-3xl sm:text-4xl font-light text-[#2C3E35]">
                  {breathCount}s
                </div>
              </div>

              <button
                onClick={() => setBreathingActive(!breathingActive)}
                className={`w-full py-2.5 rounded-xl text-xs font-semibold transition-all shadow-sm ${
                  breathingActive 
                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200 border border-amber-300' 
                    : 'bg-[#4A7C59] text-white hover:bg-[#3d6849]'
                }`}
              >
                {breathingActive ? 'Pause Exercise' : 'Start 4-7-8 Breathing'}
              </button>
            </div>
          )}
        </div>

        {/* Footer Sidebar */}
        <div className="p-3 sm:p-4 border-t border-[#E8F0EC] bg-[#F9F8F6] space-y-2 text-xs shrink-0">
          <button
            onClick={() => setShowHowItWorksModal(true)}
            className="w-full flex items-center justify-center space-x-2 py-2.5 bg-[#4A7C59]/10 hover:bg-[#4A7C59]/20 text-[#4A7C59] font-semibold rounded-xl border border-[#4A7C59]/30 transition-all shadow-2xs"
          >
            <Compass className="w-4 h-4" />
            <span>How It Works</span>
          </button>
          <button
            onClick={fetchResearchQueries}
            className="w-full flex items-center justify-center space-x-2 py-2.5 bg-white hover:bg-[#E8F0EC]/70 text-[#4A7C59] font-semibold rounded-xl border border-[#D5E2DA] transition-all shadow-2xs"
          >
            <Database className="w-4 h-4" />
            <span>Research Queries Viewer</span>
          </button>
          
          <div className="flex items-center justify-between pt-1 px-1">
            <button
              onClick={handleStartFresh}
              className="flex items-center space-x-1 text-[#5C7065] hover:text-[#2C3E35] transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Start Fresh</span>
            </button>
            <span className="text-[10px] text-[#8CA094]">Judgment Free</span>
          </div>
        </div>
      </aside>

      {/* MAIN CHAT AREA */}
      <main className="flex-1 flex flex-col lg:pl-84 h-[100dvh] w-full max-w-full min-w-0 bg-[#F4F7F5] overflow-hidden">
        
        {/* Header */}
        <header className="h-16 sm:h-18 px-4 sm:px-6 bg-white/80 backdrop-blur-md border-b border-[#E8F0EC] flex items-center justify-between shrink-0 shadow-2xs z-10 w-full max-w-full">
          <div className="flex items-center space-x-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 text-[#5C7065] hover:text-[#2C3E35] rounded-xl hover:bg-[#F4F7F5] transition-colors shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h2 className="font-bold text-xs sm:text-base text-[#2C3E35] flex items-center truncate">
                <span className="truncate">Nicotine De-Addiction Counselor</span>
                <span className="ml-2 hidden md:inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#E8F0EC] text-[#4A7C59] shrink-0">
                  AI Gateway Auto-Fallback
                </span>
              </h2>
              <p className="text-[11px] text-[#5C7065] truncate hidden sm:block">Empowering calm mindset shift and absolute freedom</p>
            </div>
          </div>

          <div className="flex items-center space-x-2 sm:space-x-3 shrink-0">
            <button
              onClick={fetchResearchQueries}
              className="flex items-center space-x-1.5 px-3 py-1.5 sm:px-3.5 sm:py-2 bg-[#E8F0EC] hover:bg-[#d8e6df] text-[#4A7C59] border border-[#c9dfd4] rounded-xl text-xs font-semibold transition-all shadow-2xs"
            >
              <Database className="w-4 h-4" />
              <span className="hidden sm:inline">Research DB</span>
            </button>
            <button
              onClick={() => setShowProfileModal(true)}
              className="flex items-center space-x-1 px-3 py-1.5 sm:px-3.5 sm:py-2 bg-[#F9F8F6] hover:bg-[#E8F0EC] text-[#2C3E35] border border-[#E2E8E4] rounded-xl text-xs font-semibold transition-all shadow-2xs"
            >
              <UserCheck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#4A7C59] shrink-0" />
              <span className="capitalize truncate max-w-[90px] sm:max-w-none">{userProfile.habit}</span>
            </button>
          </div>
        </header>

        {/* Chat Messages Stream */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-8 space-y-6 w-full max-w-full">
          <div className="max-w-3xl mx-auto space-y-6 w-full pb-6">
            
            {messages.map((msg, idx) => (
              <div 
                key={idx} 
                className={`flex items-start space-x-3 sm:space-x-3.5 w-full ${msg.role === 'user' ? 'flex-row-reverse space-x-reverse' : ''}`}
              >
                {msg.role === 'assistant' ? (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-[#4A7C59] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#4A7C59]/20 mt-1">
                    <Heart className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                  </div>
                ) : (
                  <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-[#2C3E35] text-white flex items-center justify-center shrink-0 shadow-md mt-1 text-xs font-bold">
                    You
                  </div>
                )}

                <div className={`max-w-[85%] sm:max-w-[78%] rounded-3xl p-4 sm:p-5 text-sm leading-relaxed shadow-xs break-words overflow-wrap-anywhere ${
                  msg.role === 'user' 
                    ? 'bg-[#2C3E35] text-white rounded-tr-xs' 
                    : 'bg-white text-[#2C3E35] border border-[#E2E8E4] rounded-tl-xs'
                }`}>
                  <div className="whitespace-pre-wrap">{msg.content}</div>
                  <div className={`text-[10px] mt-2.5 text-right font-medium ${msg.role === 'user' ? 'text-white/70' : 'text-[#8CA094]'}`}>
                    {msg.timestamp}
                  </div>
                </div>
              </div>
            ))}

            {isLoading && (
              <div className="flex items-start space-x-3.5">
                <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-2xl bg-[#4A7C59] text-white flex items-center justify-center shrink-0 shadow-md shadow-[#4A7C59]/20 mt-1 animate-pulse">
                  <Heart className="w-4 h-4 sm:w-4.5 sm:h-4.5" />
                </div>
                <div className="bg-white border border-[#E2E8E4] rounded-3xl rounded-tl-xs p-4 sm:p-5 text-sm text-[#5C7065] shadow-xs flex items-center space-x-2.5">
                  <span className="w-2.5 h-2.5 bg-[#4A7C59] rounded-full animate-bounce"></span>
                  <span className="w-2.5 h-2.5 bg-[#4A7C59] rounded-full animate-bounce [animation-delay:0.2s]"></span>
                  <span className="w-2.5 h-2.5 bg-[#4A7C59] rounded-full animate-bounce [animation-delay:0.4s]"></span>
                  <span className="ml-2 text-xs font-medium text-[#8CA094]">Advisor is streaming response...</span>
                </div>
              </div>
            )}

            <div ref={messagesEndRef} />
          </div>
        </div>

        {/* Quick Trigger Chips Area */}
        <div className="px-4 sm:px-8 py-2.5 bg-[#F4F7F5] border-t border-[#E8F0EC]/80 shrink-0 w-full max-w-full overflow-hidden">
          <div className="max-w-3xl mx-auto flex items-center space-x-2 sm:space-x-2.5 overflow-x-auto pb-1.5 scrollbar-none">
            <span className="text-[11px] font-bold text-[#5C7065] shrink-0 flex items-center">
              <Sparkles className="w-3.5 h-3.5 text-[#4A7C59] mr-1" />
              Quick Triggers:
            </span>
            {starterChips.map((chip, i) => (
              <button
                key={i}
                onClick={() => handleSend(chip)}
                disabled={isLoading}
                className="shrink-0 px-3 py-1.5 sm:px-3.5 bg-white hover:bg-[#E8F0EC] border border-[#E2E8E4] rounded-full text-xs font-medium text-[#2C3E35] transition-all shadow-2xs hover:border-[#4A7C59]/50 disabled:opacity-50"
              >
                {chip}
              </button>
            ))}
          </div>
        </div>

        {/* Input Form Bar */}
        <div className="p-3 sm:p-6 bg-white border-t border-[#E8F0EC] shrink-0 w-full max-w-full">
          <div className="max-w-3xl mx-auto flex items-center space-x-2.5 sm:space-x-3 w-full">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSend()}
              placeholder="Share how you are feeling or ask about any trigger..."
              disabled={isLoading}
              className="flex-1 min-w-0 bg-[#F4F7F5] border border-[#E2E8E4] focus:border-[#4A7C59] focus:bg-white focus:outline-none rounded-2xl px-4 sm:px-5 py-3 sm:py-3.5 text-xs sm:text-sm text-[#2C3E35] placeholder-[#8CA094] transition-all shadow-inner"
            />
            <button
              onClick={() => handleSend()}
              disabled={isLoading || !input.trim()}
              className="p-3 sm:p-3.5 bg-[#4A7C59] hover:bg-[#3d6849] disabled:opacity-50 text-white rounded-2xl transition-all shadow-md shadow-[#4A7C59]/25 flex items-center justify-center shrink-0"
            >
              <Send className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
          <p className="max-w-3xl mx-auto text-center text-[10px] text-[#8CA094] mt-2 font-medium">
            User queries are logged in Firestore / Memory for research (answers are never stored).
          </p>
        </div>
      </main>

      {/* HOW IT WORKS MODAL */}
      {showHowItWorksModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-lg w-full max-h-[85vh] flex flex-col p-5 sm:p-8 shadow-2xl border border-[#E2E8E4]">
            <div className="flex items-center justify-between pb-4 border-b border-[#E8F0EC] shrink-0">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 bg-[#E8F0EC] text-[#4A7C59] rounded-2xl flex items-center justify-center shrink-0">
                  <Compass className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#2C3E35] truncate">How Breathe Free Works</h3>
                  <p className="text-[11px] sm:text-xs text-[#5C7065] truncate">Your calm guide to permanent nicotine freedom.</p>
                </div>
              </div>
              <button 
                onClick={() => setShowHowItWorksModal(false)}
                className="p-2 text-[#5C7065] hover:text-[#2C3E35] rounded-xl hover:bg-[#F4F7F5] transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3.5 scrollbar-thin text-xs">
              <div className="p-3.5 bg-[#F9F8F6] rounded-2xl border border-[#E2E8E4] space-y-1">
                <div className="flex items-center space-x-2 font-bold text-[#2C3E35]">
                  <span className="w-6 h-6 rounded-full bg-[#4A7C59] text-white flex items-center justify-center text-[11px]">1</span>
                  <span>Set Your Profile</span>
                </div>
                <p className="text-[#5C7065] pl-8">Tailors guidance to your nicotine habit and current stage.</p>
              </div>

              <div className="p-3.5 bg-[#F9F8F6] rounded-2xl border border-[#E2E8E4] space-y-1">
                <div className="flex items-center space-x-2 font-bold text-[#2C3E35]">
                  <span className="w-6 h-6 rounded-full bg-[#4A7C59] text-white flex items-center justify-center text-[11px]">2</span>
                  <span>Shift Your Mindset</span>
                </div>
                <p className="text-[#5C7065] pl-8">Uses logic to dismantle the physical &quot;Little Monster&quot; and mental &quot;Big Monster&quot; illusions without willpower.</p>
              </div>

              <div className="p-3.5 bg-[#F9F8F6] rounded-2xl border border-[#E2E8E4] space-y-1">
                <div className="flex items-center space-x-2 font-bold text-[#2C3E35]">
                  <span className="w-6 h-6 rounded-full bg-[#4A7C59] text-white flex items-center justify-center text-[11px]">3</span>
                  <span>Track Your Freedom</span>
                </div>
                <p className="text-[#5C7065] pl-8">Logs your final dose in the Freedom Timer and uses the 4-7-8 Breath tool to ride out passing cravings.</p>
              </div>

              <div className="p-3.5 bg-[#F9F8F6] rounded-2xl border border-[#E2E8E4] space-y-1">
                <div className="flex items-center space-x-2 font-bold text-[#2C3E35]">
                  <span className="w-6 h-6 rounded-full bg-[#4A7C59] text-white flex items-center justify-center text-[11px]">4</span>
                  <span>Private & Judgment-Free</span>
                </div>
                <p className="text-[#5C7065] pl-8">Chats stay locally on your device while anonymized prompts help improve de-addiction support.</p>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E8F0EC] flex items-center justify-end shrink-0">
              <button
                onClick={() => setShowHowItWorksModal(false)}
                className="px-5 py-2.5 bg-[#4A7C59] hover:bg-[#3d6849] text-white rounded-xl text-xs font-semibold transition-all shadow-sm"
              >
                Got It, Let&apos;s Begin
              </button>
            </div>
          </div>
        </div>
      )}

      {/* RESEARCH QUERIES VIEWER MODAL */}
      {showResearchModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[85vh] flex flex-col p-5 sm:p-8 shadow-2xl border border-[#E2E8E4]">
            <div className="flex items-center justify-between pb-4 border-b border-[#E8F0EC] shrink-0">
              <div className="flex items-center space-x-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 bg-[#E8F0EC] text-[#4A7C59] rounded-2xl flex items-center justify-center shrink-0">
                  <Database className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-[#2C3E35] truncate">Research Database: User Queries</h3>
                  <p className="text-[11px] sm:text-xs text-[#5C7065] truncate">Only user prompts/questions are logged here (counselor answers excluded).</p>
                </div>
              </div>
              <button 
                onClick={() => setShowResearchModal(false)}
                className="p-2 text-[#5C7065] hover:text-[#2C3E35] rounded-xl hover:bg-[#F4F7F5] transition-colors shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto py-4 space-y-3 scrollbar-thin">
              {researchLoading ? (
                <div className="text-center py-16 text-xs text-[#5C7065] font-medium">Fetching research query logs...</div>
              ) : researchQueries.length === 0 ? (
                <div className="text-center py-16 text-xs text-[#5C7065] space-y-3">
                  <FileText className="w-10 h-10 text-[#8CA094] mx-auto opacity-60" />
                  <p className="font-semibold text-sm">No research queries logged yet.</p>
                  <p className="text-[11px] text-[#8CA094]">Type and send any question in the chat to record your first query.</p>
                </div>
              ) : (
                researchQueries.map((item, idx) => (
                  <div key={item.id || idx} className="p-3.5 sm:p-4 bg-[#F9F8F6] rounded-2xl border border-[#E2E8E4] space-y-2 hover:border-[#4A7C59]/40 transition-all">
                    <div className="flex items-center justify-between text-[11px] text-[#5C7065]">
                      <span className="font-bold text-[#4A7C59]">Query Entry #{researchQueries.length - idx}</span>
                      <span className="font-medium">{new Date(item.timestamp).toLocaleString()}</span>
                    </div>
                    <p className="text-xs sm:text-sm font-semibold text-[#2C3E35] bg-white p-3 rounded-xl border border-[#E8F0EC] shadow-2xs break-words">
                      &ldquo;{item.query}&rdquo;
                    </p>
                    {item.userProfile && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-[#5C7065] pt-1">
                        <span className="bg-[#E8F0EC] px-2.5 py-1 rounded-lg font-semibold text-[#4A7C59]">Habit: {item.userProfile.habit}</span>
                        <span className="bg-[#E8F0EC] px-2.5 py-1 rounded-lg font-semibold text-[#4A7C59]">Stage: {item.userProfile.stage}</span>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>

            <div className="pt-4 border-t border-[#E8F0EC] flex items-center justify-between text-xs shrink-0">
              <span className="text-[11px] font-semibold text-[#5C7065]">Total Logged: {researchQueries.length}</span>
              <button
                onClick={() => setShowResearchModal(false)}
                className="px-4 sm:px-5 py-2.5 bg-[#4A7C59] hover:bg-[#3d6849] text-white rounded-xl text-xs font-semibold transition-all shadow-sm"
              >
                Close Viewer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* USER PROFILE MODAL */}
      {showProfileModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-5 sm:p-8 shadow-2xl border border-[#E2E8E4] space-y-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-[#2C3E35]">Personalize Your Support</h3>
                <p className="text-xs text-[#5C7065]">Tailors insights to your specific nicotine journey.</p>
              </div>
              <button 
                onClick={() => setShowProfileModal(false)}
                className="p-2 text-[#5C7065] hover:text-[#2C3E35] rounded-xl hover:bg-[#F4F7F5] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#2C3E35] mb-2">Primary Nicotine Habit</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {[
                    { id: 'cigarettes', label: 'Cigarettes' },
                    { id: 'vaping', label: 'Vapes / E-Cigarettes' },
                    { id: 'dual', label: 'Dual User (Cigs + Vapes)' },
                    { id: 'pouches', label: 'Pouches / Gum / NRT' },
                    { id: 'slipped', label: 'Recently Slipped / Relapsed' }
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setUserProfile(prev => ({ ...prev, habit: item.label }))}
                      className={`p-2.5 sm:p-3 text-left rounded-xl border text-xs font-semibold transition-all ${
                        userProfile.habit === item.label 
                          ? 'border-[#4A7C59] bg-[#E8F0EC]/70 text-[#4A7C59] shadow-2xs' 
                          : 'border-[#E2E8E4] hover:border-[#8CA094] text-[#2C3E35]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-[#2C3E35] mb-2">Your Current Mindset Stage</label>
                <div className="space-y-2">
                  {[
                    { id: 'exploring', label: 'Still using & exploring doubts (No pressure to quit yet)' },
                    { id: 'ready', label: 'Mentally ready to step out of the trap for good' },
                    { id: 'withdrawal', label: 'Currently experiencing cravings or in early withdrawal' }
                  ].map((item) => (
                    <button
                      key={item.id}
                      onClick={() => setUserProfile(prev => ({ ...prev, stage: item.label }))}
                      className={`w-full p-2.5 sm:p-3 text-left rounded-xl border text-xs font-semibold transition-all ${
                        userProfile.stage === item.label 
                          ? 'border-[#4A7C59] bg-[#E8F0EC]/70 text-[#4A7C59] shadow-2xs' 
                          : 'border-[#E2E8E4] hover:border-[#8CA094] text-[#2C3E35]'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowProfileModal(false)}
              className="w-full py-3.5 bg-[#4A7C59] hover:bg-[#3d6849] text-white rounded-2xl text-xs font-bold shadow-md shadow-[#4A7C59]/20 transition-all"
            >
              Save & Continue Counseling
            </button>
          </div>
        </div>
      )}

      {/* FINAL DOSE MODAL */}
      {showDoseModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 sm:p-8 shadow-2xl border border-[#E2E8E4] space-y-5 text-center">
            <div className="w-14 h-14 bg-[#E8F0EC] text-[#4A7C59] rounded-2xl flex items-center justify-center mx-auto shadow-sm">
              <Sparkles className="w-7 h-7" />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#2C3E35]">Log Your Final Dose</h3>
              <p className="text-xs text-[#5C7065] mt-1.5 leading-relaxed">
                This marks your official moment of absolute freedom. No more tight shoes.
              </p>
            </div>

            <button
              onClick={handleLogFinalDose}
              className="w-full py-3.5 bg-[#4A7C59] hover:bg-[#3d6849] text-white rounded-2xl text-xs font-bold shadow-md shadow-[#4A7C59]/20 transition-all"
            >
              Confirm Final Dose Right Now
            </button>

            <button
              onClick={() => setShowDoseModal(false)}
              className="text-xs text-[#5C7065] hover:text-[#2C3E35] font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
