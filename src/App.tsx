/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { 
  Heart, 
  Send, 
  User as UserIcon, 
  Sparkles, 
  Wind, 
  ArrowLeft, 
  Quote,
  Smile,
  ChevronRight,
  RefreshCw,
  History,
  LogOut,
  MessageCircle,
  Plus,
  BarChart2,
  TrendingDown,
  Brain
} from 'lucide-react';
import { 
  PieChart, 
  Pie, 
  Cell, 
  ResponsiveContainer, 
  Tooltip, 
  BarChart, 
  Bar, 
  XAxis, 
  YAxis 
} from 'recharts';
import ReactMarkdown from 'react-markdown';
import { getCounselingResponse, analyzeSessionCategory } from './services/geminiService';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { auth } from './lib/firebase';
import { onAuthStateChanged, User } from 'firebase/auth';
import { signInWithGoogle, logout } from './lib/auth';
import { 
  createOrUpdateUser, 
  createChatSession, 
  addMessageToSession, 
  getSessionMessages,
  updateSessionCategory 
} from './services/firebaseService';
import { collection, query, where, orderBy, onSnapshot } from 'firebase/firestore';
import { db } from './lib/firebase';

// Utility for tailwind classes
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

type Message = {
  role: 'user' | 'model';
  parts: { text: string }[];
};

type Session = {
  id: string;
  title: string;
  updatedAt: any;
  lastMessage: string;
  category?: string;
};

const COLORS = ['#5A5A40', '#8E9299', '#E6D5B8', '#A09F8C', '#C4B7A0', '#4A4A30'];

const QUOTES = [
  "오늘 하루도 참 고생 많으셨어요. 당신은 충분히 잘하고 있습니다.",
  "어둠이 깊을수록 별은 더 밝게 빛납니다. 당신의 내일도 그럴 거예요.",
  "잠시 멈춰 서서 심호흡을 해보세요. 세상은 당신이 쉬어가는 것을 기다려줄 거예요.",
  "완벽하지 않아도 괜찮습니다. 당신의 존재 자체로 이미 충분하니까요.",
  "오늘 가장 소중한 건 바로 당신 자신입니다."
];

export default function App() {
  const [view, setView] = useState<'home' | 'chat' | 'breathe' | 'history' | 'auth' | 'analysis'>('home');
  const [user, setUser] = useState<User | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [currentSessionId, setCurrentSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isHistoryLoading, setIsHistoryLoading] = useState(false);
  const [currentQuote, setCurrentQuote] = useState(QUOTES[0]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Analysis Data
  const analysisData = useMemo(() => {
    const counts: { [key: string]: number } = {};
    sessions.forEach(s => {
      if (s.category) {
        counts[s.category] = (counts[s.category] || 0) + 1;
      }
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [sessions]);

  const userContext = useMemo(() => {
    if (analysisData.length === 0) return "";
    const top = [...analysisData].sort((a, b) => b.value - a.value)[0];
    return `사용자는 주로 '${top.name}' 분야에서 스트레스를 받고 있습니다. 이 점을 유의하여 상담하고 공감해주세요.`;
  }, [analysisData]);

  // Auth State
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      if (u) {
        createOrUpdateUser(u);
      } else {
        setView('auth');
      }
    });
    return () => unsubscribe();
  }, []);

  // Sessions Listener
  useEffect(() => {
    if (!user) return;
    const sessionsRef = collection(db, `users/${user.uid}/sessions`);
    const q = query(sessionsRef, orderBy('updatedAt', 'desc'));
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const sessionData = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      })) as Session[];
      setSessions(sessionData);
    });

    return () => unsubscribe();
  }, [user]);

  useEffect(() => {
    setCurrentQuote(QUOTES[Math.floor(Math.random() * QUOTES.length)]);
  }, []);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, isLoading]);

  const startNewSession = async () => {
    if (!user) return;
    const id = await createChatSession(user.uid, "가을밤의 대화 " + new Date().toLocaleTimeString());
    if (id) {
      setCurrentSessionId(id);
      setMessages([]);
      setView('chat');
    }
  };

  const loadSession = async (session: Session) => {
    if (!user) return;
    setIsHistoryLoading(true);
    setCurrentSessionId(session.id);
    const msgs = await getSessionMessages(user.uid, session.id);
    if (msgs) {
      setMessages(msgs.map(m => ({
        role: m.role,
        parts: [{ text: m.content }]
      })));
    }
    setIsHistoryLoading(false);
    setView('chat');
  };

  const handleSend = async (customInput?: string) => {
    const messageText = customInput || input;
    if (!messageText.trim() || isLoading || !user || !currentSessionId) return;

    const userMessage: Message = { role: 'user', parts: [{ text: messageText }] };
    const newMessages = [...messages, userMessage];
    setMessages(newMessages);
    if (!customInput) setInput('');
    setIsLoading(true);

    try {
      // Save user message to Firestore
      await addMessageToSession(user.uid, currentSessionId, 'user', messageText);

      const response = await getCounselingResponse(newMessages, userContext);
      const modelMessage: Message = { role: 'model', parts: [{ text: response }] };
      
      setMessages([...newMessages, modelMessage]);

      // Save model response to Firestore
      await addMessageToSession(user.uid, currentSessionId, 'model', response);
      
      // Auto-analyze if it's the first exchange or every 4 messages
      if (newMessages.length === 1 || newMessages.length % 4 === 0) {
        const flatMessages = [...newMessages, modelMessage].map(m => ({ 
            role: m.role, 
            content: m.parts[0].text 
        }));
        const category = await analyzeSessionCategory(flatMessages);
        await updateSessionCategory(user.uid, currentSessionId, category);
      }
      
    } catch (error) {
      console.error(error);
    } finally {
      setIsLoading(false);
    }
  };

  const SUGGESTIONS = [
    "업무가 너무 많아서 지쳐요",
    "상사와의 관계가 고민이에요",
    "이 일이 나랑 맞는지 모르겠어요",
    "번아웃이 온 것 같아요",
    "아무것도 하기 싫고 무기력해요"
  ];

  if (!user && view !== 'auth') return null;

  return (
    <div className="min-h-screen bg-[#f5f5f0] flex flex-col items-center justify-center p-4 relative overflow-hidden">
      {/* Background Orbs */}
      <div className="absolute top-[-10%] right-[-10%] w-[400px] h-[400px] bg-primary/10 rounded-full blur-[100px]" />
      <div className="absolute bottom-[-10%] left-[-10%] w-[400px] h-[400px] bg-accent/20 rounded-full blur-[100px]" />

      <main className="w-full max-w-2xl z-10">
        <AnimatePresence mode="wait">
          {view === 'auth' && (
            <motion.div
              key="auth"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.1 }}
              className="text-center space-y-8"
            >
              <Heart className="w-16 h-16 text-primary mx-auto animate-pulse" />
              <div className="space-y-4">
                <h1 className="text-4xl font-serif font-bold text-primary">오아시스에 오신 것을 환영합니다</h1>
                <p className="text-muted-foreground serif italic">당신의 마음을 안전하게 보관하기 위해 로그인이 필요해요.</p>
              </div>
              <button
                onClick={() => signInWithGoogle().then(() => setView('home'))}
                className="flex items-center gap-3 px-8 py-4 bg-white border border-primary/10 rounded-2xl shadow-xl hover:shadow-2xl transition-all font-bold mx-auto group"
              >
                <img src="https://www.google.com/favicon.ico" className="w-5 h-5" alt="Google" />
                <span>Google 계정으로 시작하기</span>
                <ChevronRight className="w-4 h-4 group-hover:translate-x-1 transition-transform" />
              </button>
            </motion.div>
          )}

          {view === 'home' && (
            <motion.div
              key="home"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="space-y-12 text-center"
            >
              <div className="flex justify-between items-start">
                <div className="flex gap-2">
                  <button 
                    onClick={() => setView('history')}
                    className="p-3 bg-white rounded-full shadow-sm text-primary hover:bg-secondary transition-colors"
                    title="기록"
                  >
                    <History className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={() => setView('analysis')}
                    className="p-3 bg-white rounded-full shadow-sm text-primary hover:bg-secondary transition-colors"
                    title="분석"
                  >
                    <BarChart2 className="w-5 h-5" />
                  </button>
                </div>
                <div className="space-y-4">
                  <motion.div 
                    initial={{ scale: 0.8 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 1, repeat: Infinity, repeatType: "reverse" }}
                    className="flex justify-center"
                  >
                    <div className="p-6 bg-white rounded-full shadow-lg">
                      <Heart className="w-12 h-12 text-primary fill-primary/20" />
                    </div>
                  </motion.div>
                </div>
                <button 
                  onClick={() => logout()}
                  className="p-3 bg-white rounded-full shadow-sm text-primary hover:bg-secondary transition-colors"
                >
                  <LogOut className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2">
                <h1 className="text-4xl md:text-5xl font-serif font-bold text-primary tracking-tight">
                  오아시스 (Oasis)
                </h1>
                <p className="text-muted-foreground text-lg italic serif">
                  {user?.displayName}님, 오늘 하루는 어떠셨나요?
                </p>
              </div>

              <div className="glass p-8 rounded-[32px] space-y-6">
                <Quote className="w-8 h-8 text-primary/40 mx-auto" />
                <p className="text-xl md:text-2xl serif leading-relaxed text-gray-800">
                  {currentQuote}
                </p>
                <button 
                  onClick={() => setCurrentQuote(QUOTES[Math.floor(Math.random() * QUOTES.length)])}
                  className="p-2 text-primary/40 hover:text-primary transition-colors"
                >
                  <RefreshCw className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  onClick={startNewSession}
                  className="flex items-center justify-between p-6 bg-primary text-white rounded-2xl hover:bg-primary/90 transition-all group shadow-xl"
                >
                  <div className="text-left">
                    <span className="block font-bold text-lg">새 상담 시작하기</span>
                    <span className="text-sm opacity-80">다정한 대화가 필요할 때</span>
                  </div>
                  <Plus className="w-6 h-6 group-hover:rotate-90 transition-transform" />
                </button>

                <button
                  onClick={() => setView('breathe')}
                  className="flex items-center justify-between p-6 bg-white text-primary border border-primary/20 rounded-2xl hover:bg-secondary/50 transition-all group shadow-sm"
                >
                  <div className="text-left">
                    <span className="block font-bold text-lg">숨 고르기</span>
                    <span className="text-sm opacity-60">잠시 마음을 정돈하고 싶을 때</span>
                  </div>
                  <Wind className="w-6 h-6 text-primary/40 group-hover:rotate-12 transition-transform" />
                </button>
              </div>
              
              <p className="text-xs text-muted-foreground opacity-50">
                상담 내용은 암호화되어 안전하게 보관됩니다.
              </p>
            </motion.div>
          )}

          {view === 'analysis' && (
            <motion.div
              key="analysis"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="space-y-8"
            >
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setView('home')}
                  className="p-2 hover:bg-white/50 rounded-full transition-colors"
                >
                  <ArrowLeft className="w-6 h-6 text-primary" />
                </button>
                <h2 className="text-3xl font-serif font-bold text-primary">직장인 마음 분석</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="glass p-6 rounded-3xl space-y-4">
                  <div className="flex items-center gap-2 text-primary">
                    <Brain className="w-5 h-5" />
                    <h3 className="font-bold">주요 스트레스 분포</h3>
                  </div>
                  <div className="h-[200px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analysisData}
                          cx="50%"
                          cy="50%"
                          innerRadius={60}
                          outerRadius={80}
                          paddingAngle={5}
                          dataKey="value"
                        >
                          {analysisData.map((entry, index) => (
                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip 
                          contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="glass p-6 rounded-3xl space-y-4">
                  <div className="flex items-center gap-2 text-primary">
                    <TrendingDown className="w-5 h-5" />
                    <h3 className="font-bold">분석 레포트</h3>
                  </div>
                  <div className="space-y-4 text-sm text-gray-700 leading-relaxed serif italic">
                    {analysisData.length === 0 ? (
                        <p>아직 분석할 데이터가 충분하지 않아요. 조금 더 대화를 나누어 볼까요?</p>
                    ) : (
                        <>
                            <p>최근 {sessions.length}개의 상담 세션을 분석한 결과입니다.</p>
                            <p>
                                {user?.displayName}님은 주로 <strong>{([...analysisData].sort((a,b) => b.value - a.value)[0]?.name)}</strong> 분야에서 
                                가장 많은 정서적 부하를 느끼고 계신 것으로 나타났습니다.
                            </p>
                            <p>이러한 경향은 단순한 업무 스트레스를 넘어 심리적 안정이 필요한 신호일 수 있습니다.</p>
                        </>
                    )}
                  </div>
                </div>
              </div>

              <div className="glass p-8 rounded-3xl space-y-4">
                <h3 className="font-bold text-primary">카테고리별 기록</h3>
                <div className="divide-y divide-primary/5">
                    {['상사와의 갈등', '커리어 고민', '동료 갈등', '업무 능력 고민', '번아웃', '기타'].map(cat => {
                        const catSessions = sessions.filter(s => s.category === cat);
                        if (catSessions.length === 0) return null;
                        return (
                            <div key={cat} className="py-4 space-y-2">
                                <div className="flex items-center justify-between">
                                    <span className="font-bold text-sm text-primary">{cat}</span>
                                    <span className="text-xs text-muted-foreground">{catSessions.length}회</span>
                                </div>
                                <div className="flex gap-2 overflow-x-auto pb-2">
                                    {catSessions.map(s => (
                                        <button
                                            key={s.id}
                                            onClick={() => loadSession(s)}
                                            className="px-3 py-1 bg-white border border-primary/5 rounded-lg text-[10px] whitespace-nowrap hover:bg-primary hover:text-white transition-all shadow-sm"
                                        >
                                            {new Date(s.updatedAt?.toDate?.()).toLocaleDateString()}상담
                                        </button>
                                    ))}
                                </div>
                            </div>
                        );
                    })}
                    {analysisData.length === 0 && (
                        <div className="py-12 text-center text-muted-foreground italic serif opacity-40">
                            분류된 상담 기록이 없습니다.
                        </div>
                    )}
                </div>
              </div>
            </motion.div>
          )}

          {view === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, x: -20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: 20 }}
              className="space-y-6"
            >
              <div className="flex items-center gap-4">
                <button 
                  onClick={() => setView('home')}
                  className="p-2 hover:bg-white/50 rounded-full transition-colors"
                >
                  <ArrowLeft className="w-6 h-6 text-primary" />
                </button>
                <h2 className="text-3xl font-serif font-bold text-primary">나의 기록들</h2>
              </div>

              <div className="space-y-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
                {sessions.length === 0 ? (
                  <div className="text-center py-20 opacity-40 italic serif">
                    아직 기록된 상담이 없어요.
                  </div>
                ) : (
                  sessions.map((session) => (
                    <button
                        key={session.id}
                        onClick={() => loadSession(session)}
                        className="w-full text-left p-6 bg-white rounded-2xl border border-primary/5 hover:border-primary/20 transition-all hover:shadow-md group flex items-center justify-between"
                    >
                        <div className="space-y-1 pr-4 truncate">
                            <h3 className="font-bold text-lg text-primary">{session.title}</h3>
                            <p className="text-sm text-muted-foreground truncate italic serif">
                                {session.lastMessage || "대화를 시작해보세요."}
                            </p>
                            <p className="text-[10px] text-muted-foreground/50 uppercase tracking-tighter">
                                {new Date(session.updatedAt?.toDate?.()).toLocaleString()}
                            </p>
                        </div>
                        <ChevronRight className="w-5 h-5 text-primary/20 group-hover:text-primary transition-colors flex-shrink-0" />
                    </button>
                  ))
                )}
              </div>
            </motion.div>
          )}

          {view === 'chat' && (
            <motion.div
              key="chat"
              initial={{ opacity: 0, x: 20 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -20 }}
              className="flex flex-col h-[80vh] md:h-[70vh] bg-white rounded-[32px] shadow-2xl border border-primary/10 overflow-hidden"
            >
              {/* Chat Header */}
              <div className="flex items-center justify-between p-4 border-b border-gray-100 bg-secondary/30">
                <button 
                  onClick={() => setView('home')}
                  className="p-2 hover:bg-secondary rounded-full transition-colors"
                >
                  <ArrowLeft className="w-5 h-5 text-primary" />
                </button>
                <div className="flex items-center gap-2">
                  <div className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
                  <span className="font-serif font-bold text-primary">오아시스 상담원</span>
                </div>
                <button 
                  onClick={() => setView('history')}
                  className="p-2 hover:bg-secondary rounded-full transition-colors"
                >
                  <History className="w-5 h-5 text-primary/40 hover:text-primary" />
                </button>
              </div>

              {/* Messages Area */}
              <div 
                ref={scrollRef}
                className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6 scroll-smooth"
              >
                {isHistoryLoading ? (
                  <div className="h-full flex items-center justify-center">
                    <RefreshCw className="w-8 h-8 text-primary animate-spin opacity-20" />
                  </div>
                ) : (
                  <>
                    {messages.length === 0 && (
                      <div className="h-full flex flex-col items-center justify-center text-center space-y-4 opacity-40 py-12">
                        <Sparkles className="w-12 h-12 text-primary" />
                        <p className="serif text-lg">
                          안녕하세요 {user?.displayName}님.<br/>오늘 하루는 어떠셨나요?<br/>무엇이든 나누어주세요.
                        </p>
                      </div>
                    )}
                    {messages.map((msg, i) => (
                      <div
                        key={i}
                        className={cn(
                          "flex w-full",
                          msg.role === 'user' ? "justify-end" : "justify-start"
                        )}
                      >
                        <div className={cn(
                          "max-w-[85%] p-4 rounded-2xl shadow-sm",
                          msg.role === 'user' 
                            ? "bg-primary text-white rounded-tr-none" 
                            : "bg-secondary/50 text-gray-800 rounded-tl-none border border-primary/5"
                        )}>
                          {msg.role === 'model' ? (
                            <div className="markdown-body">
                              <ReactMarkdown>{msg.parts[0].text}</ReactMarkdown>
                            </div>
                          ) : (
                            <p className="whitespace-pre-wrap">{msg.parts[0].text}</p>
                          )}
                        </div>
                      </div>
                    ))}
                    {isLoading && (
                      <div className="flex justify-start">
                        <div className="bg-secondary/50 p-4 rounded-2xl rounded-tl-none flex items-center gap-2">
                          <div className="w-1.5 h-1.5 bg-primary/40 rounded-full animate-bounce [animation-delay:-0.3s]" />
                          <div className="w-1.5 h-1.5 bg-primary/40 rounded-full animate-bounce [animation-delay:-0.15s]" />
                          <div className="w-1.5 h-1.5 bg-primary/40 rounded-full animate-bounce" />
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>

              {/* Input Area */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 space-y-4">
                {messages.length === 0 && !isLoading && !isHistoryLoading && (
                  <div className="flex flex-wrap gap-2 animate-fade-in">
                    {SUGGESTIONS.map((s, i) => (
                      <button
                        key={i}
                        onClick={() => handleSend(s)}
                        className="px-3 py-1.5 bg-white border border-primary/10 rounded-full text-xs text-primary/70 hover:bg-primary hover:text-white hover:border-primary transition-all shadow-sm"
                      >
                        {s}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2 bg-white p-1 rounded-2xl border border-primary/10 shadow-inner">
                  <textarea
                    rows={1}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSend();
                      }
                    }}
                    placeholder="오늘 당신의 이야기를 들려주세요..."
                    className="flex-1 px-4 py-3 bg-transparent border-none focus:ring-0 resize-none max-h-32 text-gray-800"
                  />
                  <button
                    onClick={() => handleSend()}
                    disabled={!input.trim() || isLoading || isHistoryLoading}
                    className={cn(
                      "p-3 rounded-xl transition-all",
                      input.trim() && !isLoading && !isHistoryLoading
                        ? "bg-primary text-white shadow-lg hover:scale-105 active:scale-95" 
                        : "bg-gray-100 text-gray-400"
                    )}
                  >
                    <Send className="w-5 h-5" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}

          {view === 'breathe' && (
            <motion.div
              key="breathe"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="glass p-12 rounded-[48px] text-center space-y-12 border-primary/10 shadow-2xl"
            >
              <button 
                onClick={() => setView('home')}
                className="absolute top-6 left-6 p-3 hover:bg-white/50 rounded-full transition-colors"
              >
                <ArrowLeft className="w-6 h-6 text-primary" />
              </button>

              <div className="space-y-4">
                <h2 className="text-3xl font-serif font-bold text-primary italic">숨 고르기</h2>
                <p className="text-muted-foreground">함께 깊이 들이마시고 내쉬어 볼까요?</p>
              </div>

              <div className="relative flex justify-center items-center py-12">
                <motion.div 
                  className="w-48 h-48 bg-primary/20 rounded-full flex items-center justify-center"
                  animate={{ 
                    scale: [1, 1.8, 1],
                    opacity: [0.3, 0.6, 0.3]
                  }}
                  transition={{ 
                    duration: 8, 
                    repeat: Infinity,
                    ease: "easeInOut"
                  }}
                />
                <motion.div 
                  className="w-32 h-32 bg-primary/40 rounded-full flex items-center justify-center absolute"
                  animate={{ 
                    scale: [1, 1.5, 1],
                  }}
                  transition={{ 
                    duration: 8, 
                    repeat: Infinity,
                    ease: "easeInOut"
                  }}
                />
                <div className="absolute font-serif text-primary font-bold text-xl uppercase tracking-widest">
                  <motion.span
                    animate={{ opacity: [1, 0, 0, 1] }}
                    transition={{ duration: 8, repeat: Infinity, times: [0, 0.4, 0.6, 1] }}
                  >
                    들숨
                  </motion.span>
                  <motion.span
                    className="absolute inset-0"
                    animate={{ opacity: [0, 0, 1, 0] }}
                    transition={{ duration: 8, repeat: Infinity, times: [0, 0.4, 0.6, 1] }}
                  >
                    날숨
                  </motion.span>
                </div>
              </div>

              <div className="pt-8">
                <div className="flex justify-center gap-8 text-primary/40 serif italic">
                  <div className="flex flex-col items-center">
                    <span className="text-2xl font-bold">4</span>
                    <span className="text-xs uppercase scale-75">seconds in</span>
                  </div>
                  <div className="flex flex-col items-center">
                    <span className="text-2xl font-bold">4</span>
                    <span className="text-xs uppercase scale-75">seconds out</span>
                  </div>
                </div>
              </div>

              <button
                onClick={startNewSession}
                className="inline-flex items-center gap-2 px-8 py-4 bg-primary text-white rounded-2xl shadow-lg hover:bg-primary/90 transition-all font-bold"
              >
                <Smile className="w-5 h-5" />
                <span>상담하러 가기</span>
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer Decoration */}
      <footer className="fixed bottom-8 w-full text-center px-4 md:px-0 opacity-40 pointer-events-none">
        <div className="flex items-center justify-center gap-4 text-xs font-serif uppercase tracking-[0.2em] text-primary">
          <div className="h-px w-8 bg-primary/30" />
          Oasis • Eternal Peace for Workers
          <div className="h-px w-8 bg-primary/30" />
        </div>
      </footer>
    </div>
  );
}
