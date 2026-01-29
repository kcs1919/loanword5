import { GoogleGenAI, Modality } from "@google/genai";

// Audio context singleton
let audioContext: AudioContext | null = null;

// Exported function to initialize/resume AudioContext on user gesture (e.g., Start button)
export const prepareAudioContext = async () => {
  if (!audioContext) {
    audioContext = new (window.AudioContext || (window as any).webkitAudioContext)({
      sampleRate: 24000, 
    });
  }
  if (audioContext.state === 'suspended') {
    try {
      await audioContext.resume();
    } catch (e) {
      console.warn("AudioContext resume failed:", e);
    }
  }
  return audioContext;
};

// Helper to decode base64
function decode(base64: string) {
  const binaryString = atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

// Helper to decode raw audio data
async function decodeAudioData(
  data: Uint8Array,
  ctx: AudioContext,
  sampleRate: number = 24000,
  numChannels: number = 1,
): Promise<AudioBuffer> {
  const dataInt16 = new Int16Array(data.buffer);
  const frameCount = dataInt16.length / numChannels;
  const buffer = ctx.createBuffer(numChannels, frameCount, sampleRate);

  for (let channel = 0; channel < numChannels; channel++) {
    const channelData = buffer.getChannelData(channel);
    for (let i = 0; i < frameCount; i++) {
      channelData[i] = dataInt16[i * numChannels + channel] / 32768.0;
    }
  }
  return buffer;
}

export const playThaiPronunciation = async (text: string): Promise<void> => {
  try {
    const apiKey = process.env.API_KEY;
    if (!apiKey) {
      fallbackTTS(text);
      return;
    }

    // Ensure context is ready before API call
    const ctx = await prepareAudioContext();

    const ai = new GoogleGenAI({ apiKey });
    
    // Using Gemini 2.5 Flash TTS model with a timeout race
    const apiCall = ai.models.generateContent({
      model: "gemini-2.5-flash-preview-tts",
      contents: [{ parts: [{ text: text }] }],
      config: {
        responseModalities: [Modality.AUDIO],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: { voiceName: 'Kore' }, 
          },
        },
      },
    });

    // Timeout after 5 seconds to prevent hanging
    const timeout = new Promise<never>((_, reject) => 
      setTimeout(() => reject(new Error("API timeout")), 5000)
    );

    const response = await Promise.race([apiCall, timeout]);

    const base64Audio = (response as any).candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;

    if (!base64Audio) {
      throw new Error("No audio data returned from Gemini.");
    }

    const audioBytes = decode(base64Audio);
    const audioBuffer = await decodeAudioData(audioBytes, ctx);
    
    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);
    source.start();

  } catch (error) {
    console.error("Gemini TTS failed, falling back to browser TTS:", error);
    fallbackTTS(text);
  }
};

const fallbackTTS = (text: string) => {
  // Check if browser supports speech synthesis
  if (!('speechSynthesis' in window)) return;
  
  // Cancel any ongoing speech
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = 'th-TH'; 
  utterance.rate = 0.9;
  window.speechSynthesis.speak(utterance);
};