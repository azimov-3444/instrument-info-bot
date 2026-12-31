/* global process */

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_OPENAI_STT_MODEL = 'whisper-1';
const DEFAULT_OPENAI_CHAT_MODEL = 'gpt-4o-mini';

const UZBEK_TRANSCRIPTION_PROMPT = [
    "Ushbu ovozli xabarni o'zbek tilida (lotin alifbosida) aniq va to'g'ri matnga o'girib ber.",
    "Gap instrumentlar va ularning texnik xarakteristikalari haqida bo'lishi mumkin: raqamlar, modellar, volt, vatt, gramm, millimetr kabi o'lchov birliklarini aniq yoz.",
    "Foydalanuvchi jaydari (so'zlashuv) tilda gapirgan bo'lishi mumkin — hech bir muhim detalni tushirib qoldirma.",
    "Faqat transkripsiya qilingan matnning o'zini qaytar, ortiqcha izoh qo'shma."
].join(' ');

export const getAIProviderInfo = () => {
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
            model: (process.env.OPENAI_STT_MODEL || DEFAULT_OPENAI_STT_MODEL).trim()
        };
    }
    return { enabled: false, provider: 'none', model: '' };
};

// Backwards-compatible alias
export const getVoiceProviderInfo = getAIProviderInfo;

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
        const model = (process.env.OPENAI_STT_MODEL || DEFAULT_OPENAI_STT_MODEL).trim();
        return transcribeWithOpenAI(audioBuffer, mimeType, openaiKey, model);
    }

    throw new Error(
        "AI token kiritilmagan! .env fayliga GEMINI_API_KEY yoki OPENAI_API_KEY qo'shing."
    );
};

const buildStructuringPrompt = (product, rawNotes) => {
    const productMeta = [
        `ID: #${product.id}`,
        `Nomi: ${product.name_uz || product.name || ''}`,
        product.category_name ? `Kategoriya: ${product.category_name}` : '',
        product.price ? `Narxi: ${Number(product.price).toLocaleString('ru-RU')} so'm` : ''
    ].filter(Boolean).join('\n');

    return `Sen "999 Premium Tools" instrumentlar do'koni uchun professional texnik muharrir va AI bilimlar bazasi mutaxassisisisan.

Foydalanuvchi (do'kon mutaxassisi) quyidagi instrument haqida jaydari (oddiy so'zlashuv) o'zbek tilida ma'lumot berdi.
Sening vazifang — ushbu ma'lumotdagi BARCHA fakt, detal, xususiyat va eslatmalarni yo'qotmasdan, adabiy, aniq, tushunarli o'zbek tilida (lotin alifbosida) ikki maqsadga tayyor qilib tartiblab berish:
1. Kelajakda mijozlarga avtomatik javob beradigan AI Chat-yordamchi (RAG / AI server) uchun to'liq bilimlar bazasi.
2. Veb-sayt mahsulot sahifasi uchun chiroyli, qisqa va sotuvga tayyor opisaniya.

QAT'IY QOIDALAR:
- Foydalanuvchi aytgan HECH BIR muhim detalni tushirib qoldirma (ishlatilishi, ustunliklari, kamchiliklari, qanday holatda tavsiya qilinishi, o'lchamlari, quvvati, komplektatsiyasi va h.k.).
- O'zingdan YOLG'ON texnik raqam, quvvat, kafolat yoki foydalanuvchi aytmagan xususiyatlarni ASLO TO'QIMA!
- Jaydari so'zlar, takrorlanishlar va og'zaki nutq xatolarini chiroyli adabiy o'zbek tiliga to'g'irla.
- Faqat toza JSON qaytar, boshqa hech qanday matn yoki markdown belgilari (\`\`\`) yozma.

INSTRUMENT MA'LUMOTLARI:
${productMeta}

FOYDALANUVCHI BERGAN MA'LUMOT (jaydari tilda):
"""
${rawNotes}
"""

QUYIDAGI ANIQ JSON FORMATIDA JAVOB QAYTAR:
{
  "website_description": "Veb-sayt mahsulot sahifasi uchun chiroyli, aniq va sotuvga tayyor o'zbekcha opisaniya (2-4 ta ravon gap va kerak bo'lsa qisqa asosiy xususiyatlar). Mijoz o'qiganda darhol tushunadigan bo'lsin.",
  "ai_knowledge": "AI chat-yordamchi uchun to'liq, batafsil va tartibli matn: instrument nima ekani, qayerda va qanday ishlatilishi, barcha texnik jihatlari, afzalliklari, foydalanuvchi aytgan har bir nozik detal va mijozga qanday tavsiya qilish kerakligi to'liq yozilsin.",
  "specs": [
    { "label": "Xususiyat nomi (masalan: Quvvati, O'lchami, Materiali)", "value": "Qiymati" }
  ],
  "usage_areas": ["Qayerda / nima uchun ishlatiladi 1", "Qayerda ishlatiladi 2"],
  "highlights": ["Asosiy afzalligi 1", "Asosiy afzalligi 2"],
  "faq": [
    { "q": "Mijoz so'rashi mumkin bo'lgan tabiiy savol", "a": "Faqat yuqoridagi faktlarga asoslangan aniq javob" }
  ]
}`;
};

const parseJsonFromAI = (rawText = '') => {
    const cleaned = String(rawText)
        .trim()
        .replace(/^```json\s*/i, '')
        .replace(/^```\s*/i, '')
        .replace(/\s*```$/i, '')
        .trim();

    const firstBrace = cleaned.indexOf('{');
    const lastBrace = cleaned.lastIndexOf('}');
    const jsonSlice = firstBrace !== -1 && lastBrace !== -1
        ? cleaned.slice(firstBrace, lastBrace + 1)
        : cleaned;

    const parsed = JSON.parse(jsonSlice);

    return {
        website_description: String(parsed.website_description || '').trim(),
        ai_knowledge: String(parsed.ai_knowledge || '').trim(),
        specs: Array.isArray(parsed.specs)
            ? parsed.specs
                .filter((s) => s && (s.label || s.value))
                .map((s) => ({ label: String(s.label || '').trim(), value: String(s.value || '').trim() }))
            : [],
        usage_areas: Array.isArray(parsed.usage_areas)
            ? parsed.usage_areas.map((x) => String(x || '').trim()).filter(Boolean)
            : [],
        highlights: Array.isArray(parsed.highlights)
            ? parsed.highlights.map((x) => String(x || '').trim()).filter(Boolean)
            : [],
        faq: Array.isArray(parsed.faq)
            ? parsed.faq
                .filter((f) => f && f.q && f.a)
                .map((f) => ({ q: String(f.q).trim(), a: String(f.a).trim() }))
            : []
    };
};

const structureWithGemini = async (prompt, apiKey, model) => {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: {
                temperature: 0.2,
                responseMimeType: 'application/json'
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
        throw new Error('Gemini bo\'sh javob qaytardi.');
    }
    return parseJsonFromAI(text);
};

const structureWithOpenAI = async (prompt, apiKey, model) => {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
            model,
            temperature: 0.2,
            response_format: { type: 'json_object' },
            messages: [{ role: 'user', content: prompt }]
        })
    });

    const data = await res.json();
    if (!res.ok) {
        const msg = data?.error?.message || `HTTP ${res.status}`;
        throw new Error(`OpenAI API xatoligi: ${msg}`);
    }

    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) {
        throw new Error('OpenAI bo\'sh javob qaytardi.');
    }
    return parseJsonFromAI(text);
};

export const structureInstrumentDescription = async (product, rawNotes) => {
    const geminiKey = (process.env.GEMINI_API_KEY || '').trim();
    const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
    const prompt = buildStructuringPrompt(product, rawNotes);

    if (geminiKey) {
        const model = (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim();
        return structureWithGemini(prompt, geminiKey, model);
    }

    if (openaiKey) {
        const model = (process.env.OPENAI_CHAT_MODEL || DEFAULT_OPENAI_CHAT_MODEL).trim();
        return structureWithOpenAI(prompt, openaiKey, model);
    }

    throw new Error(
        "AI token kiritilmagan! GEMINI_API_KEY yoki OPENAI_API_KEY ni qo'shing."
    );
};
