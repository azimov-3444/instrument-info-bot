import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DATA_DIR = path.join(__dirname, 'data');
export const ITEMS_DIR = path.join(DATA_DIR, 'items');
export const JSON_FILE = path.join(DATA_DIR, 'instruments.json');
export const MASTER_TXT_FILE = path.join(DATA_DIR, 'instruments_info.txt');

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

const formatSingleEntryText = (entry) => {
    const lines = [
        `ID: #${entry.id}`,
        `Nomi: ${entry.name || entry.name_uz || ''}`,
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
    lines.push('');
    lines.push('Xarakteristika va tavsif:');
    lines.push(entry.characteristics || '');
    return lines.join('\n');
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

export const regenerateMasterTxt = (allSaved) => {
    ensureDirs();
    const entries = Object.values(allSaved).sort((a, b) => Number(a.id) - Number(b.id));
    const header = [
        '============================================================',
        '999 PREMIUM TOOLS — INSTRUMENTLAR XARAKTERISTIKALARI',
        `Jami yig'ilgan: ${entries.length} ta`,
        `Oxirgi yangilanish: ${formatDate(new Date().toISOString())}`,
        '============================================================',
        ''
    ].join('\n');

    const body = entries
        .map((entry) => {
            return [
                '------------------------------------------------------------',
                formatSingleEntryText(entry),
                '------------------------------------------------------------'
            ].join('\n');
        })
        .join('\n\n');

    atomicWriteFile(MASTER_TXT_FILE, header + (body ? `\n${body}\n` : '\nHozircha ma\'lumot kiritilmagan.\n'));
};

export const saveInstrumentInfo = (product, characteristics, updatedBy = '') => {
    ensureDirs();
    const allSaved = loadAllSaved();
    const idKey = String(product.id);
    const now = new Date().toISOString();

    const entry = {
        id: product.id,
        name: product.name || product.name_uz || '',
        name_uz: product.name_uz || product.name || '',
        category: product.category_name || '',
        price: product.price ?? null,
        characteristics: String(characteristics || '').trim(),
        updatedAt: now,
        updatedBy
    };

    allSaved[idKey] = entry;

    // 1. Save JSON database
    atomicWriteFile(JSON_FILE, JSON.stringify(allSaved, null, 2));

    // 2. Save individual .txt file
    const itemFileName = `${product.id}_${sanitizeFilename(entry.name)}.txt`;
    const itemFilePath = path.join(ITEMS_DIR, itemFileName);
    atomicWriteFile(itemFilePath, formatSingleEntryText(entry) + '\n');

    // 3. Regenerate master .txt file
    regenerateMasterTxt(allSaved);

    return {
        entry,
        totalSaved: Object.keys(allSaved).length,
        itemFilePath,
        masterTxtPath: MASTER_TXT_FILE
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

    // Remove matching individual .txt file(s)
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

    regenerateMasterTxt(allSaved);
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
