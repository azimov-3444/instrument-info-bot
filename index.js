/* global process */
import fs from 'fs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadCatalog } from './catalog.js';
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

const token = (process.env.INSTRUMENT_BOT_TOKEN || '').trim();
const allowedIds = (process.env.INSTRUMENT_BOT_ALLOWED_IDS || '').trim();

if (!token) {
    console.error('❌ XATOLIK: .env faylida INSTRUMENT_BOT_TOKEN kiritilmagan!');
    console.error('1. Telegram da @BotFather ga kiring va /newbot orqali yangi bot yarating.');
    console.error('2. Berilgan tokenni loyihadagi .env fayliga quyidagicha qo\'shing:');
    console.error('   INSTRUMENT_BOT_TOKEN=1234567890:AAExampleTokenHere');
    console.error('3. Keyin qayta ishga tushiring: npm run info-bot');
    process.exit(1);
}

console.log('📦 Instrumentlar katalogi yuklanmoqda...');
const { products, source } = await loadCatalog(true);
console.log(`✅ Tayyor! ${products.length} ta instrument yuklandi (manba: ${source}).`);

const voiceInfo = getVoiceProviderInfo();
if (voiceInfo.enabled) {
    console.log(`🎙 Ovozli xabar (AI): YOQILGAN (${voiceInfo.provider} / ${voiceInfo.model})`);
} else {
    console.log('⚠️ Ovozli xabar (AI): O\'CHIRILGAN (.env da GEMINI_API_KEY yoki OPENAI_API_KEY yo\'q)');
}

const bot = createInstrumentInfoBot({ token, allowedIds });

process.on('SIGINT', () => {
    console.log('\nBot to\'xtatilmoqda...');
    bot.stop();
    process.exit(0);
});

process.on('SIGTERM', () => {
    bot.stop();
    process.exit(0);
});

await bot.start();
