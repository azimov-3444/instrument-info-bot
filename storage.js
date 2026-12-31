/* global process */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.join(__dirname, 'data');
export const ITEMS_DIR = path.join(DATA_DIR, 'items');
export const JSON_FILE = path.join(DATA_DIR, 'instruments.json');
export const MASTER_TXT_FILE = path.join(DATA_DIR, 'instruments_info.txt');
export const AI_JSONL_FILE = path.join(DATA_DIR, 'ai_knowledge_base.jsonl');

const InstrumentInfoSchema = new mongoose.Schema({
    id: { type: Number, required: true, unique: true },
    name: { type: String, default: '' },
    name_uz: { type: String, default: '' },
    category: { type: String, default: '' },
    price: { type: Number, default: null },
    website_description: { type: String, default: '' },
    ai_knowledge: { type: String, default: '' },
    specs: { type: [{ label: String, value: String }], default: [] },
    usage_areas: { type: [String], default: [] },
    highlights: { type: [String], default: [] },
    faq: { type: [{ q: String, a: String }], default: [] },
    raw_input: { type: String, default: '' },
    characteristics: { type: String, default: '' },
    ai_formatted: { type: Boolean, default: false },
    updatedAt: { type: String, default: '' },
    updatedBy: { type: String, default: '' }
}, { collection: 'instrument_infos' });

const InstrumentInfo =
    mongoose.models.instrument_infos || mongoose.model('instrument_infos', InstrumentInfoSchema);

const ensureDirs = () => {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.mkdirSync(ITEMS_DIR, { recursive: true });
};

const atomicWriteFile = (filePath, content) => {
    const tmpPath = `${filePath}.tmp`;
    fs.writeFileSync(tmpPath, content, 'utf8');
    fs.renameSync(tmpPath, filePath);
};

const sanitizeFilename = (name = '') => {
    return String(name)
        .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
        .replace(/\s+/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 60) || 'instrument';
};

const formatDate = (isoString) => {
    try {
        const d = new Date(isoString);
        return d.toLocaleString('uz-UZ', {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false
        });
    } catch {
        return isoString || '';
    }
};

export const buildAIDocumentText = (entry) => {
    const parts = [
        `Mahsulot ID: #${entry.id}`,
        `Mahsulot nomi: ${entry.name_uz || entry.name || ''}`
    ];
    if (entry.category) parts.push(`Kategoriya: ${entry.category}`);
    if (entry.price !== undefined && entry.price !== null && entry.price !== '') {
        parts.push(`Narxi: ${Number(entry.price).toLocaleString('ru-RU')} so'm`);
    }

    if (entry.website_description) {
        parts.push('', 'Qisqa tavsif (veb-sayt):', entry.website_description);
    }

    const knowledge = entry.ai_knowledge || entry.characteristics || entry.raw_input || '';
    if (knowledge) {
        parts.push('', 'Batafsil ma\'lumot (AI-yordamchi uchun):', knowledge);
    }

    if (Array.isArray(entry.specs) && entry.specs.length > 0) {
        parts.push('', 'Texnik xususiyatlar:');
        for (const s of entry.specs) {
            parts.push(`- ${s.label}: ${s.value}`);
        }
    }

    if (Array.isArray(entry.usage_areas) && entry.usage_areas.length > 0) {
        parts.push('', 'Ishlatilish sohalari:');
        for (const u of entry.usage_areas) {
            parts.push(`- ${u}`);
        }
    }

    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
        parts.push('', 'Asosiy afzalliklari:');
        for (const h of entry.highlights) {
            parts.push(`- ${h}`);
        }
    }

    if (Array.isArray(entry.faq) && entry.faq.length > 0) {
        parts.push('', 'Ko\'p so\'raladigan savollar (FAQ):');
        for (const f of entry.faq) {
            parts.push(`Savol: ${f.q}`);
            parts.push(`Javob: ${f.a}`);
        }
    }

    return parts.join('\n');
};

const formatSingleEntryText = (entry) => {
    const lines = [
        `ID: #${entry.id}`,
        `Nomi: ${entry.name || entry.name_uz || ''}`
    ];
    if (entry.category) {
        lines.push(`Kategoriya: ${entry.category}`);
    }
    if (entry.price !== undefined && entry.price !== null && entry.price !== '') {
        lines.push(`Narxi: ${Number(entry.price).toLocaleString('ru-RU')} so'm`);
    }
    lines.push(`Yangilangan: ${formatDate(entry.updatedAt)}`);
    if (entry.updatedBy) {
        lines.push(`Muallif: ${entry.updatedBy}`);
    }

    if (entry.website_description) {
        lines.push('', '[VEB-SAYT OPISANIYASI]', entry.website_description);
    }

    const knowledge = entry.ai_knowledge || entry.characteristics || '';
    if (knowledge) {
        lines.push('', '[AI-YORDAMCHI BILIMLAR BAZASI]', knowledge);
    }

    if (Array.isArray(entry.specs) && entry.specs.length > 0) {
        lines.push('', '[TEXNIK XUSUSIYATLAR]');
        for (const s of entry.specs) {
            lines.push(`- ${s.label}: ${s.value}`);
        }
    }

    if (Array.isArray(entry.usage_areas) && entry.usage_areas.length > 0) {
        lines.push('', '[ISHLATILISH SOHALARI]');
        for (const u of entry.usage_areas) {
            lines.push(`- ${u}`);
        }
    }

    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
        lines.push('', '[AFZALLIKLARI]');
        for (const h of entry.highlights) {
            lines.push(`- ${h}`);
        }
    }

    if (Array.isArray(entry.faq) && entry.faq.length > 0) {
        lines.push('', '[KO\'P SO\'RALADIGAN SAVOLLAR (FAQ)]');
        for (const f of entry.faq) {
            lines.push(`S: ${f.q}`);
            lines.push(`J: ${f.a}`);
        }
    }

    if (entry.raw_input && entry.raw_input !== knowledge) {
        lines.push('', '[ASL MATN / OVOZLI XABAR]', entry.raw_input);
    }

    return lines.join('\n');
};

const isMongoReady = () => mongoose.connection.readyState === 1;

export const syncStorageFromMongo = async () => {
    ensureDirs();
    if (!isMongoReady()) return;
    try {
        const docs = await InstrumentInfo.find({}).lean();
        const local = loadAllSaved();
        let mergedCount = 0;

        for (const doc of docs) {
            const key = String(doc.id);
            const entry = {
                id: doc.id,
                name: doc.name || doc.name_uz || '',
                name_uz: doc.name_uz || doc.name || '',
                category: doc.category || '',
                price: doc.price ?? null,
                website_description: doc.website_description || '',
                ai_knowledge: doc.ai_knowledge || doc.characteristics || '',
                specs: Array.isArray(doc.specs) ? doc.specs : [],
                usage_areas: Array.isArray(doc.usage_areas) ? doc.usage_areas : [],
                highlights: Array.isArray(doc.highlights) ? doc.highlights : [],
                faq: Array.isArray(doc.faq) ? doc.faq : [],
                raw_input: doc.raw_input || doc.characteristics || '',
                characteristics: doc.characteristics || doc.ai_knowledge || '',
                ai_formatted: Boolean(doc.ai_formatted),
                updatedAt: doc.updatedAt || new Date().toISOString(),
                updatedBy: doc.updatedBy || ''
            };
            const existing = local[key];
            if (!existing || new Date(entry.updatedAt) >= new Date(existing.updatedAt || 0)) {
                local[key] = entry;
                mergedCount++;
            }
        }

        if (docs.length > 0) {
            atomicWriteFile(JSON_FILE, JSON.stringify(local, null, 2));
            regenerateExports(local);
            console.log(`[Storage] MongoDB dan ${mergedCount} ta saqlangan instrument sinxronlandi.`);
        }
    } catch (err) {
        console.warn('[Storage] MongoDB sinxronizatsiyasida xatolik:', err.message);
    }
};

export const loadAllSaved = () => {
    ensureDirs();
    if (!fs.existsSync(JSON_FILE)) {
        return {};
    }
    try {
        const raw = fs.readFileSync(JSON_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (err) {
        console.error('[Storage] instruments.json o\'qishda xato:', err.message);
        return {};
    }
};

export const regenerateExports = (allSaved) => {
    ensureDirs();
    const entries = Object.values(allSaved).sort((a, b) => Number(a.id) - Number(b.id));

    // 1. Human-readable master TXT
    const header = [
        '============================================================',
        '999 PREMIUM TOOLS — INSTRUMENTLAR BILIMLAR BAZASI',
        'Maqsad: AI Chat-yordamchi + Veb-sayt mahsulot opisaniyalari',
        `Jami yig'ilgan: ${entries.length} ta`,
        `Oxirgi yangilanish: ${formatDate(new Date().toISOString())}`,
        '============================================================',
        ''
    ].join('\n');

    const body = entries
        .map((entry) => [
            '------------------------------------------------------------',
            formatSingleEntryText(entry),
            '------------------------------------------------------------'
        ].join('\n'))
        .join('\n\n');

    atomicWriteFile(MASTER_TXT_FILE, header + (body ? `\n${body}\n` : '\nHozircha ma\'lumot kiritilmagan.\n'));

    // 2. AI Server / RAG ready JSONL (1 JSON document per line)
    const jsonlLines = entries.map((entry) =>
        JSON.stringify({
            id: entry.id,
            name: entry.name,
            name_uz: entry.name_uz,
            category: entry.category,
            price: entry.price,
            website_description: entry.website_description || '',
            ai_knowledge: entry.ai_knowledge || entry.characteristics || '',
            specs: entry.specs || [],
            usage_areas: entry.usage_areas || [],
            highlights: entry.highlights || [],
            faq: entry.faq || [],
            raw_input: entry.raw_input || '',
            document_text: buildAIDocumentText(entry),
            updatedAt: entry.updatedAt
        })
    );
    atomicWriteFile(AI_JSONL_FILE, jsonlLines.join('\n') + (jsonlLines.length ? '\n' : ''));
};

// Backwards-compatible alias
export const regenerateMasterTxt = regenerateExports;

export const saveInstrumentInfo = (product, payload, updatedBy = '') => {
    ensureDirs();
    const allSaved = loadAllSaved();
    const idKey = String(product.id);
    const now = new Date().toISOString();

    const isStructured = payload && typeof payload === 'object';
    const rawInput = isStructured
        ? String(payload.raw_input || '').trim()
        : String(payload || '').trim();
    const aiKnowledge = isStructured
        ? String(payload.ai_knowledge || rawInput).trim()
        : rawInput;
    const websiteDesc = isStructured
        ? String(payload.website_description || '').trim()
        : '';

    const entry = {
        id: Number(product.id),
        name: product.name || product.name_uz || '',
        name_uz: product.name_uz || product.name || '',
        category: product.category_name || '',
        price: product.price ?? null,
        website_description: websiteDesc,
        ai_knowledge: aiKnowledge,
        specs: isStructured && Array.isArray(payload.specs) ? payload.specs : [],
        usage_areas: isStructured && Array.isArray(payload.usage_areas) ? payload.usage_areas : [],
        highlights: isStructured && Array.isArray(payload.highlights) ? payload.highlights : [],
        faq: isStructured && Array.isArray(payload.faq) ? payload.faq : [],
        raw_input: rawInput,
        characteristics: aiKnowledge,
        ai_formatted: isStructured ? Boolean(payload.ai_formatted) : false,
        updatedAt: now,
        updatedBy
    };

    allSaved[idKey] = entry;

    // 1. Save JSON database locally
    atomicWriteFile(JSON_FILE, JSON.stringify(allSaved, null, 2));

    // 2. Save individual .txt file locally
    const itemFileName = `${product.id}_${sanitizeFilename(entry.name)}.txt`;
    const itemFilePath = path.join(ITEMS_DIR, itemFileName);
    atomicWriteFile(itemFilePath, formatSingleEntryText(entry) + '\n');

    // 3. Regenerate master .txt and AI .jsonl files
    regenerateExports(allSaved);

    // 4. Persist to MongoDB asynchronously so Render restarts never lose data
    if (isMongoReady()) {
        InstrumentInfo.updateOne({ id: entry.id }, { $set: entry }, { upsert: true }).catch((err) => {
            console.error('[Storage] MongoDB ga saqlashda xatolik:', err.message);
        });
    }

    return {
        entry,
        totalSaved: Object.keys(allSaved).length,
        itemFilePath,
        masterTxtPath: MASTER_TXT_FILE,
        aiJsonlPath: AI_JSONL_FILE
    };
};

export const deleteInstrumentInfo = (productId) => {
    ensureDirs();
    const allSaved = loadAllSaved();
    const idKey = String(productId);
    if (!allSaved[idKey]) {
        return false;
    }

    delete allSaved[idKey];
    atomicWriteFile(JSON_FILE, JSON.stringify(allSaved, null, 2));

    try {
        const files = fs.readdirSync(ITEMS_DIR);
        for (const f of files) {
            if (f.startsWith(`${idKey}_`) && f.endsWith('.txt')) {
                fs.unlinkSync(path.join(ITEMS_DIR, f));
            }
        }
    } catch {
        // Ignore cleanup errors
    }

    regenerateExports(allSaved);

    if (isMongoReady()) {
        InstrumentInfo.deleteOne({ id: Number(productId) }).catch((err) => {
            console.error('[Storage] MongoDB dan o\'chirishda xatolik:', err.message);
        });
    }

    return true;
};

export const getSavedInfo = (productId) => {
    const allSaved = loadAllSaved();
    return allSaved[String(productId)] || null;
};

export const getRecentSaved = (limit = 10) => {
    const allSaved = loadAllSaved();
    return Object.values(allSaved)
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(0, limit);
};
