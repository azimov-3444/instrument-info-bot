/* global process */
import fs from 'fs';
import http from 'http';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadCatalog } from './catalog.js';
import { syncStorageFromMongo } from './storage.js';
import { createInstrumentInfoBot } from './bot.js';
import { getVoiceProviderInfo } from './transcribe.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const localEnvPath = path.join(__dirname, '.env');
const parentEnvPath = path.join(__dirname, '../.env');
if (fs.existsSync(localEnvPath)) {
    dotenv.config({ path: localEnvPath });
} else if (fs.existsSync(parentEnvPath)) {
    dotenv.config({ path: parentEnvPath });
} else {
    dotenv.config();
}

if (process.env.ALLOW_INSECURE_TLS === 'true') {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
}

// Render Free Web Service requires binding to process.env.PORT
const port = Number(process.env.PORT || 0);
let healthServer = null;
if (port > 0) {
    healthServer = http.createServer((req, res) => {
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ status: 'ok', service: 'instrument-info-bot' }));
    });
    healthServer.listen(port, '0.0.0.0', () => {
        console.log(`🌐 Health server listening on port ${port}`);
    });
}

const token = (process.env.INSTRUMENT_BOT_TOKEN || '').trim();
const allowedIds = (process.env.INSTRUMENT_BOT_ALLOWED_IDS || '').trim();

if (!token) {
    console.error('❌ XATOLIK: INSTRUMENT_BOT_TOKEN kiritilmagan!');
    console.error('Render -> Environment Variables bo\'limida INSTRUMENT_BOT_TOKEN ni kiriting.');
    process.exit(1);
}

console.log('📦 Instrumentlar katalogi yuklanmoqda...');
const { products, source } = await loadCatalog(true);
console.log(`✅ Tayyor! ${products.length} ta instrument yuklandi (manba: ${source}).`);

await syncStorageFromMongo();

const voiceInfo = getVoiceProviderInfo();
if (voiceInfo.enabled) {
    console.log(`🎙 Ovozli xabar (AI): YOQILGAN (${voiceInfo.provider} / ${voiceInfo.model})`);
} else {
    console.log('⚠️ Ovozli xabar (AI): O\'CHIRILGAN (GEMINI_API_KEY yoki OPENAI_API_KEY kiritilmagan)');
}

const bot = createInstrumentInfoBot({ token, allowedIds });

const shutdown = () => {
    console.log('\nBot to\'xtatilmoqda...');
    bot.stop();
    if (healthServer) healthServer.close();
    process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

await bot.start();
