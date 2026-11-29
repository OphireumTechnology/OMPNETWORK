import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  Bot, X, Send, Calendar, FileText, Phone, Minimize2,
  Maximize2, RotateCcw, Shield, Building,
  MapPin, Mic, MicOff, Volume2, VolumeX, PhoneOff, Globe,
  Square, AlertCircle, Sparkles
} from 'lucide-react';
import { COMPANY_CONFIG } from '../../data/companyConfig';
import { BrandLogo } from '../BrandLogo';
import {
  aiConsultantService,
  ChatMessage,
  ConsultationState,
  INITIAL_CONSULTATION_STATE
} from '../../services/aiConsultantService';
import { supabaseService, ProjectBrief, ConsultationAppointment } from '../../services/supabaseService';
import {
  aiVoiceService,
  AudioInputDeviceOption,
  VoiceLifecycleState,
  VoiceState,
  VoiceLanguage,
  VoiceTransportKind,
} from '../../services/aiVoiceService';
import { SERVICE_CATALOG, formatCatalogPrice } from '../../data/serviceCatalog';
import { ProjectBriefModal } from './ProjectBriefModal';
import { AppointmentBookingModal } from './AppointmentBookingModal';

interface AIConsultantWidgetProps {
  externalOpenRequest?: { nonce: number; initialPrompt?: string } | null;
}

export const AIConsultantWidget: React.FC<AIConsultantWidgetProps> = ({ externalOpenRequest }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isMinimized, setIsMinimized] = useState(false);
  const [hasUnreadNotice, setHasUnreadNotice] = useState(true);

  // Modals for Brief & Booking
  const [isBriefModalOpen, setIsBriefModalOpen] = useState(false);
  const [isBookingModalOpen, setIsBookingModalOpen] = useState(false);
  const [currentBrief, setCurrentBrief] = useState<ProjectBrief | null>(null);

  // Human Escalation Modal
  const [isEscalationModalOpen, setIsEscalationModalOpen] = useState(false);

  // Voice State
  const [voiceStatus, setVoiceStatus] = useState<VoiceState>('disconnected');
  const [voiceLifecycle, setVoiceLifecycle] = useState<VoiceLifecycleState>('IDLE');
  const [isMicMuted, setIsMicMuted] = useState(false);
  const [isSpeakerMuted, setIsSpeakerMuted] = useState(false);
  const [audioVolume, setAudioVolume] = useState(0);
  const [voiceLanguage, setVoiceLanguage] = useState<VoiceLanguage>('en-US');
  const [liveTranscript, setLiveTranscript] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [degradedNotice, setDegradedNotice] = useState<string | null>(null);
  const [isPushToTalkActive, setIsPushToTalkActive] = useState(false);
  const [voiceTransport, setVoiceTransport] = useState<VoiceTransportKind>('fallback_http');
  const [audioDevices, setAudioDevices] = useState<AudioInputDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [voiceConsentPending, setVoiceConsentPending] = useState(false);
  const [isVoiceStarting, setIsVoiceStarting] = useState(false);
  const sharedSessionIdRef = useRef<string>(aiVoiceService.getSessionId());
  const sharedSessionTokenRef = useRef<string>(aiVoiceService.getSessionToken());

  const isVoiceActive = voiceStatus !== 'disconnected' && voiceStatus !== 'error';

  // Conversation State
  const [state, setState] = useState<ConsultationState>(() => {
    try {
      const saved = localStorage.getItem('opm_consultant_state');
      return saved ? JSON.parse(saved) : INITIAL_CONSULTATION_STATE;
    } catch {
      return INITIAL_CONSULTATION_STATE;
    }
  });

  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    try {
      const saved = localStorage.getItem('opm_consultant_messages');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return [
      {
        id: 'msg-welcome',
        sender: 'ai',
        text: `Welcome to OPHIREUM MULTIMEDIA PRODUCTION. I am your AI Solutions Consultant. Whether you require cinema-grade multimedia production, enterprise software, AI automation pipelines, or full-scale web platforms, I'm here to understand your requirements, architect a tailored preliminary brief, and schedule your executive consultation. Which area best matches your project?`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        stage: 'welcome',
        quickReplies: [
          'Website & Digital Experiences',
          'AI Solutions & AI Agents',
          'Blockchain & Web3 Development',
          'Signature Transformation Packages',
        ],
      },
    ];
  });

  const [inputMessage, setInputMessage] = useState('');
  const [isTyping, setIsTyping] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const lastProcessedNonceRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);
  const voiceErrorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Setup Voice Service Callbacks
  useEffect(() => {
    isMountedRef.current = true;
    aiVoiceService.setCallbacks({
      onStatusChange: (status) => {
        if (!isMountedRef.current) return;
        setVoiceStatus(status);
        if (status === 'disconnected') {
          setLiveTranscript('');
          setIsMicMuted(false);
          setIsPushToTalkActive(false);
        }
      },
      onLifecycleChange: (lifecycle) => {
        if (!isMountedRef.current) return;
        setVoiceLifecycle(lifecycle);
      },
      onTranscript: (text, isFinal) => {
        if (!isMountedRef.current) return;
        setLiveTranscript(text);
        if (isFinal && text.trim()) {
          const userMsgId = `voice-usr-${Date.now()}`;
          const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
          setMessages((prev) => [
            ...prev,
            {
              id: userMsgId,
              sender: 'user',
              text: `[Voice Consultation]: "${text}"`,
              timestamp: now,
            },
          ]);
        }
      },
      onAiResponse: (text, intent) => {
        if (!isMountedRef.current) return;
        const aiMsgId = `voice-ai-${Date.now()}`;
        const now = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

        setMessages((prev) => [
          ...prev,
          {
            id: aiMsgId,
            sender: 'ai',
            text,
            timestamp: now,
            suggestedAction: intent?.isBookingIntent || intent?.isBookingConfirmed
              ? 'schedule_meeting'
              : intent?.isHumanEscalation
              ? 'talk_to_human'
              : undefined,
            quickReplies: intent?.isBookingIntent
              ? ['Schedule Consultation', 'Review Project Brief']
              : ['Review Project Brief', 'Schedule Consultation'],
          },
        ]);

        if (intent?.isBookingConfirmed && intent?.appointment) {
          setState((prev) => ({
            ...prev,
            currentStage: 'confirmed',
            scheduledAppointment: intent.appointment,
          }));
        }
      },
      onVolumeChange: (vol) => {
        if (!isMountedRef.current) return;
        setAudioVolume(vol);
      },
      onAppointmentBooked: (appointment) => {
        if (!isMountedRef.current) return;
        setState((prev) => ({
          ...prev,
          currentStage: 'confirmed',
          scheduledAppointment: appointment,
        }));
      },
      onBookingRequested: () => {
        if (!isMountedRef.current) return;
        setIsBookingModalOpen(true);
      },
      onDegradedNotice: (notice) => {
        if (!isMountedRef.current) return;
        setDegradedNotice(notice);
      },
      onTransportChange: (transport) => {
        if (!isMountedRef.current) return;
        setVoiceTransport(transport);
      },
      onSessionId: (sid, tok) => {
        sharedSessionIdRef.current = sid;
        if (tok) sharedSessionTokenRef.current = tok;
      },
      onError: (err) => {
        if (!isMountedRef.current) return;
        setVoiceError(err);
        if (voiceErrorTimerRef.current) {
          clearTimeout(voiceErrorTimerRef.current);
        }
        voiceErrorTimerRef.current = setTimeout(() => {
          voiceErrorTimerRef.current = null;
          if (isMountedRef.current) {
            setVoiceError(null);
          }
        }, 7000);
      },
    });

    return () => {
      isMountedRef.current = false;
      if (voiceErrorTimerRef.current) {
        clearTimeout(voiceErrorTimerRef.current);
        voiceErrorTimerRef.current = null;
      }
      aiVoiceService.clearCallbacks();
      aiVoiceService.stopSession();
    };
  }, []);

  // Auto-scroll
  useEffect(() => {
    if (isOpen && !isMinimized) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isMinimized, isTyping, liveTranscript]);

  // Persist conversation
  useEffect(() => {
    try {
      localStorage.setItem('opm_consultant_messages', JSON.stringify(messages));
      localStorage.setItem('opm_consultant_state', JSON.stringify(state));
    } catch {
      // ignore
    }
  }, [messages, state]);

  // Sync brief if available in state
  useEffect(() => {
    if (state.generatedBrief) {
      setCurrentBrief(state.generatedBrief);
    }
  }, [state.generatedBrief]);

  // Handle programmatic open requests from ServicesSection hero/cards/builder
  useEffect(() => {
    if (!externalOpenRequest || externalOpenRequest.nonce === lastProcessedNonceRef.current) return;
    lastProcessedNonceRef.current = externalOpenRequest.nonce;
    setIsOpen(true);
    setIsMinimized(false);
    setHasUnreadNotice(false);
    if (externalOpenRequest.initialPrompt) {
      void handleSendMessage(externalOpenRequest.initialPrompt);
    }
  }, [externalOpenRequest]);

  // Handle Voice Toggle: User activation -> Voice Disclosure -> Explicit Consent -> Microphone Acquisition
  const handleToggleVoice = () => {
    if (isVoiceActive || isVoiceStarting) {
      aiVoiceService.stopSession();
      setVoiceStatus('disconnected');
      setVoiceLifecycle(aiVoiceService.getLifecycleState());
      setIsPushToTalkActive(false);
      setVoiceConsentPending(false);
      setIsVoiceStarting(false);
    } else {
      setVoiceError(null);
      setVoiceConsentPending((prev) => !prev);
    }
  };

  const handleConfirmVoiceConsent = async () => {
    if (isVoiceStarting || isVoiceActive) return;
    setVoiceError(null);
    setIsVoiceStarting(true);
    try {
      const success = await aiVoiceService.startSession(
        sharedSessionIdRef.current,
        sharedSessionTokenRef.current || undefined
      );
      if (!success) {
        setVoiceStatus('disconnected');
        setVoiceLifecycle(aiVoiceService.getLifecycleState());
        setIsMicMuted(false);
      } else {
        setVoiceConsentPending(false);
        setVoiceStatus(aiVoiceService.getStatus());
        setVoiceLifecycle(aiVoiceService.getLifecycleState());
        setIsMicMuted(aiVoiceService.getIsMicMuted());
        setIsSpeakerMuted(aiVoiceService.getIsSpeakerMuted());
        setSelectedDeviceId(aiVoiceService.getSelectedDeviceId());
        // Enumerate audio devices asynchronously so WebKit/iPad active voice controls mount immediately
        void aiVoiceService.listAudioInputDevices(1500).then((devices) => {
          if (isMountedRef.current) {
            setAudioDevices(devices);
          }
        });
      }
    } finally {
      if (isMountedRef.current) {
        setIsVoiceStarting(false);
      }
    }
  };

  const handleCancelVoiceConsent = () => {
    setVoiceConsentPending(false);
    setVoiceError(null);
  };

  const handleTogglePushToTalk = () => {
    if (isPushToTalkActive) {
      aiVoiceService.stopPushToTalkCapture();
      setIsPushToTalkActive(false);
    } else if (aiVoiceService.startPushToTalkCapture()) {
      setIsPushToTalkActive(true);
    }
  };

  const handleToggleMic = () => {
    const next = !aiVoiceService.getIsMicMuted();
    aiVoiceService.setMicMuted(next);
    setIsMicMuted(aiVoiceService.getIsMicMuted());
  };

  const handleToggleSpeaker = () => {
    const next = !aiVoiceService.getIsSpeakerMuted();
    aiVoiceService.setSpeakerMuted(next);
    setIsSpeakerMuted(aiVoiceService.getIsSpeakerMuted());
  };

  const handleLanguageChange = (lang: VoiceLanguage) => {
    setVoiceLanguage(lang);
    aiVoiceService.setLanguage(lang);
  };

  const handleInterruptAi = () => {
    aiVoiceService.interrupt();
  };

  // Standard Text Message Pipeline
  const handleSendMessage = async (textToSend?: string) => {
    const text = (textToSend || inputMessage).trim();
    if (!text || isTyping) return;

    const userMsgId = `usr-${Date.now()}`;
    const userMsg: ChatMessage = {
      id: userMsgId,
      sender: 'user',
      text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputMessage('');
    setIsTyping(true);

    try {
      // Check for human escalation keywords
      if (/speak to human|talk to human|call ceo|dhenze|founder|phone number|call now/i.test(text)) {
        setTimeout(() => {
          setIsTyping(false);
          const aiEscalateMsg: ChatMessage = {
            id: `ai-esc-${Date.now()}`,
            sender: 'ai',
            text: `You can reach our Founder & CEO, Dhenze Languisan directly at ${COMPANY_CONFIG.mobile}, or visit our executive production suite at KMC | One West Aeropark, Clark Freeport Zone. Would you like to review direct executive contact options or schedule a structured consultation meeting?`,
            timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
            suggestedAction: 'talk_to_human',
            quickReplies: ['Direct Executive Contact', 'Schedule Consultation'],
          };
          setMessages((prev) => [...prev, aiEscalateMsg]);
          if (isVoiceActive && !isSpeakerMuted) {
            aiVoiceService.speakText(aiEscalateMsg.text);
          }
        }, 600);
        return;
      }

      // Check if user wants to review brief or schedule appointment
      if (/review brief|view brief|see brief|project brief/i.test(text)) {
        setTimeout(() => {
          setIsTyping(false);
          if (state.generatedBrief) {
            setCurrentBrief(state.generatedBrief);
            setIsBriefModalOpen(true);
          } else {
            const draftBrief = supabaseService.generateDefaultBrief(state.requirements.category || 'Enterprise Digital Platform', {
              fullName: state.client.fullName || 'Prospective Enterprise Client',
              companyName: state.client.companyName || 'Enterprise Partner',
              email: state.client.email || 'partner@enterprise.com',
            });
            setCurrentBrief(draftBrief);
            setIsBriefModalOpen(true);
          }
        }, 500);
        return;
      }

      if (/schedule|book appointment|set meeting|consultation slot/i.test(text)) {
        setTimeout(() => {
          setIsTyping(false);
          setIsBookingModalOpen(true);
        }, 500);
        return;
      }

      // Live consultative pipeline grounded in the full 10-category service catalog
      const {
        aiMessage,
        updatedState,
        sessionId: returnedSessionId,
        sessionToken: returnedSessionToken,
        serverGeminiAvailable,
      } = await aiConsultantService.processUserMessage(
        text,
        state,
        messages,
        voiceLanguage,
        sharedSessionIdRef.current,
        sharedSessionTokenRef.current || undefined
      );

      if (returnedSessionId) {
        sharedSessionIdRef.current = returnedSessionId;
        if (returnedSessionToken) {
          sharedSessionTokenRef.current = returnedSessionToken;
        }
        aiVoiceService.setSessionId(returnedSessionId, returnedSessionToken);
      }
      if (serverGeminiAvailable === false) {
        setDegradedNotice(
          'Live Gemini reasoning is currently in catalog-grounded fallback mode. All service discovery, brief creation, and consultation booking remain active.'
        );
      } else if (serverGeminiAvailable === true) {
        setDegradedNotice(null);
      }

      setIsTyping(false);
      setMessages((prev) => [...prev, aiMessage]);
      setState(updatedState);
      if (updatedState.generatedBrief) {
        setCurrentBrief(updatedState.generatedBrief);
      }
      if (isVoiceActive && !isSpeakerMuted) {
        void aiVoiceService.speakText(aiMessage.text);
      }
    } catch {
      setIsTyping(false);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          sender: 'ai',
          text: 'I apologize for the transient disruption. Our solution architects are ready to assist. You may also schedule a direct consultation slot or speak with executive management.',
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          quickReplies: ['Schedule Consultation', 'Direct Executive Contact'],
        },
      ]);
    }
  };

  const handleQuickReply = (reply: string) => {
    if (reply === 'Review Project Brief') {
      if (currentBrief || state.generatedBrief) {
        setIsBriefModalOpen(true);
      } else {
        const brief = supabaseService.generateDefaultBrief(state.requirements.category || 'Website & Web Platforms', state.client);
        setCurrentBrief(brief);
        setIsBriefModalOpen(true);
      }
      return;
    }

    if (reply === 'Schedule Consultation') {
      setIsBookingModalOpen(true);
      return;
    }

    if (reply === 'Direct Executive Contact' || reply === 'Speak with Dhenze Languisan (CEO)') {
      setIsEscalationModalOpen(true);
      return;
    }

    handleSendMessage(reply);
  };

  const handleResetConversation = () => {
    if (isVoiceActive || isVoiceStarting) {
      aiVoiceService.stopSession();
    }
    setVoiceStatus('disconnected');
    setVoiceConsentPending(false);
    setIsVoiceStarting(false);
    try {
      localStorage.removeItem('opm_consultant_messages');
      localStorage.removeItem('opm_consultant_state');
    } catch {
      // ignore storage errors
    }
    setState(INITIAL_CONSULTATION_STATE);
    setCurrentBrief(null);
    setMessages([
      {
        id: `msg-welcome-reset-${Date.now()}`,
        sender: 'ai',
        text: `Consultation session reset. Welcome to OPHIREUM MULTIMEDIA PRODUCTION. Explore any of our 10 service divisions or describe your business goal to generate a tailored Project Brief.`,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        stage: 'welcome',
        quickReplies: [
          'Website & Digital Experiences',
          'AI Solutions & AI Agents',
          'Blockchain & Web3 Development',
          'Signature Transformation Packages',
        ],
      },
    ]);
  };

  // Stage progress calculation
  const getStageStep = () => {
    switch (state.currentStage) {
      case 'welcome': return 1;
      case 'category': return 1;
      case 'problem': return 2;
      case 'features': return 2;
      case 'client_info': return 3;
      case 'recommendation': return 3;
      case 'brief_ready': return 4;
      case 'scheduling': return 4;
      case 'confirmed': return 4;
      default: return 1;
    }
  };

  const portalTarget = typeof document !== 'undefined' ? document.body : null;

  const floatingUi = (
    <>
      {/* =========================================================================
          FLOATING LAUNCHER BUTTON (Bottom-Right — Single Viewport Fixed Portal)
          ========================================================================= */}
      {!isOpen && (
        <div
          data-testid="ai-consultant-launcher-container"
          className="fixed z-[9990] flex items-center gap-3 pointer-events-none"
          style={{
            right: 'max(1rem, env(safe-area-inset-right, 0px))',
            bottom: 'max(1rem, env(safe-area-inset-bottom, 0px))',
          }}
        >
          {/* Subtle Callout Bubble */}
          {hasUnreadNotice && (
            <div className="hidden sm:flex items-center gap-2 px-3.5 py-2 bg-[#111827] border border-[#00C2C7]/30 text-xs text-slate-200 rounded-xl shadow-2xl animate-fade-in pointer-events-auto">
              <span className="w-2 h-2 rounded-full bg-[#00C2C7] animate-ping pointer-events-none" />
              <span>Two-way AI voice enabled: <strong>Speak with AI Solutions</strong></span>
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setHasUnreadNotice(false); }}
                className="text-slate-500 hover:text-slate-300 ml-1 cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}

          <button
            type="button"
            data-testid="ai-consultant-launcher"
            onClick={() => {
              setIsOpen(true);
              setIsMinimized(false);
              setHasUnreadNotice(false);
            }}
            className="pointer-events-auto touch-manipulation select-none group relative flex items-center gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-3 sm:py-3.5 min-h-[52px] min-w-[52px] bg-gradient-to-r from-[#111827] via-[#1a2336] to-[#0d1627] text-white rounded-2xl border border-[#00C2C7]/60 shadow-[0_10px_30px_rgba(0,194,199,0.28)] hover:shadow-[0_15px_35px_rgba(0,194,199,0.42)] transition-shadow duration-300 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00C2C7]"
            aria-label="Open AI Solutions Consultant"
            aria-expanded={isOpen}
          >
            {/* Outer Glow Ring — strictly pointer-events-none so taps never miss button */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-0.5 rounded-2xl bg-gradient-to-r from-[#00C2C7] via-[#D4AF37] to-[#00C2C7] opacity-25 group-hover:opacity-60 blur transition duration-300"
            />

            <div className="relative flex items-center gap-2.5 pointer-events-none">
              <BrandLogo variant="emblem" size="md" ring="brand" decorative />

              <div className="text-left hidden sm:block">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-white tracking-wide uppercase">AI Voice & Chat</span>
                  <span className="w-1.5 h-1.5 rounded-full bg-[#00C2C7]" />
                </div>
                <p className="text-[10px] font-mono text-[#00C2C7]">OPHIREUM SOLUTIONS</p>
              </div>

              <div className="w-8 h-8 rounded-lg bg-[#00C2C7]/10 flex items-center justify-center text-[#00C2C7] border border-[#00C2C7]/20 group-hover:bg-[#00C2C7] group-hover:text-[#0B1220] transition-colors">
                <Mic className="w-4 h-4" />
              </div>
            </div>
          </button>
        </div>
      )}

      {/* =========================================================================
          EXPANDABLE CHAT & VOICE PANEL (Single Viewport Fixed Portal, 100dvh Safe)
          ========================================================================= */}
      {isOpen && (
        <div
          role="dialog"
          aria-label="OPHIREUM AI Solutions Consultant"
          data-testid="ai-consultant-dialog"
          style={{
            right: 'max(0.75rem, env(safe-area-inset-right, 0px))',
            bottom: 'max(0.75rem, env(safe-area-inset-bottom, 0px))',
          }}
          className={`fixed z-[9995] bg-[#0B1220] border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden transition-all duration-200 ${
            isMinimized
              ? 'w-[min(20rem,calc(100vw-24px))] h-16'
              : 'w-[calc(100vw-24px)] sm:w-[460px] md:w-[500px] h-[min(670px,calc(100dvh-24px))] max-h-[calc(100dvh-24px)]'
          }`}
        >
          {/* Top Header */}
          <div className="px-4 py-3 bg-[#111827] border-b border-slate-800 flex items-center justify-between gap-2 select-none">
            <div className="flex items-center gap-2.5">
              <div className="relative shrink-0">
                <BrandLogo variant="emblem" size="sm" ring="brand" decorative />
                <span className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#111827] ${
                  isVoiceActive ? 'bg-[#00C2C7] animate-pulse' : 'bg-emerald-400'
                }`} />
              </div>

              <div>
                <div className="flex items-center gap-1.5">
                  <h3 className="text-xs font-bold text-white tracking-wide">OPHIREUM AI Solutions</h3>
                  <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                    isVoiceActive
                      ? 'text-[#00C2C7] bg-[#00C2C7]/15 border-[#00C2C7]/40 font-bold'
                      : 'text-slate-400 bg-slate-800 border-slate-700'
                  }`}>
                    {isVoiceActive ? 'VOICE ACTIVE' : 'ONLINE'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-400">Executive Discovery & Scope Architect</p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {/* Language Switcher */}
              <div className="relative mr-1">
                <button
                  onClick={() => handleLanguageChange(voiceLanguage === 'en-US' ? 'fil-PH' : 'en-US')}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[10px] font-mono border border-slate-700 transition-colors cursor-pointer"
                  title="Toggle Language: English / Filipino"
                >
                  <Globe className="w-3 h-3 text-[#00C2C7]" />
                  <span>{voiceLanguage === 'en-US' ? 'EN' : 'FIL'}</span>
                </button>
              </div>

              <button
                onClick={handleResetConversation}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title="Reset conversation"
                aria-label="Reset conversation"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <button
                onClick={() => setIsMinimized(!isMinimized)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title={isMinimized ? 'Expand' : 'Minimize'}
                aria-label={isMinimized ? 'Expand' : 'Minimize'}
              >
                {isMinimized ? <Maximize2 className="w-3.5 h-3.5" /> : <Minimize2 className="w-3.5 h-3.5" />}
              </button>

              <button
                onClick={() => {
                  if (isVoiceActive || isVoiceStarting) {
                    aiVoiceService.stopSession();
                    setVoiceStatus('disconnected');
                  }
                  setVoiceConsentPending(false);
                  setIsVoiceStarting(false);
                  setIsOpen(false);
                }}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                title="Close"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {!isMinimized && (
            <>
              {/* Stage Progress Bar */}
              <div className="px-4 py-2 bg-slate-900/90 border-b border-slate-800/80 flex items-center justify-between text-[11px] text-slate-400">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono text-[#00C2C7] uppercase font-bold">Discovery Phase</span>
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4].map((step) => {
                      const active = step <= getStageStep();
                      return (
                        <div
                          key={step}
                          className={`h-1.5 rounded-full transition-all duration-300 ${
                            active ? 'w-6 bg-[#00C2C7]' : 'w-2 bg-slate-700'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {currentBrief && (
                    <button
                      onClick={() => setIsBriefModalOpen(true)}
                      className="text-[10px] font-mono text-[#D4AF37] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <FileText className="w-3 h-3" />
                      <span>Brief</span>
                    </button>
                  )}
                  <button
                    onClick={() => setIsBookingModalOpen(true)}
                    className="text-[10px] font-mono text-[#00C2C7] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <Calendar className="w-3 h-3" />
                    <span>Book</span>
                  </button>
                </div>
              </div>

              {/* Voice Error Notice if any */}
              {voiceError && (
                <div className="px-4 py-2 bg-amber-950/60 border-b border-amber-500/30 flex items-center gap-2 text-xs text-amber-200">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-400 flex-shrink-0" />
                  <span className="text-[11px] leading-tight flex-1">{voiceError}</span>
                  <button onClick={() => setVoiceError(null)} className="text-amber-400 hover:text-white cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Degraded Service Notice when Gemini live API is unavailable */}
              {degradedNotice && !voiceError && (
                <div className="px-4 py-2 bg-slate-900/95 border-b border-cyan-500/25 flex items-center gap-2 text-xs text-slate-300">
                  <AlertCircle className="w-3.5 h-3.5 text-[#00C2C7] flex-shrink-0" />
                  <span className="text-[11px] leading-tight flex-1">{degradedNotice}</span>
                  <button onClick={() => setDegradedNotice(null)} className="text-slate-400 hover:text-white cursor-pointer">
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )}

              {/* Chat Thread */}
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {messages.map((msg) => {
                  const isAi = msg.sender === 'ai';
                  const isVoiceMsg = msg.text.startsWith('[Voice Consultation]:');

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${isAi ? 'items-start' : 'items-end'}`}
                    >
                      <div className="flex items-start gap-2 max-w-[88%]">
                        {isAi && (
                          <div className="w-6 h-6 rounded-lg bg-[#111827] border border-cyan-500/40 flex-shrink-0 flex items-center justify-center text-[#00C2C7] mt-0.5">
                            <Bot className="w-3.5 h-3.5" />
                          </div>
                        )}

                        <div>
                          <div
                            className={`p-3.5 rounded-2xl text-xs sm:text-[13px] leading-relaxed whitespace-pre-line ${
                              isAi
                                ? 'bg-slate-900 border border-slate-800 text-slate-100 rounded-tl-sm'
                                : 'bg-gradient-to-r from-[#00C2C7] to-[#009b9f] text-[#0B1220] font-medium rounded-tr-sm shadow-md'
                            }`}
                          >
                            {isVoiceMsg ? (
                              <div className="space-y-1">
                                <span className="inline-flex items-center gap-1 text-[10px] font-mono text-[#0B1220] opacity-80 uppercase font-bold">
                                  <Mic className="w-3 h-3" />
                                  <span>Voice Input</span>
                                </span>
                                <div>{msg.text.replace('[Voice Consultation]: ', '')}</div>
                              </div>
                            ) : (
                              msg.text
                            )}
                          </div>

                          <div
                            className={`mt-1 flex items-center gap-2 text-[10px] font-mono ${
                              isAi ? 'text-slate-500' : 'text-slate-400 justify-end'
                            }`}
                          >
                            <span>{msg.timestamp}</span>
                            {isAi && <span>· OPHIREUM AI Core</span>}
                          </div>

                          {/* Action Buttons for AI message if available */}
                          {isAi && msg.suggestedAction === 'schedule_meeting' && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                onClick={() => setIsBriefModalOpen(true)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <FileText className="w-3.5 h-3.5 text-[#D4AF37]" />
                                <span>Inspect Project Brief</span>
                              </button>
                              <button
                                onClick={() => setIsBookingModalOpen(true)}
                                className="px-3 py-1.5 rounded-lg bg-[#00C2C7] hover:bg-[#00d8de] text-[#0B1220] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                              >
                                <Calendar className="w-3.5 h-3.5" />
                                <span>Schedule Consultation</span>
                              </button>
                            </div>
                          )}

                          {isAi && msg.suggestedAction === 'talk_to_human' && (
                            <div className="mt-3 flex flex-wrap gap-2">
                              <button
                                onClick={() => setIsEscalationModalOpen(true)}
                                className="px-3 py-1.5 rounded-lg bg-[#D4AF37] hover:bg-[#e4be46] text-[#0B1220] text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shadow-md"
                              >
                                <Phone className="w-3.5 h-3.5" />
                                <span>Contact CEO Dhenze Languisan</span>
                              </button>
                              <button
                                onClick={() => setIsBookingModalOpen(true)}
                                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold flex items-center gap-1.5 border border-slate-700 transition-colors cursor-pointer"
                              >
                                <Calendar className="w-3.5 h-3.5 text-[#00C2C7]" />
                                <span>Book Calendar Slot</span>
                              </button>
                            </div>
                          )}

                          {/* Recommended Catalog Service Cards */}
                          {isAi && msg.recommendedServiceIds && msg.recommendedServiceIds.length > 0 && (
                            <div className="mt-2.5 space-y-1.5">
                              {msg.recommendedServiceIds
                                .map((id) => SERVICE_CATALOG.find((s) => s.id === id))
                                .filter((s): s is NonNullable<typeof s> => Boolean(s))
                                .map((svc) => {
                                  const price = formatCatalogPrice(svc, 'USD', 58);
                                  return (
                                    <button
                                      key={svc.id}
                                      type="button"
                                      onClick={() =>
                                        handleSendMessage(
                                          `Tell me more about ${svc.title} (${price.primaryLabel}), what is included, and what timeline applies.`
                                        )
                                      }
                                      className="w-full text-left px-3 py-2 rounded-xl bg-slate-900/90 hover:bg-slate-800 border border-[#00C2C7]/25 hover:border-[#00C2C7]/60 transition-colors cursor-pointer flex items-center justify-between gap-2"
                                    >
                                      <span className="text-[11px] font-semibold text-white truncate">
                                        {svc.title}
                                      </span>
                                      <span className="text-[10px] font-mono text-[#00C2C7] shrink-0 tabular-nums">
                                        {price.primaryLabel}
                                      </span>
                                    </button>
                                  );
                                })}
                            </div>
                          )}

                          {/* Quick replies */}
                          {isAi && msg.quickReplies && msg.quickReplies.length > 0 && (
                            <div className="mt-2.5 flex flex-wrap gap-1.5">
                              {msg.quickReplies.map((reply, idx) => (
                                <button
                                  key={idx}
                                  onClick={() => handleQuickReply(reply)}
                                  className="text-[11px] px-2.5 py-1 rounded-lg bg-slate-800/90 hover:bg-[#00C2C7]/20 hover:border-[#00C2C7]/50 text-slate-300 hover:text-white border border-slate-700/80 transition-all cursor-pointer"
                                >
                                  {reply}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {/* Typing Indicator */}
                {isTyping && (
                  <div className="flex items-center gap-2 text-slate-400 text-xs font-mono">
                    <div className="w-6 h-6 rounded-lg bg-[#111827] border border-cyan-500/40 flex items-center justify-center text-[#00C2C7]">
                      <Bot className="w-3.5 h-3.5 animate-spin" />
                    </div>
                    <span className="flex items-center gap-1">
                      <span>Synthesizing technical response</span>
                      <span className="animate-bounce">.</span>
                      <span className="animate-bounce delay-100">.</span>
                      <span className="animate-bounce delay-200">.</span>
                    </span>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>

              {/* =========================================================================
                  REAL-TIME VOICE CONTROL & WAVEFORM CENTER
                  ========================================================================= */}
              {isVoiceActive ? (
                <div
                  data-testid="voice-active-controls"
                  data-voice-status={voiceStatus}
                  data-voice-lifecycle={voiceLifecycle}
                  data-mic-muted={String(isMicMuted)}
                  data-speaker-muted={String(isSpeakerMuted)}
                  className="px-4 py-3 bg-[#111827] border-t border-cyan-500/30 flex flex-col gap-2.5"
                >
                  {/* Row 1: Status & Live Audio Waveform Strip */}
                  <div className="flex items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-2 min-w-0 shrink-0">
                      {voiceLifecycle === 'RECONNECTING' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-300">
                          <span className="w-2 h-2 rounded-full bg-amber-300 animate-pulse" />
                          <span>RECONNECTING</span>
                        </span>
                      ) : voiceStatus === 'connecting' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#00C2C7]">
                          <span className="w-2 h-2 rounded-full bg-[#00C2C7] animate-pulse" />
                          <span>CONNECTING</span>
                        </span>
                      ) : voiceStatus === 'listening' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-400">
                          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                          <span>LISTENING</span>
                        </span>
                      ) : voiceStatus === 'thinking' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-amber-400">
                          <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
                          <span>ARCHITECTING</span>
                        </span>
                      ) : voiceStatus === 'speaking' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-[#00C2C7]">
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>SPEAKING</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
                          <span className="w-2 h-2 rounded-full bg-slate-500" />
                          <span>{isMicMuted ? 'MIC MUTED' : 'VOICE READY'}</span>
                        </span>
                      )}
                    </div>

                    {/* Animated Waveform Visualization (16 Bars) */}
                    <div className="flex items-center gap-1 h-5 shrink-0" aria-hidden="true">
                      {[...Array(16)].map((_, i) => {
                        const heightPercent = isVoiceActive
                          ? Math.max(15, Math.min(100, (audioVolume * (0.6 + Math.sin(i * 0.7) * 0.4))))
                          : 15;
                        return (
                          <div
                            key={i}
                            style={{ height: `${heightPercent}%` }}
                            className={`w-1 rounded-full transition-all duration-75 ${
                              voiceStatus === 'speaking'
                                ? 'bg-[#00C2C7]'
                                : voiceStatus === 'listening'
                                ? 'bg-emerald-400'
                                : 'bg-slate-700'
                            }`}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Row 2: Stable Non-Overflowing Voice Controls (core buttons stay anchored on right) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 min-w-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {!aiVoiceService.supportsNativeSpeechRecognition() && (
                        <button
                          type="button"
                          onClick={handleTogglePushToTalk}
                          className={`px-2 py-1 rounded-lg border text-[10px] font-mono flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                            isPushToTalkActive
                              ? 'bg-emerald-950/80 border-emerald-500 text-emerald-300'
                              : 'bg-slate-800 border-slate-700 text-slate-200 hover:text-white'
                          }`}
                          aria-label={isPushToTalkActive ? 'Stop Recording Voice Clip' : 'Record Voice Clip'}
                          title="Record voice clip for server transcription"
                        >
                          <Mic className="w-2.5 h-2.5 shrink-0" />
                          <span>{isPushToTalkActive ? 'Stop Clip' : 'Record'}</span>
                        </button>
                      )}

                      {voiceStatus === 'speaking' && (
                        <button
                          type="button"
                          onClick={handleInterruptAi}
                          className="px-2 py-1 rounded-lg bg-amber-950/80 hover:bg-amber-900 border border-amber-600/50 text-amber-300 text-[10px] font-mono flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                          aria-label="Interrupt AI speaking"
                          title="Interrupt AI speaking"
                        >
                          <Square className="w-2.5 h-2.5 fill-current shrink-0" />
                          <span>Interrupt</span>
                        </button>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 ml-auto shrink-0">
                      <button
                        type="button"
                        data-testid="voice-mute-toggle"
                        onClick={handleToggleMic}
                        aria-label={isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                        aria-pressed={isMicMuted}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                          isMicMuted
                            ? 'bg-rose-950/70 border-rose-500/50 text-rose-400 hover:bg-rose-900'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                        title={isMicMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                      >
                        {isMicMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                      </button>

                      <button
                        type="button"
                        onClick={handleToggleSpeaker}
                        aria-label={isSpeakerMuted ? 'Unmute Speaker Output' : 'Mute Speaker Output'}
                        aria-pressed={isSpeakerMuted}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer shrink-0 ${
                          isSpeakerMuted
                            ? 'bg-rose-950/70 border-rose-500/50 text-rose-400 hover:bg-rose-900'
                            : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
                        }`}
                        title={isSpeakerMuted ? 'Unmute Speaker Output' : 'Mute Speaker Output'}
                      >
                        {isSpeakerMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>

                      <button
                        type="button"
                        data-testid="voice-end-button"
                        onClick={handleToggleVoice}
                        aria-label="End Voice Conversation"
                        className="px-2.5 py-1 rounded-lg bg-rose-900/60 hover:bg-rose-800 border border-rose-700/60 text-white text-[11px] font-mono flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        title="End Voice Conversation"
                      >
                        <PhoneOff className="w-3 h-3 shrink-0" />
                        <span className="hidden sm:inline">End Voice</span>
                      </button>
                    </div>
                  </div>

                  {/* Live Speech Transcription Preview */}
                  {liveTranscript && (
                    <div className="px-3 py-1.5 rounded-xl bg-slate-900/90 border border-cyan-500/20 text-xs text-slate-300 font-sans flex items-start gap-2 animate-fade-in">
                      <Mic className="w-3 h-3 text-[#00C2C7] flex-shrink-0 mt-0.5" />
                      <span className="italic flex-1 truncate">"{liveTranscript}"</span>
                    </div>
                  )}

                  {/* Audio Input Device Selector & Live Transport Indicator */}
                  <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                    <span className="font-mono uppercase tracking-wider text-[#00C2C7]">
                      {voiceTransport === 'gemini_live_ws' ? 'Live Audio Stream (16k/24k PCM)' : 'Voice Fallback Mode'}
                    </span>
                    {audioDevices.length > 1 && (
                      <select
                        aria-label="Select microphone input device"
                        value={selectedDeviceId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setSelectedDeviceId(nextId);
                          void aiVoiceService.setAudioInputDevice(nextId);
                        }}
                        className="bg-slate-900 border border-slate-700 text-slate-200 rounded px-1.5 py-0.5 text-[10px] max-w-[180px] truncate"
                      >
                        <option value="">Default Microphone</option>
                        {audioDevices.map((d) => (
                          <option key={d.deviceId} value={d.deviceId}>
                            {d.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  {/* Voice Privacy Disclosure */}
                  <div
                    data-testid="voice-disclosure-panel"
                    className="flex items-center gap-1.5 text-[10px] text-slate-400 leading-tight"
                  >
                    <Shield className="w-3 h-3 text-[#00C2C7] shrink-0" />
                    <span>
                      Voice Disclosure: Microphone audio is used only for real-time consultation and is not permanently stored.
                    </span>
                  </div>
                </div>
              ) : voiceConsentPending ? (
                /* Pre-Microphone Voice Disclosure & Explicit Consent Panel (Displayed BEFORE getUserMedia on all browsers) */
                <div
                  data-testid="voice-disclosure-panel"
                  className="px-4 py-3 bg-[#111827] border-t border-[#00C2C7]/40 space-y-2.5"
                >
                  <div className="flex items-start gap-2 text-[11px] text-slate-200 leading-snug">
                    <Shield className="w-4 h-4 text-[#00C2C7] shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-white">Voice Disclosure &amp; Microphone Consent</p>
                      <p className="text-[10.5px] text-slate-300 mt-0.5">
                        Voice Disclosure: Microphone audio is used only for real-time consultation and is not permanently stored. Text consultation remains available if you prefer not to enable your microphone.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      data-testid="voice-consent-cancel"
                      onClick={handleCancelVoiceConsent}
                      disabled={isVoiceStarting}
                      className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 text-[11px] font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      data-testid="voice-consent-confirm"
                      onClick={handleConfirmVoiceConsent}
                      disabled={isVoiceStarting}
                      className="px-3 py-1.5 rounded-lg bg-[#00C2C7] hover:bg-[#00d6dc] text-[#0B1220] text-[11px] font-bold transition-colors cursor-pointer flex items-center gap-1.5 disabled:opacity-60"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>{isVoiceStarting ? 'Enabling Microphone...' : 'Confirm & Enable Microphone'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                /* Voice Launch Callout Strip */
                <div className="px-4 py-2 bg-[#111827]/90 border-t border-slate-800 flex items-center justify-between text-[11px]">
                  <div className="flex items-center gap-2 text-slate-400">
                    <Sparkles className="w-3.5 h-3.5 text-[#00C2C7]" />
                    <span>Real-time two-way voice consultation</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    className="px-3 py-1 rounded-lg bg-[#00C2C7]/15 hover:bg-[#00C2C7] text-[#00C2C7] hover:text-[#0B1220] border border-[#00C2C7]/40 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    <span>Start Voice</span>
                  </button>
                </div>
              )}

              {/* Chat Input Bar */}
              <div className="p-3 bg-[#111827] border-t border-slate-800">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSendMessage();
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    data-testid="ai-consultant-input"
                    aria-label="Message AI Solutions Consultant"
                    maxLength={2000}
                    value={inputMessage}
                    onChange={(e) => setInputMessage(e.target.value)}
                    placeholder={
                      isVoiceActive
                        ? 'Voice is active, speak aloud or type here...'
                        : 'Describe your project or type a question...'
                    }
                    className="flex-1 min-w-0 px-3.5 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs sm:text-sm text-white placeholder-slate-500 focus:outline-none focus:border-[#00C2C7] transition-colors"
                  />

                  {/* Mic Quick Trigger */}
                  <button
                    type="button"
                    onClick={handleToggleVoice}
                    className={`p-2.5 rounded-xl border transition-all cursor-pointer ${
                      isVoiceActive
                        ? 'bg-[#00C2C7] text-[#0B1220] border-[#00C2C7] shadow-lg shadow-[#00C2C7]/30'
                        : 'bg-slate-900 hover:bg-slate-800 text-slate-400 hover:text-[#00C2C7] border-slate-700'
                    }`}
                    title={isVoiceActive ? 'Voice Conversation Active' : 'Start Voice Conversation'}
                    aria-label="Toggle voice"
                  >
                    <Mic className="w-4 h-4" />
                  </button>

                  <button
                    type="submit"
                    disabled={!inputMessage.trim() || isTyping}
                    className="p-2.5 rounded-xl bg-[#00C2C7] hover:bg-[#00d8de] text-[#0B1220] font-bold disabled:opacity-40 disabled:cursor-not-allowed transition-all cursor-pointer shadow-md"
                    aria-label="Send message"
                  >
                    <Send className="w-4 h-4" />
                  </button>
                </form>
              </div>
            </>
          )}
        </div>
      )}

      {/* =========================================================================
          STRUCTURED PROJECT BRIEF MODAL
          ========================================================================= */}
      <ProjectBriefModal
        isOpen={isBriefModalOpen}
        onClose={() => setIsBriefModalOpen(false)}
        brief={currentBrief}
        onScheduleConsultation={() => {
          setIsBriefModalOpen(false);
          setIsBookingModalOpen(true);
        }}
      />

      {/* =========================================================================
          SMART APPOINTMENT BOOKING MODAL
          ========================================================================= */}
      <AppointmentBookingModal
        isOpen={isBookingModalOpen}
        onClose={() => setIsBookingModalOpen(false)}
        projectBrief={currentBrief}
        initialClientData={state.client}
        onAppointmentBooked={(appointment: ConsultationAppointment) => {
          setState((prev) => ({
            ...prev,
            currentStage: 'confirmed',
            scheduledAppointment: appointment,
          }));
          const isConfirmedCalendar = appointment.status === 'confirmed';
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-confirmed-${Date.now()}`,
              sender: 'ai',
              text: isConfirmedCalendar
                ? `Your consultation appointment is confirmed!\n\n• Reference: ${appointment.referenceCode}\n• Date & Time: ${appointment.scheduledDate} at ${appointment.scheduledTimeSlot} (${appointment.clientTimezone})\n• Mode: ${appointment.consultationType.toUpperCase()}`
                : `Your consultation request has been registered (${appointment.status.replace('_', ' ')}).\n\n• Reference: ${appointment.referenceCode}\n• Requested Date & Time: ${appointment.scheduledDate} at ${appointment.scheduledTimeSlot} (${appointment.clientTimezone})\n• Channel: ${appointment.consultationType.toUpperCase()}\n\nOur executive coordinator will issue your final calendar invite shortly.`,
              timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
              stage: 'schedule',
              suggestedAction: 'talk_to_human',
              quickReplies: ['Direct Executive Contact'],
            },
          ]);
        }}
      />

      {/* =========================================================================
          EXECUTIVE ESCALATION MODAL (Founder & CEO Direct Channel)
          ========================================================================= */}
      {isEscalationModalOpen && (
        <div className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-lg bg-[#0B1220] border border-[#00C2C7]/40 rounded-2xl shadow-2xl overflow-hidden p-6">
            <div className="flex items-center justify-between pb-4 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <BrandLogo variant="emblem" size="md" ring="gold" decorative />
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">Executive Escalation Channel</h3>
                  <p className="text-xs text-slate-400">Direct leadership communication</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsEscalationModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4">
              <div className="p-4 rounded-xl bg-slate-900 border border-slate-800">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[10px] font-mono text-[#D4AF37] uppercase tracking-wider">Founder & Chief Executive Officer</span>
                    <h4 className="text-base font-bold text-white mt-0.5">{COMPANY_CONFIG.founderCeo}</h4>
                    <p className="text-xs text-slate-400 mt-1">
                      Direct executive oversight for high-value media productions, enterprise contracts, and proprietary technology architecture.
                    </p>
                  </div>
                  <span className="text-[10px] font-mono text-[#00C2C7] bg-[#00C2C7]/10 px-2 py-0.5 rounded border border-[#00C2C7]/30 shrink-0">
                    EXECUTIVE SUITE
                  </span>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-800/80 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-[#00C2C7]" />
                      <span>Direct Mobile / WhatsApp:</span>
                    </span>
                    <a
                      href={`tel:${COMPANY_CONFIG.mobile.replace(/\s+/g, '')}`}
                      className="font-mono text-white font-bold hover:text-[#00C2C7] transition-colors"
                    >
                      {COMPANY_CONFIG.mobile}
                    </a>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <Building className="w-3.5 h-3.5 text-[#00C2C7]" />
                      <span>Executive Suite:</span>
                    </span>
                    <span className="text-slate-300 font-medium text-right">KMC | One West Aeropark</span>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-400 flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#00C2C7]" />
                      <span>Freeport Location:</span>
                    </span>
                    <span className="text-slate-300 text-right">Clark Freeport Zone, Pampanga</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <a
                  href={`tel:${COMPANY_CONFIG.mobile.replace(/\s+/g, '')}`}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-[#00C2C7] to-[#009b9f] text-[#0B1220] font-bold text-xs text-center flex items-center justify-center gap-2 shadow-lg hover:brightness-110 transition-all cursor-pointer"
                >
                  <Phone className="w-4 h-4" />
                  <span>Call {COMPANY_CONFIG.mobile}</span>
                </a>
                <button
                  type="button"
                  onClick={() => {
                    setIsEscalationModalOpen(false);
                    setIsBookingModalOpen(true);
                  }}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs border border-slate-700 flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <Calendar className="w-4 h-4 text-[#00C2C7]" />
                  <span>Book Formal Calendar</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );

  return portalTarget ? createPortal(floatingUi, portalTarget) : floatingUi;
};
