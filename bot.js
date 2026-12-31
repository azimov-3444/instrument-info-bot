import fs from 'fs';
import {
    loadCatalog,
    getProductById,
    searchInstruments,
    getUndescribedInstruments,
    getCatalogMeta
} from './catalog.js';
import {
    MASTER_TXT_FILE,
    loadAllSaved,
    getSavedInfo,
    saveInstrumentInfo,
    deleteInstrumentInfo,
    getRecentSaved,
    regenerateMasterTxt
} from './storage.js';
import { transcribeAudioBuffer, getVoiceProviderInfo } from './transcribe.js';

const TELEGRAM_API = 'https://api.telegram.org/bot';
const TELEGRAM_FILE_API = 'https://api.telegram.org/file/bot';
const PAGE_SIZE = 8;

const MENU_BUTTONS = {
    SEARCH: '🔍 Instrument qidirish',
    NEXT: '📋 Yozilmaganlar',
    STATS: '📊 Statistika',
    EXPORT: '📄 TXT yuklash'
};

const MAIN_KEYBOARD = {
    keyboard: [
        [{ text: MENU_BUTTONS.SEARCH }, { text: MENU_BUTTONS.NEXT }],
        [{ text: MENU_BUTTONS.STATS }, { text: MENU_BUTTONS.EXPORT }]
    ],
    resize_keyboard: true
};

const escapeHtml = (value = '') =>
    String(value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

const truncate = (str = '', max = 45) => {
    const s = String(str).trim();
    return s.length > max ? s.slice(0, max - 1) + '…' : s;
};

const parseAllowedIds = (raw = '') =>
    raw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

export const createInstrumentInfoBot = ({ token, allowedIds = '' }) => {
    if (!token) {
        throw new Error('INSTRUMENT_BOT_TOKEN topilmadi! .env fayliga bot tokenini kiriting.');
    }

    const allowedSet = new Set(parseAllowedIds(allowedIds));
    const chatStates = new Map();
    let offset = 0;
    let running = false;

    const getState = (chatId) => {
        const key = String(chatId);
        if (!chatStates.has(key)) {
            chatStates.set(key, {
                mode: 'idle',
                productId: null,
                appendMode: false,
                draftLines: [],
                lastQuery: '',
                lastResults: []
            });
        }
        return chatStates.get(key);
    };

    const resetDraft = (chatId) => {
        const state = getState(chatId);
        state.mode = 'idle';
        state.productId = null;
        state.appendMode = false;
        state.draftLines = [];
    };

    const apiCall = async (method, payload = {}) => {
        const res = await fetch(`${TELEGRAM_API}${token}/${method}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!data.ok) {
            throw new Error(`Telegram API [${method}] xatolik: ${data.description || res.status}`);
        }
        return data.result;
    };

    const sendMessage = (chatId, text, extra = {}) =>
        apiCall('sendMessage', {
            chat_id: chatId,
            text,
            parse_mode: 'HTML',
            ...extra
        });

    const downloadTelegramFile = async (fileId) => {
        const fileInfo = await apiCall('getFile', { file_id: fileId });
        if (!fileInfo?.file_path) {
            throw new Error('Telegram fayl manzili topilmadi.');
        }
        const fileUrl = `${TELEGRAM_FILE_API}${token}/${fileInfo.file_path}`;
        const res = await fetch(fileUrl);
        if (!res.ok) {
            throw new Error(`Telegram faylini yuklab bo'lmadi: HTTP ${res.status}`);
        }
        const arrayBuf = await res.arrayBuffer();
        return Buffer.from(arrayBuf);
    };

    const sendDocumentFile = async (chatId, filePath, filename, caption = '') => {
        const buffer = fs.readFileSync(filePath);
        const form = new FormData();
        form.append('chat_id', String(chatId));
        if (caption) {
            form.append('caption', caption);
            form.append('parse_mode', 'HTML');
        }
        form.append('document', new Blob([buffer], { type: 'text/plain;charset=utf-8' }), filename);

        const res = await fetch(`${TELEGRAM_API}${token}/sendDocument`, {
            method: 'POST',
            body: form
        });
        const data = await res.json();
        if (!data.ok) {
            throw new Error(`Telegram API [sendDocument] xatolik: ${data.description || res.status}`);
        }
        return data.result;
    };

    const answerCallback = async (callbackQueryId, text = '') => {
        try {
            await apiCall('answerCallbackQuery', {
                callback_query_id: callbackQueryId,
                text
            });
        } catch {
            // Ignore expired callback errors
        }
    };

    const formatUserLabel = (from = {}) => {
        const fullName = [from.first_name, from.last_name].filter(Boolean).join(' ').trim();
        const username = from.username ? `@${from.username}` : '';
        return [fullName, username].filter(Boolean).join(' ') || `ID:${from.id || ''}`;
    };

    const isAuthorized = (chatId) => {
        if (allowedSet.size === 0) return true;
        return allowedSet.has(String(chatId));
    };

    const buildProductListKeyboard = (products, savedMap, page, prefix) => {
        const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
        const safePage = Math.min(Math.max(0, page), totalPages - 1);
        const slice = products.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

        const rows = slice.map((p) => {
            const done = Boolean(savedMap[String(p.id)]);
            const mark = done ? '✅' : '⬜';
            const label = `${mark} #${p.id} ${truncate(p.name_uz || p.name, 42)}`;
            return [{ text: label, callback_data: `pick:${p.id}` }];
        });

        if (totalPages > 1) {
            const nav = [];
            if (safePage > 0) {
                nav.push({ text: '⬅️ Oldingi', callback_data: `${prefix}:${safePage - 1}` });
            }
            nav.push({ text: `${safePage + 1} / ${totalPages}`, callback_data: 'noop' });
            if (safePage < totalPages - 1) {
                nav.push({ text: 'Keyingi ➡️', callback_data: `${prefix}:${safePage + 1}` });
            }
            rows.push(nav);
        }

        return { inline_keyboard: rows, totalPages, safePage };
    };

    const showSearchResults = async (chatId, query, page = 0, editMessageId = null) => {
        const state = getState(chatId);
        let results;

        if (editMessageId !== null && state.lastQuery === query && state.lastResults.length > 0) {
            const all = await Promise.all(state.lastResults.map((id) => getProductById(id)));
            results = all.filter(Boolean);
        } else {
            results = await searchInstruments(query);
            state.lastQuery = query;
            state.lastResults = results.map((p) => p.id);
        }

        if (results.length === 0) {
            const msg = `❌ <b>«${escapeHtml(query)}»</b> bo'yicha instrument topilmadi.\n\nBoshqa nom, model raqami yoki ID yozib ko'ring.`;
            if (editMessageId) {
                await apiCall('editMessageText', {
                    chat_id: chatId,
                    message_id: editMessageId,
                    text: msg,
                    parse_mode: 'HTML'
                });
            } else {
                await sendMessage(chatId, msg, { reply_markup: MAIN_KEYBOARD });
            }
            return;
        }

        // If exact single match on fresh search, open it directly!
        if (results.length === 1 && editMessageId === null) {
            await showProductCard(chatId, results[0].id);
            return;
        }

        const savedMap = loadAllSaved();
        const { inline_keyboard, safePage, totalPages } = buildProductListKeyboard(
            results,
            savedMap,
            page,
            'sp'
        );

        const text = [
            `🔍 Qidiruv: <b>«${escapeHtml(query)}»</b>`,
            `Topildi: <b>${results.length}</b> ta instrument${totalPages > 1 ? ` (sahifa ${safePage + 1}/${totalPages})` : ''}`,
            '',
            '✅ — ma\'lumot yozilgan | ⬜ — hali yozilmagan',
            'Kerakli instrumentni tanlang:'
        ].join('\n');

        if (editMessageId) {
            await apiCall('editMessageText', {
                chat_id: chatId,
                message_id: editMessageId,
                text,
                parse_mode: 'HTML',
                reply_markup: { inline_keyboard }
            });
        } else {
            await sendMessage(chatId, text, {
                reply_markup: { inline_keyboard }
            });
        }
    };

    const showUndescribedList = async (chatId, page = 0, editMessageId = null) => {
        const savedMap = loadAllSaved();
        const undescribed = await getUndescribedInstruments(savedMap);

        if (undescribed.length === 0) {
            const msg = '🎉 Ajoyib! Barcha instrumentlar uchun xarakteristikalar yig\'ib bo\'lingan!';
            if (editMessageId) {
                await apiCall('editMessageText', {
                    chat_id: chatId,
                    message_id: editMessageId,
                    text: msg,
                    parse_mode: 'HTML'
                });
            } else {
                await sendMessage(chatId, msg, { reply_markup: MAIN_KEYBOARD });
            }
            return;
        }

        const { inline_keyboard, safePage, totalPages } = buildProductListKeyboard(
            undescribed,
            savedMap,
            page,
            'np'
        );

        const text = [
            '📋 <b>Hali ma\'lumot yozilmagan instrumentlar</b>',
            `Qolgan: <b>${undescribed.length}</b> ta (sahifa ${safePage + 1}/${totalPages})`,
            '',
            'Ta\'riflash uchun birortasini tanlang:'
        ].join('\n');

        if (editMessageId) {
            await apiCall('editMessageText', {
                chat_id: chatId,
                message_id: editMessageId,
                text,
                parse_mode: 'HTML',
                reply_markup: { inline_keyboard }
            });
        } else {
            await sendMessage(chatId, text, {
                reply_markup: { inline_keyboard }
            });
        }
    };

    const showProductCard = async (chatId, productId) => {
        const product = await getProductById(productId);
        if (!product) {
            await sendMessage(chatId, `❌ #${productId} ID lik instrument topilmadi.`);
            return;
        }

        const saved = getSavedInfo(product.id);
        const headerLines = [
            `🛠 <b>${escapeHtml(product.name_uz || product.name)}</b>`,
            `🆔 ID: <code>#${product.id}</code>`
        ];
        if (product.category_name) {
            headerLines.push(`📂 Kategoriya: ${escapeHtml(product.category_name)}`);
        }
        if (product.price) {
            headerLines.push(`💰 Narxi: ${Number(product.price).toLocaleString('ru-RU')} so'm`);
        }

        // Send product photo first if valid http(s) URL
        if (product.image && /^https?:\/\//i.test(product.image)) {
            try {
                await apiCall('sendPhoto', {
                    chat_id: chatId,
                    photo: product.image,
                    caption: headerLines.join('\n').slice(0, 1000),
                    parse_mode: 'HTML'
                });
            } catch {
                await sendMessage(chatId, headerLines.join('\n'));
            }
        } else {
            await sendMessage(chatId, headerLines.join('\n'));
        }

        if (saved) {
            resetDraft(chatId);
            const savedText = [
                '✅ <b>Bu instrument uchun saqlangan ma\'lumot:</b>',
                '',
                escapeHtml(saved.characteristics),
                '',
                'Nima qilmoqchisiz?'
            ].join('\n');

            await sendMessage(chatId, savedText, {
                reply_markup: {
                    inline_keyboard: [
                        [
                            { text: '➕ Qo\'shimcha qo\'shish', callback_data: `append:${product.id}` },
                            { text: '✏️ Qayta yozish', callback_data: `rewrite:${product.id}` }
                        ],
                        [
                            { text: '🗑 O\'chirish', callback_data: `del_ask:${product.id}` },
                            { text: '📋 Yozilmaganlar', callback_data: 'np:0' }
                        ]
                    ]
                }
            });
        } else {
            startDescribeMode(chatId, product, false);
        }
    };

    const startDescribeMode = async (chatId, product, appendMode = false) => {
        const state = getState(chatId);
        state.mode = 'describing';
        state.productId = product.id;
        state.appendMode = appendMode;
        state.draftLines = [];

        const title = appendMode
            ? `➕ <b>#${product.id} ${escapeHtml(product.name_uz || product.name)}</b> ga qo'shimcha ma'lumot qo'shish`
            : `✍️ <b>#${product.id} ${escapeHtml(product.name_uz || product.name)}</b> ni ta'riflash`;

        const prompt = [
            title,
            '',
            'O\'zbek tilida ushbu instrument haqida barcha xarakteristikalar va ma\'lumotlarni <b>matn</b> yoki <b>🎙 ovozli xabar (golosovoy)</b> qilib yuboring.',
            '<i>Bir nechta matn yoki ovozli xabar yuborishingiz mumkin — hammasi bitta matnga birlashtiriladi.</i>',
            '',
            'Yozib bo\'lgach <b>«💾 Saqlash»</b> tugmasini bosing.'
        ].join('\n');

        await sendMessage(chatId, prompt, {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '❌ Bekor qilish', callback_data: 'draft_cancel' }]
                ]
            }
        });
    };

    const showStats = async (chatId) => {
        const { products, source } = await loadCatalog();
        const savedMap = loadAllSaved();
        const savedCount = Object.keys(savedMap).length;
        const total = products.length;
        const pct = total > 0 ? ((savedCount / total) * 100).toFixed(1) : '0.0';
        const recent = getRecentSaved(5);

        const voiceInfo = getVoiceProviderInfo();
        const voiceStatus = voiceInfo.enabled
            ? `✅ Yoqilgan (${voiceInfo.provider}: <code>${voiceInfo.model}</code>)`
            : '⚠️ O\'chirilgan (AI token kiritilmagan)';

        const lines = [
            '📊 <b>Yig\'ilgan ma\'lumotlar statistikasi</b>',
            '',
            `📦 Jami instrumentlar: <b>${total}</b> ta`,
            `✅ Ma'lumot yozilgan: <b>${savedCount}</b> ta (<b>${pct}%</b>)`,
            `⬜ Qolgan: <b>${Math.max(0, total - savedCount)}</b> ta`,
            `🎙 Ovozli xabar (AI): ${voiceStatus}`,
            `🗄 Katalog manbasi: <code>${source}</code>`
        ];

        if (recent.length > 0) {
            lines.push('', '🕒 <b>Oxirgi saqlanganlar:</b>');
            for (const item of recent) {
                lines.push(`• #${item.id} — ${escapeHtml(truncate(item.name, 40))}`);
            }
        }

        await sendMessage(chatId, lines.join('\n'), { reply_markup: MAIN_KEYBOARD });
    };

    const sendExportFile = async (chatId) => {
        const savedMap = loadAllSaved();
        const count = Object.keys(savedMap).length;
        if (count === 0) {
            await sendMessage(
                chatId,
                '📄 Hozircha saqlangan ma\'lumot yo\'q. Avval biror instrument tanlab uning xarakteristikalarini yozing.',
                { reply_markup: MAIN_KEYBOARD }
            );
            return;
        }

        regenerateMasterTxt(savedMap);
        await sendDocumentFile(
            chatId,
            MASTER_TXT_FILE,
            'instruments_info.txt',
            `📄 <b>Instrumentlar xarakteristikalari</b>\nJami: <b>${count}</b> ta instrument`
        );
    };

    const handleStart = async (chatId) => {
        resetDraft(chatId);
        const { products } = await loadCatalog();
        const savedCount = Object.keys(loadAllSaved()).length;

        const text = [
            '👋 <b>Assalomu alaykum!</b>',
            '',
            'Men <b>999 Premium Tools</b> instrumentlari haqida o\'zbek tilida ma\'lumot va xarakteristika yig\'uvchi botman.',
            '',
            '📌 <b>Qanday ishlaydi:</b>',
            '1. Menga instrument nomini yoki ID sini yozing (yoki 🎙 ovozli xabar yuboring).',
            '2. Topilgan ro\'yxatdan kerakli instrumentni tanlang.',
            '3. Uning xarakteristikalarini o\'zbek tilida <b>matn</b> yoki <b>🎙 golosovoy</b> qilib yuboring.',
            '4. <b>«💾 Saqlash»</b> tugmasini bosing — ma\'lumotlar avtomatik <code>.txt</code> faylga saqlanadi.',
            '',
            `📦 Katalogda: <b>${products.length}</b> ta instrument | ✅ Yig'ilgan: <b>${savedCount}</b> ta`
        ].join('\n');

        await sendMessage(chatId, text, { reply_markup: MAIN_KEYBOARD });
    };

    const appendDraftAndShowPreview = async (chatId, addedText, sourceLabel = '') => {
        const state = getState(chatId);
        state.draftLines.push(addedText);
        const combined = state.draftLines.join('\n');
        const product = await getProductById(state.productId);
        const productTitle = product ? `#${product.id} ${product.name_uz || product.name}` : `#${state.productId}`;
        const preview = combined.length > 3000 ? combined.slice(0, 3000) + '\n…' : combined;
        const headerPrefix = sourceLabel ? `${sourceLabel}\n` : '';

        await sendMessage(
            chatId,
            [
                `${headerPrefix}📝 <b>${escapeHtml(productTitle)}</b> uchun matn qabul qilindi (${state.draftLines.length} ta xabar):`,
                '',
                `<i>${escapeHtml(preview)}</i>`,
                '',
                'Yana matn/golosovoy yuborishingiz yoki <b>«💾 Saqlash»</b> tugmasini bosishingiz mumkin:'
            ].join('\n'),
            {
                reply_markup: {
                    inline_keyboard: [
                        [
                            { text: '💾 Saqlash', callback_data: 'draft_save' },
                            { text: '🧹 Tozalash', callback_data: 'draft_clear' }
                        ],
                        [{ text: '❌ Bekor qilish', callback_data: 'draft_cancel' }]
                    ]
                }
            }
        );
    };

    const handleVoiceOrAudio = async (chatId, media) => {
        const voiceInfo = getVoiceProviderInfo();
        if (!voiceInfo.enabled) {
            await sendMessage(
                chatId,
                [
                    '⚠️ <b>Ovozli xabarni matnga o\'girish uchun AI token ulanmagan!</b>',
                    '',
                    '<code>.env</code> fayliga quyidagilardan birini qo\'shib botni qayta ishga tushiring:',
                    '• <code>GEMINI_API_KEY=...</code> (tavsiya etiladi)',
                    '• <code>OPENAI_API_KEY=...</code>'
                ].join('\n')
            );
            return;
        }

        const waitMsg = await sendMessage(chatId, '🎙 <i>Ovozli xabar matnga o\'girilmoqda, biroz kuting...</i>');
        try {
            const audioBuffer = await downloadTelegramFile(media.file_id);
            const mimeType = media.mime_type || 'audio/ogg';
            const transcribed = await transcribeAudioBuffer(audioBuffer, mimeType);

            // Remove temporary "transcribing..." message if possible
            if (waitMsg?.message_id) {
                apiCall('deleteMessage', { chat_id: chatId, message_id: waitMsg.message_id }).catch(() => {});
            }

            const state = getState(chatId);
            if (state.mode === 'describing' && state.productId !== null) {
                await appendDraftAndShowPreview(chatId, transcribed, '🎙 <b>Ovozli xabar matnga o\'girildi!</b>');
            } else {
                await sendMessage(chatId, `🎙 Ovozli qidiruv: <b>«${escapeHtml(transcribed)}»</b>`);
                await showSearchResults(chatId, transcribed, 0);
            }
        } catch (err) {
            const errText = `❌ Ovozli xabarni matnga o'girishda xatolik:\n<code>${escapeHtml(err.message)}</code>`;
            if (waitMsg?.message_id) {
                await apiCall('editMessageText', {
                    chat_id: chatId,
                    message_id: waitMsg.message_id,
                    text: errText,
                    parse_mode: 'HTML'
                }).catch(() => sendMessage(chatId, errText));
            } else {
                await sendMessage(chatId, errText);
            }
        }
    };

    const handleMessage = async (msg) => {
        const chatId = msg.chat?.id;
        if (!chatId) return;

        if (!isAuthorized(chatId)) {
            await sendMessage(
                chatId,
                `⛔ Sizda bu botdan foydalanish ruxsati yo'q.\nSizning Chat ID: <code>${chatId}</code>`
            );
            return;
        }

        // Handle voice message or audio file
        if (msg.voice || msg.audio) {
            await handleVoiceOrAudio(chatId, msg.voice || msg.audio);
            return;
        }

        const text = (msg.text || '').trim();
        if (!text) return;

        // Commands always take priority
        if (text.startsWith('/start')) {
            await handleStart(chatId);
            return;
        }
        if (text.startsWith('/help')) {
            await handleStart(chatId);
            return;
        }
        if (text.startsWith('/cancel')) {
            resetDraft(chatId);
            await sendMessage(chatId, '❌ Joriy yozish bekor qilindi. Yangi instrument nomini yozishingiz mumkin.', {
                reply_markup: MAIN_KEYBOARD
            });
            return;
        }
        if (text.startsWith('/stats')) {
            await showStats(chatId);
            return;
        }
        if (text.startsWith('/next')) {
            resetDraft(chatId);
            await showUndescribedList(chatId, 0);
            return;
        }
        if (text.startsWith('/export')) {
            await sendExportFile(chatId);
            return;
        }
        if (text.startsWith('/refresh')) {
            const { products, source } = await loadCatalog(true);
            await sendMessage(
                chatId,
                `🔄 Katalog yangilandi: <b>${products.length}</b> ta instrument (manba: <code>${source}</code>).`,
                { reply_markup: MAIN_KEYBOARD }
            );
            return;
        }

        // Main menu buttons
        if (text === MENU_BUTTONS.SEARCH) {
            resetDraft(chatId);
            await sendMessage(
                chatId,
                '🔍 Qidirmoqchi bo\'lgan instrument nomini, modelini yoki ID raqamini yozing:',
                { reply_markup: MAIN_KEYBOARD }
            );
            return;
        }
        if (text === MENU_BUTTONS.NEXT) {
            resetDraft(chatId);
            await showUndescribedList(chatId, 0);
            return;
        }
        if (text === MENU_BUTTONS.STATS) {
            await showStats(chatId);
            return;
        }
        if (text === MENU_BUTTONS.EXPORT) {
            await sendExportFile(chatId);
            return;
        }

        // If user is currently describing an instrument, collect their text
        const state = getState(chatId);
        if (state.mode === 'describing' && state.productId !== null) {
            await appendDraftAndShowPreview(chatId, text);
            return;
        }

        // Otherwise, treat any text as an instrument search query!
        await showSearchResults(chatId, text, 0);
    };

    const handleCallbackQuery = async (cb) => {
        const chatId = cb.message?.chat?.id;
        const messageId = cb.message?.message_id;
        const data = cb.data || '';
        if (!chatId) return;

        if (!isAuthorized(chatId)) {
            await answerCallback(cb.id, 'Ruxsat yo\'q');
            return;
        }

        if (data === 'noop') {
            await answerCallback(cb.id);
            return;
        }

        // Search pagination
        if (data.startsWith('sp:')) {
            const page = Number(data.slice(3)) || 0;
            const state = getState(chatId);
            await answerCallback(cb.id);
            if (state.lastQuery) {
                await showSearchResults(chatId, state.lastQuery, page, messageId);
            }
            return;
        }

        // Undescribed pagination
        if (data.startsWith('np:')) {
            const page = Number(data.slice(3)) || 0;
            await answerCallback(cb.id);
            await showUndescribedList(chatId, page, messageId);
            return;
        }

        // Pick an instrument
        if (data.startsWith('pick:')) {
            const productId = Number(data.slice(5));
            await answerCallback(cb.id);
            await showProductCard(chatId, productId);
            return;
        }

        // Rewrite existing description
        if (data.startsWith('rewrite:')) {
            const productId = Number(data.slice(8));
            const product = await getProductById(productId);
            await answerCallback(cb.id);
            if (product) {
                await startDescribeMode(chatId, product, false);
            }
            return;
        }

        // Append to existing description
        if (data.startsWith('append:')) {
            const productId = Number(data.slice(7));
            const product = await getProductById(productId);
            await answerCallback(cb.id);
            if (product) {
                await startDescribeMode(chatId, product, true);
            }
            return;
        }

        // Ask confirmation before deleting
        if (data.startsWith('del_ask:')) {
            const productId = Number(data.slice(8));
            await answerCallback(cb.id);
            await sendMessage(chatId, `⚠️ <b>#${productId}</b> instrument uchun saqlangan matnni o'chirishni tasdiqlaysizmi?`, {
                reply_markup: {
                    inline_keyboard: [
                        [
                            { text: '✅ Ha, o\'chirish', callback_data: `del_yes:${productId}` },
                            { text: '❌ Yo\'q', callback_data: 'draft_cancel' }
                        ]
                    ]
                }
            });
            return;
        }

        if (data.startsWith('del_yes:')) {
            const productId = Number(data.slice(8));
            const deleted = deleteInstrumentInfo(productId);
            await answerCallback(cb.id, deleted ? 'O\'chirildi' : 'Topilmadi');
            await sendMessage(
                chatId,
                deleted
                    ? `🗑 <b>#${productId}</b> ma'lumoti o'chirildi va TXT fayl yangilandi.`
                    : `ℹ️ #${productId} bo'yicha saqlangan ma'lumot topilmadi.`,
                { reply_markup: MAIN_KEYBOARD }
            );
            return;
        }

        // Draft actions
        if (data === 'draft_clear') {
            const state = getState(chatId);
            state.draftLines = [];
            await answerCallback(cb.id, 'Matn tozalandi');
            await sendMessage(chatId, '🧹 Qoralama tozalandi. Qaytadan yozib yuboring:');
            return;
        }

        if (data === 'draft_cancel') {
            resetDraft(chatId);
            await answerCallback(cb.id, 'Bekor qilindi');
            await sendMessage(chatId, '❌ Bekor qilindi. Boshqa instrument nomini yozishingiz mumkin.', {
                reply_markup: MAIN_KEYBOARD
            });
            return;
        }

        if (data === 'draft_save') {
            const state = getState(chatId);
            if (state.mode !== 'describing' || state.productId === null || state.draftLines.length === 0) {
                await answerCallback(cb.id, 'Saqlash uchun matn yozilmagan');
                return;
            }

            const product = await getProductById(state.productId);
            if (!product) {
                resetDraft(chatId);
                await answerCallback(cb.id, 'Instrument topilmadi');
                return;
            }

            let finalText = state.draftLines.join('\n').trim();
            if (state.appendMode) {
                const existing = getSavedInfo(product.id);
                if (existing?.characteristics) {
                    finalText = `${existing.characteristics}\n${finalText}`;
                }
            }

            const author = formatUserLabel(cb.from);
            const result = saveInstrumentInfo(product, finalText, author);
            const { count: totalCount } = getCatalogMeta();
            resetDraft(chatId);

            await answerCallback(cb.id, 'Saqlandi!');
            await sendMessage(
                chatId,
                [
                    `✅ <b>Saqlandi!</b>`,
                    `🛠 <b>#${product.id} ${escapeHtml(product.name_uz || product.name)}</b>`,
                    `📊 Jami yig'ilgan: <b>${result.totalSaved} / ${totalCount}</b> ta`,
                    '',
                    'Ma\'lumotlar <code>instruments_info.txt</code> va alohida <code>.txt</code> faylga yozildi.'
                ].join('\n'),
                {
                    reply_markup: {
                        inline_keyboard: [
                            [{ text: '📋 Keyingi yozilmaganlar', callback_data: 'np:0' }]
                        ]
                    }
                }
            );
            return;
        }

        await answerCallback(cb.id);
    };

    const pollOnce = async () => {
        const updates = await apiCall('getUpdates', {
            offset,
            timeout: 25,
            allowed_updates: ['message', 'callback_query']
        });

        for (const update of updates) {
            offset = update.update_id + 1;
            try {
                if (update.message) {
                    await handleMessage(update.message);
                } else if (update.callback_query) {
                    await handleCallbackQuery(update.callback_query);
                }
            } catch (err) {
                console.error('[Bot] Update qayta ishlashda xatolik:', err.message);
            }
        }
    };

    const start = async () => {
        running = true;
        const me = await apiCall('getMe');
        console.log(`🤖 Instrument Info Bot ishga tushdi: @${me.username} (${me.first_name})`);

        // Register bot commands in Telegram menu
        try {
            await apiCall('setMyCommands', {
                commands: [
                    { command: 'start', description: 'Botni boshlash va menyu' },
                    { command: 'next', description: 'Yozilmagan instrumentlar ro\'yxati' },
                    { command: 'stats', description: 'Yig\'ilgan ma\'lumotlar statistikasi' },
                    { command: 'export', description: 'Barcha ma\'lumotlarni TXT fayl qilib yuklash' },
                    { command: 'refresh', description: 'Katalogni bazadan yangilash' },
                    { command: 'cancel', description: 'Joriy yozishni bekor qilish' }
                ]
            });
        } catch {
            // Non-fatal
        }

        while (running) {
            try {
                await pollOnce();
            } catch (err) {
                console.error('[Bot] Polling xatoligi:', err.message);
                await new Promise((r) => setTimeout(r, 3000));
            }
        }
    };

    const stop = () => {
        running = false;
    };

    return { start, stop };
};
