/* global process */

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_OPENAI_MODEL = 'whisper-1';

const UZBEK_TRANSCRIPTION_PROMPT = [
    "Ushbu ovozli xabarni o'zbek tilida (lotin alifbosida) aniq va to'g'ri matnga o'girib ber.",
    "Gap instrumentlar va ularning texnik xarakteristikalari haqida bo'lishi mumkin: raqamlar, modellar, volt, vatt, gramm, millimetr kabi o'lchov birliklarini aniq va tushunarli yoz.",
    "Imlo va tinish belgilarini tartibga sol, lekin ma'noni o'zgartirma.",
    "Faqat tarjima/transkripsiya qilingan matnning o'zini qaytar, boshqa hech qanday izoh yozma."
].join(' ');

export const getVoiceProviderInfo = () => {
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    const openaiKey = (process.env.OPENAI_API_KEY || '').trim();

    if (geminiKey) {
        return {
            enabled: true,
            provider: 'gemini',
            model: (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim()
        };
    }
    if (openaiKey) {
        return {
            enabled: true,
            provider: 'openai',
            model: (process.env.OPENAI_STT_MODEL || DEFAULT_OPENAI_MODEL).trim()
        };
    }
    return { enabled: false, provider: 'none', model: '' };
};

const transcribeWithGemini = async (audioBuffer, mimeType, apiKey, model) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const base64Audio = audioBuffer.toString('base64');

    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [
                {
                    parts: [
                        { text: UZBEK_TRANSCRIPTION_PROMPT },
                        {
                            inline_data: {
                                mime_type: mimeType || 'audio/ogg',
                                data: base64Audio
                            }
                        }
                    ]
                }
            ],
            generationConfig: {
                temperature: 0.1
            }
        })
    });

    const data = await res.json();
    if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`Gemini API xatoligi: ${msg}`);
    }

    const text = data?.candidates?.[0]?.content?.parts
        ?.map((p) => p.text || '')
        .join('')
        .trim();

    if (!text) {
        throw new Error('Gemini ovozli xabardan matn ajrata olmadi.');
    }
    return text;
};

const transcribeWithOpenAI = async (audioBuffer, mimeType, apiKey, model) => {
    const form = new FormData();
    const ext = mimeType?.includes('mp3') || mimeType?.includes('mpeg') ? 'mp3' : 'ogg';
    form.append('file', new Blob([audioBuffer], { type: mimeType || 'audio/ogg' }), `voice.${ext}`);
    form.append('model', model);
    form.append('language', 'uz');

    const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`
        },
        body: form
    });

    const data = await res.json();
    if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`OpenAI API xatoligi: ${msg}`);
    }

    const text = (data?.text || '').trim();
    if (!text) {
        throw new Error('OpenAI ovozli xabardan matn ajrata olmadi.');
    }
    return text;
};

export const transcribeAudioBuffer = async (audioBuffer, mimeType = 'audio/ogg') => {
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    const openaiKey = (process.env.OPENAI_API_KEY || '').trim();

    if (geminiKey) {
        const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
        return transcribeWithGemini(audioBuffer, mimeType, geminiKey, model);
    }

    if (openaiKey) {
        const model = (process.env.OPENAI_STT_MODEL || DEFAULT_OPENAI_MODEL).trim();
        return transcribeWithOpenAI(audioBuffer, mimeType, openaiKey, model);
    }

    throw new Error(
        "AI token kiritilmagan! .env fayliga GEMINI_API_KEY yoki OPENAI_API_KEY qo'shing."
    );
};
