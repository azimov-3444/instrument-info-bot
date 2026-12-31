# Instrument Info Collector — Telegram Bot

Bu bot **999 Premium Tools** katalogidagi instrumentlar bo'yicha o'zbek tilida xarakteristika va tavsiflarni sekin-asta yig'ib, `.txt` fayl ko'rinishida saqlab borish uchun yaratilgan.

## Imkoniyatlari
- **Tezkor qidiruv**: Instrument nomini, modelini yoki ID raqamini yozsangiz (yoki ovozli xabar yuborsangiz), bazadan (MongoDB, ulanish bo'lmasa `backup_products_api.json` dan) topib beradi.
- **🎙 Golosovoy -> Matn (AI)**: O'zbek tilida ovozli xabar yuborsangiz, Gemini AI (yoki OpenAI Whisper) uni avtomatik to'g'ri matnga o'girib beradi.
- **Rasm va ma'lumot bilan tasdiqlash**: Tanlangan instrumentning rasmi, nomi, kategoriyasi va narxini ko'rsatadi.
- **Ko'p xabarli yozish**: Instrument haqida bir nechta matn yoki ovozli xabar yuborishingiz mumkin — bot ularni birlashtirib, **«💾 Saqlash»** bosilganda saqlaydi.
- **Avtomatik TXT saqlash**:
  - `instrument-info-bot/data/instruments_info.txt` — barcha yig'ilgan instrumentlar bitta chiroyli matn faylida.
  - `instrument-info-bot/data/items/<id>_<nomi>.txt` — har bir instrument uchun alohida `.txt` fayl.
  - `instrument-info-bot/data/instruments.json` — tahrirlash va statistika uchun strukturali baza.
- **Yozilmaganlar ro'yxati (`📋 Yozilmaganlar`)**: Hali ma'lumoti yig'ilmagan instrumentlarni tartib bilan ko'rsatadi.
- **Telegram orqali yuklab olish (`📄 TXT yuklash` yoki `/export`)**: Tayyor `instruments_info.txt` faylini to'g'ridan-to'g'ri Telegramga yuboradi.

## Ishga tushirish

1. Telegram da `@BotFather` ga kiring, `/newbot` buyrug'i bilan yangi bot yarating va tokenini oling.
2. Ovozli xabarni matnga o'girish uchun **Gemini API Key** oling (bepul tarifi bor: `https://aistudio.google.com/apikey`) yoki **OpenAI API Key** ishlating.
3. Loyiha ildizidagi `.env` fayliga tokenlarni yozing:
   ```env
   INSTRUMENT_BOT_TOKEN=1234567890:AA_SIZNING_BOT_TOKENINGIZ
   GEMINI_API_KEY=AIzaSy_SIZNING_GEMINI_KEYINGIZ
   # Yoki Gemini o'rniga OpenAI ishlatmoqchi bo'lsangiz:
   # OPENAI_API_KEY=sk-...
   # Ixtiyoriy: faqat ma'lum Telegram ID lar foydalansin desangiz:
   # INSTRUMENT_BOT_ALLOWED_IDS=7063153677
   ```
4. Botni ishga tushiring:
   ```bash
   npm run info-bot
   ```
