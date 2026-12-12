import { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { answerCustomerChat, includeDefaultMerchandiseOffers, type ChatShopProduct, type CustomerChatInput } from "@shared/customerChat";
import type { KitchenProduct } from "@shared/kitchenCatalog";
import { 
  Mic, 
  MicOff, 
  Volume2, 
  VolumeX, 
  X, 
  Send, 
  Bot, 
  User, 
  ExternalLink,
  MessageSquare,
  ChevronRight,
} from "lucide-react";

interface Message {
  id: string;
  sender: "user" | "bot";
  text: string;
  timestamp: string;
  links?: { label: string; url: string }[];
}

async function publicCatalog<T>(url: string, field: string): Promise<T[]> {
  const res = await fetch(url, { credentials: "omit", signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error("Catalog unavailable");
  const data = await res.json();
  if (!Array.isArray(data[field])) throw new Error("Invalid public catalog");
  return data[field];
}

async function requestChat(input: CustomerChatInput) {
  try {
    const res = await fetch("/api/customer-support/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify(input),
    });
    if (res.ok && res.headers.get("content-type")?.includes("application/json")) {
      const data = await res.json();
      if (typeof data.response === "string" && Array.isArray(data.links) && "context" in data) return data;
    }
  } catch {
    // Catalog answers remain available when the chat service cannot be reached.
  }

  return answerCustomerChat(input, {
    kitchen: () => publicCatalog<KitchenProduct>("/api/kitchen/catalog", "products"),
    merchandise: async () => includeDefaultMerchandiseOffers(
      await publicCatalog<ChatShopProduct>("/api/merchandise/catalog", "products"),
    ),
  });
}

export default function VoiceChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [showAutoPill, setShowAutoPill] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [inputText, setInputText] = useState("");
  const [sessionStatus, setSessionStatus] = useState<string>("Ready to assist");
  const [isTyping, setIsTyping] = useState(false);

  // Session ID stored in sessionStorage for context
  const sessionIdRef = useRef<string>("");
  useEffect(() => {
    let sId = sessionStorage.getItem("totag_ai_session_id");
    if (!sId) {
      sId = "session_" + Math.random().toString(36).substring(2, 9);
      sessionStorage.setItem("totag_ai_session_id", sId);
    }
    sessionIdRef.current = sId;

    // Automatic floating welcome pill popup after 3 seconds
    const timer = setTimeout(() => {
      setShowAutoPill(true);
    }, 3000);
    return () => clearTimeout(timer);
  }, []);

  const [messages, setMessages] = useState<Message[]>([
    {
      id: "welcome-1",
      sender: "bot",
      text: "Welcome to TOTAG Group. Ask about a subsidiary, a Kitchen item, a Merchandise quote, or order tracking.",
      timestamp: "Just now"
    }
  ]);

  const chatContext = useRef<CustomerChatInput["context"]>(null);
  const lastPage = useRef<string>("");
  const sending = useRef(false);
  const recognitionRef = useRef<any>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, isOpen, isTyping]);

  const stopSpeaking = () => {
    if (window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  };

  const speakText = (text: string) => {
    if (!voiceEnabled || !window.speechSynthesis) return;

    window.speechSynthesis.cancel();
    const cleanText = text.replace(/[^\w\s.,?!]/gi, '');
    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 0.95;
    utterance.pitch = 1.0;

    // Enforce Standard US / UK English Received Pronunciation Voice
    const voices = window.speechSynthesis.getVoices();
    const standardVoice = 
      voices.find((v) => (v.lang === "en-US" || v.lang === "en-GB") && (v.name.includes("Google") || v.name.includes("Natural") || v.name.includes("Samantha") || v.name.includes("Daniel") || v.name.includes("Karen") || v.name.includes("Alex"))) ||
      voices.find((v) => v.lang === "en-US" || v.lang === "en-GB") ||
      voices.find((v) => v.lang.startsWith("en"));

    if (standardVoice) {
      utterance.voice = standardVoice;
      utterance.lang = standardVoice.lang;
    }

    utterance.onstart = () => setIsSpeaking(true);
    utterance.onend = () => setIsSpeaking(false);
    utterance.onerror = () => setIsSpeaking(false);

    window.speechSynthesis.speak(utterance);
  };

  const handleUserSend = async (textToSend: string) => {
    const message = textToSend.trim().slice(0, 1200);
    if (!message || sending.current) return;
    sending.current = true;
    const page = window.location.hash.startsWith("#/")
      ? window.location.hash.slice(1).split(/[?#]/, 1)[0] : window.location.pathname;
    if (lastPage.current !== page) chatContext.current = null;
    lastPage.current = page;

    setShowAutoPill(false);
    const timestamp = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const turn = Date.now();
    setMessages(previous => [...previous, { id: `user-${turn}`, sender: "user", text: message, timestamp: timestamp() }]);
    setInputText("");
    setIsTyping(true);
    setSessionStatus("Looking up your question…");

    try {
      const data = await requestChat({ session_id: sessionIdRef.current, message, page, context: chatContext.current });
      chatContext.current = data.context ?? null;
      setMessages(previous => [...previous, {
        id: `bot-${turn}`, sender: "bot", text: data.response, timestamp: timestamp(), links: data.links,
      }]);
      speakText(data.response);
    } catch {
      setMessages(previous => [...previous, {
        id: `bot-${turn}`, sender: "bot", timestamp: timestamp(),
        text: "Chat is temporarily unavailable. Please try again or contact TOTAG Group.",
        links: [{ label: "Contact TOTAG Group", url: "/#contact" }],
      }]);
    } finally {
      sending.current = false;
      setIsTyping(false);
      setSessionStatus("Ready to assist");
    }
  };
  const toggleMic = () => {
    const SpeechClass = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechClass) {
      alert("Voice recognition is not supported in this browser. Please type your message.");
      return;
    }

    if (isListening) {
      if (recognitionRef.current) {
        recognitionRef.current.stop();
      }
      setIsListening(false);
      return;
    }

    try {
      const recognition = new SpeechClass();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "en-US";

      recognition.onstart = () => {
        setIsListening(true);
        setSessionStatus("Listening...");
      };

      recognition.onresult = (event: any) => {
        const text = event.results[0][0].transcript;
        setIsListening(false);
        setSessionStatus("Ready to assist");
        handleUserSend(text);
      };

      recognition.onerror = () => {
        setIsListening(false);
        setSessionStatus("Voice error. Try typing.");
      };

      recognition.onend = () => {
        setIsListening(false);
        setSessionStatus("Ready to assist");
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  return (
    <>
      {/* FLOATING WIDGET CONTAINER */}
      <div className="fixed bottom-6 right-6 z-[9999] font-sans">
        
        {/* AUTOMATIC POPUP WELCOME BADGE */}
        <AnimatePresence>
          {showAutoPill && !isOpen && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.9 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.9 }}
              onClick={() => {
                setIsOpen(true);
                setShowAutoPill(false);
              }}
              className="absolute bottom-16 right-0 mb-2 whitespace-nowrap bg-slate-900 text-white text-xs font-semibold px-4 py-2.5 rounded-2xl border border-emerald-500/40 shadow-2xl flex items-center gap-2 cursor-pointer hover:bg-slate-800 transition-all group"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              <span>Hello! 👋 How may I assist you today?</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowAutoPill(false);
                }}
                className="ml-1 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, scale: 0.9, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.9, y: 20 }}
              transition={{ duration: 0.2 }}
              className="w-[380px] sm:w-[440px] max-w-[94vw] h-[640px] max-h-[85vh] bg-slate-900 text-slate-100 border border-white/15 rounded-3xl shadow-2xl flex flex-col overflow-hidden mb-3 backdrop-blur-2xl"
            >
              {/* Header */}
              <div className="glass-header p-4 flex items-center justify-between border-b border-white/10 shrink-0">
                <div className="flex items-center gap-3">
                  <div className="relative">
                    <div className="w-10 h-10 rounded-2xl bg-white/10 p-1.5 flex items-center justify-center border border-white/20">
                      <img src="/images/totag-logo.png" alt="TOTAG Logo" className="w-full h-full object-contain" />
                    </div>
                    <span className="absolute -bottom-0.5 -right-0.5 w-3 h-3 bg-emerald-500 rounded-full border-2 border-slate-900 animate-pulse" />
                  </div>
                  <div>
                    <h4 className="font-extrabold text-sm text-white flex items-center gap-1.5">
                      TOTAG Customer Support
                    </h4>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    onClick={() => {
                      if (isSpeaking) stopSpeaking();
                      setVoiceEnabled(!voiceEnabled);
                    }}
                    className={`p-2 rounded-xl text-xs transition-colors ${voiceEnabled ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-400"}`}
                    title={voiceEnabled ? "Mute Voice" : "Enable Voice"}
                  >
                    {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
                  </button>

                  <button
                    onClick={() => {
                      stopSpeaking();
                      setIsOpen(false);
                    }}
                    className="p-2 text-slate-400 hover:text-white rounded-xl hover:bg-slate-800 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Status Bar */}
              <div className="bg-slate-950 px-4 py-1.5 border-b border-white/5 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span>{sessionStatus}</span>
                </span>
                <span className="text-[10px] text-slate-500">Customer support</span>
              </div>

              {/* Chat Scrollable Content */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2.5 ${msg.sender === "user" ? "flex-row-reverse" : "flex-row"}`}
                  >
                    <div
                      className={`w-7 h-7 rounded-xl flex items-center justify-center shrink-0 ${
                        msg.sender === "user" ? "bg-sky-600 text-white font-bold text-[10px]" : "bg-emerald-600/20 text-emerald-400 border border-emerald-500/30"
                      }`}
                    >
                      {msg.sender === "user" ? <User className="w-3.5 h-3.5" /> : <Bot className="w-3.5 h-3.5" />}
                    </div>

                    <div
                      className={`max-w-[85%] rounded-2xl p-3.5 leading-relaxed space-y-2 ${
                        msg.sender === "user"
                          ? "bg-sky-600 text-white rounded-tr-sm font-medium"
                          : "bg-slate-800/90 text-slate-100 border border-white/10 rounded-tl-sm"
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>

                      {/* Action Links & Buttons */}
                      {msg.links && msg.links.length > 0 && (
                        <div className="pt-2 border-t border-white/10 space-y-1.5">
                          {msg.links.map((link, idx) => (
                            <a key={idx} href={link.url} onClick={() => setIsOpen(false)}
                              className="w-full text-left text-[11px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center justify-between p-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/20 transition-all group"
                            >
                              <span className="flex items-center gap-1.5">
                                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                                {link.label}
                              </span>
                              <ExternalLink className="w-3 h-3 opacity-60" />
                            </a>
                          ))}
                        </div>
                      )}

                      <span className="text-[9px] text-slate-400 block text-right">
                        {msg.timestamp}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Interactive Typing Indicator */}
                {isTyping && (
                  <div className="flex items-center gap-2 text-slate-400 text-xs">
                    <div className="w-7 h-7 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
                      <Bot className="w-3.5 h-3.5 animate-pulse" />
                    </div>
                    <div className="p-3 rounded-2xl bg-slate-800/90 border border-white/10 flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                )}


                <div ref={messagesEndRef} />
              </div>

              {/* Input Footer */}
              <div className="p-3 glass-header border-t border-white/10 shrink-0">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleUserSend(inputText);
                  }}
                  className="flex items-center gap-2"
                >
                  <Button
                    type="button"
                    onClick={toggleMic}
                    className={`w-10 h-10 rounded-xl shrink-0 p-0 transition-colors ${
                      isListening ? "bg-rose-600 text-white animate-pulse" : "bg-slate-800 text-slate-300 hover:bg-slate-700"
                    }`}
                    title={isListening ? "Stop Listening" : "Speak Message"}
                  >
                    {isListening ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  </Button>

                  <Input
                    type="text"
                    value={inputText}
                    maxLength={1200}
                    aria-label="Message TOTAG support"
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder="Ask about a TOTAG service or product"
                    className="glass-input rounded-xl text-xs flex-1"
                  />

                  <Button
                    type="submit"
                    aria-label="Send message"
                    disabled={isTyping || !inputText.trim()}
                    className="w-10 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 p-0"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </form>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* FLOATING CONCIERGE BUTTON */}
        <button
          onClick={() => {
            if (!isOpen) {
              setIsOpen(true);
              setShowAutoPill(false);
            } else {
              setIsOpen(false);
              stopSpeaking();
            }
          }}
          className={`w-14 h-14 rounded-full p-2.5 shadow-2xl flex items-center justify-center transition-all duration-300 border-2 ${
            isOpen
              ? "bg-slate-900 text-white border-emerald-500 ring-4 ring-emerald-500/20"
              : "bg-slate-900 text-white border-emerald-400 ring-4 ring-emerald-500/30 hover:scale-105"
          }`}
          title="TOTAG Customer Support"
          aria-label={isOpen ? "Close TOTAG support chat" : "Open TOTAG support chat"}
          aria-expanded={isOpen}
        >
          <img src="/images/totag-logo.png" alt="TOTAG Logo" className="w-full h-full object-contain" />
          <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center font-bold text-[10px] shadow-md border border-slate-900">
            <MessageSquare className="w-3 h-3" />
          </div>
        </button>
      </div>

    </>
  );
}
