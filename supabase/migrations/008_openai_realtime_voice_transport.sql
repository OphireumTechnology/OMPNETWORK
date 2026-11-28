ALTER TABLE public.ai_voice_sessions
  DROP CONSTRAINT IF EXISTS ai_voice_sessions_transport_check,
  ADD CONSTRAINT ai_voice_sessions_transport_check
    CHECK (transport IN ('openai_realtime_ws', 'gemini_live_ws', 'http_wav_tts', 'browser_fallback'));
