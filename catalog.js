/* global process */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BACKUP_CANDIDATES = [
    path.join(__dirname, 'backup_products_api.json'),
    path.join(__dirname, '../backup_products_api.json')
];

const ProductSchema = new mongoose.Schema({
    id: { type: Number, unique: true },
    name: String,
    name_uz: String,
    name_ru: String,
    name_en: String,
    price: Number,
    category_id: Number,
    image: String,
    images: [{ url: String, is_primary: Boolean }],
    stock: Number,
    unit: String,
    description: String,
    description_uz: String
}, { strict: false });

const CategorySchema = new mongoose.Schema({
    id: { type: Number, unique: true },
    name: String,
    name_uz: String
}, { strict: false });

const Product = mongoose.models.products || mongoose.model('products', ProductSchema);
const Category = mongoose.models.categories || mongoose.model('categories', CategorySchema);

let cachedProducts = [];
let cachedSource = 'none';
let lastLoadedAt = 0;

const connectMongo = async () => {
    if (mongoose.connection.readyState >= 1) return;
    const uri = (process.env.MONGO_URI || process.env.MONGODB_URI || '').trim();
    if (!uri) {
        throw new Error('MONGO_URI environment variable is not set');
    }
    await mongoose.connect(uri);
};

const normalizeText = (value = '') => {
    return String(value)
        .toLowerCase()
        .replace(/[‘’`´ʻʼ']/g, "'")
        .replace(/\s+/g, ' ')
        .trim();
};

const enrichProduct = (p, categoryMap) => {
    const catName = categoryMap.get(Number(p.category_id)) || '';
    const primaryImage =
        (Array.isArray(p.images) && p.images.find((img) => img?.is_primary)?.url) ||
        (Array.isArray(p.images) && p.images[0]?.url) ||
        p.image ||
        '';

    return {
        id: Number(p.id),
        name: p.name || p.name_uz || '',
        name_uz: p.name_uz || p.name || '',
        name_ru: p.name_ru || '',
        name_en: p.name_en || '',
        price: p.price ?? 0,
        category_id: p.category_id ?? null,
        category_name: catName,
        image: primaryImage,
        unit: p.unit || 'piece',
        stock: p.stock ?? 0,
        existing_description_uz: p.description_uz || p.description || '',
        _searchIndex: normalizeText(
            [p.id, p.name, p.name_uz, p.name_ru, p.name_en, catName].filter(Boolean).join(' ')
        )
    };
};

export const loadCatalog = async (force = false) => {
    const now = Date.now();
    if (!force && cachedProducts.length > 0 && now - lastLoadedAt < 5 * 60 * 1000) {
        return { products: cachedProducts, source: cachedSource };
    }

    // 1. Try MongoDB first
    try {
        await connectMongo();
        const [products, categories] = await Promise.all([
            Product.find({}, {
                id: 1,
                name: 1,
                name_uz: 1,
                name_ru: 1,
                name_en: 1,
                price: 1,
                category_id: 1,
                image: 1,
                images: 1,
                unit: 1,
                stock: 1,
                description: 1,
                description_uz: 1
            }).sort({ id: 1 }).lean(),
            Category.find({}, { id: 1, name: 1, name_uz: 1 }).lean()
        ]);

        const categoryMap = new Map();
        for (const c of categories) {
            categoryMap.set(Number(c.id), c.name_uz || c.name || '');
        }

        if (products.length > 0) {
            cachedProducts = products.map((p) => enrichProduct(p, categoryMap));
            cachedSource = 'mongodb';
            lastLoadedAt = now;
            console.log(`[Catalog] MongoDB dan ${cachedProducts.length} ta instrument yuklandi.`);
            return { products: cachedProducts, source: cachedSource };
        }
    } catch (err) {
        console.warn('[Catalog] MongoDB ulanishida xatolik, backup faylga o\'tilmoqda:', err.message);
    }

    // 2. Fallback to backup_products_api.json
    const backupPath = BACKUP_CANDIDATES.find((p) => fs.existsSync(p));
    if (backupPath) {
        try {
            const raw = fs.readFileSync(backupPath, 'utf8');
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                const emptyMap = new Map();
                cachedProducts = parsed
                    .filter((p) => p && p.id !== undefined)
                    .sort((a, b) => Number(a.id) - Number(b.id))
                    .map((p) => enrichProduct(p, emptyMap));
                cachedSource = 'backup_json';
                lastLoadedAt = now;
                console.log(`[Catalog] backup_products_api.json dan ${cachedProducts.length} ta instrument yuklandi.`);
                return { products: cachedProducts, source: cachedSource };
            }
        } catch (err) {
            console.error('[Catalog] backup_products_api.json o\'qishda xatolik:', err.message);
        }
    }

    return { products: cachedProducts, source: cachedSource };
};

export const getProductById = async (id) => {
    const { products } = await loadCatalog();
    return products.find((p) => Number(p.id) === Number(id)) || null;
};

export const searchInstruments = async (rawQuery) => {
    const { products } = await loadCatalog();
    const cleaned = normalizeText(rawQuery);
    if (!cleaned) return [];

    const idMatch = cleaned.match(/^#?(\d+)$/);
    if (idMatch) {
        const targetId = Number(idMatch[1]);
        const exact = products.filter((p) => p.id === targetId);
        if (exact.length > 0) return exact;
    }

    const tokens = cleaned.split(' ').filter(Boolean);
    const scored = [];

    for (const product of products) {
        const nameNorm = normalizeText(product.name);
        const nameUzNorm = normalizeText(product.name_uz);
        const idx = product._searchIndex;

        const allMatch = tokens.every((t) => idx.includes(t));
        if (!allMatch) continue;

        let score = 0;
        if (nameNorm === cleaned || nameUzNorm === cleaned) score += 100;
        else if (nameNorm.startsWith(cleaned) || nameUzNorm.startsWith(cleaned)) score += 60;
        else if (nameNorm.includes(cleaned) || nameUzNorm.includes(cleaned)) score += 40;
        else score += 20;

        score -= Math.min(nameNorm.length, 80) * 0.05;
        scored.push({ product, score });
    }

    scored.sort((a, b) => b.score - a.score || a.product.id - b.product.id);
    return scored.map((item) => item.product);
};

export const getUndescribedInstruments = async (savedMap) => {
    const { products } = await loadCatalog();
    return products.filter((p) => !savedMap[String(p.id)]);
};

export const getCatalogMeta = () => ({
    count: cachedProducts.length,
    source: cachedSource
});
