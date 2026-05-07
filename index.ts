import { Bot, Context, session, Keyboard } from "grammy";
import { conversations, createConversation, Conversation } from "@grammyjs/conversations";
import { GoogleGenerativeAI } from "@google/generative-ai";
import "dotenv/config";
import * as fs from "fs";

// --- КОНФІГУРАЦІЯ ТА ТИПИ ---
type MyContext = Context & any;
type MyConversation = Conversation<MyContext>;

const DB_FILE = "./guild_database.json";
const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

// --- СТВОРЕННЯ БОТА (СПОЧАТКУ ІНІЦІАЛІЗАЦІЯ) ---
const bot = new Bot<MyContext>(process.env.BOT_TOKEN || "");

// --- РОБОТА З БАЗОЮ ДАНИХ ---
function loadData() {
    try {
        if (fs.existsSync(DB_FILE)) {
            const data = fs.readFileSync(DB_FILE, "utf-8");
            return data ? JSON.parse(data) : {};
        }
    } catch (e) { console.log("Архів Гільдії порожній..."); }
    return {};
}

function saveData(data: any) {
    fs.writeFileSync(DB_FILE, JSON.stringify(data, null, 2));
}

let guildArchives = loadData();

// --- ГОЛОВНЕ МЕНЮ ---
const guildMenu = new Keyboard()
    .text("➕ Add magic").text("📊 Status").row()
    .text("📋 Plan").text("🔍 Search").text("⚙️ Profile")
    .resized();

// --- AI ФУНКЦІЇ ---
async function getMagicPlanAI(goal: string): Promise<string> {
    try {
        const prompt = `Ти магічний порадник Fairy Tail. Напиши 3 короткі ідеї для мага, ціль якого: ${goal}. 
        Використовуй назви страв із бару Міражанни або тренування з Нацу/Ерзою. Без медичних порад. Українською.`;
        const result = await model.generateContent(prompt);
        return result.response.text();
    } catch (e) {
        return "• Поїсти в барі Міражанни\n• Потренуватися з Нацу\n• Виконати квест S-класу";
    }
}

// --- ПЕРЕВІРКИ (MIDDLEWARE) ---
bot.use(session({ initial: () => ({}) }));
bot.use(conversations());

// --- CONVERSATIONS ---

// 1. Пошук мага
async function searchMage(conversation: MyConversation, ctx: MyContext) {
    await ctx.reply("🔍 Введіть ім'я мага для пошуку:");
    const { message } = await conversation.waitFor("message:text");
    const name = message.text.toLowerCase();

    const foundId = Object.keys(guildArchives).find(id => 
        guildArchives[id].profile?.name?.toLowerCase() === name
    );

    if (foundId) {
        const mage = guildArchives[foundId].profile;
        await ctx.reply(`📖 Архів Fairy Tail:\n👤 Ім'я: ${mage.name}\n🎂 Вік: ${mage.age}\n🎯 Ціль: ${mage.goal}`);
    } else {
        await ctx.reply("📭 Мага не знайдено в базі гільдії.");
    }
}

// 2. Реєстрація (Лекція 6 + 7)
async function setProfileWizard(conversation: MyConversation, ctx: MyContext) {
    const userId = ctx.from?.id.toString();
    const profile: any = {};

    await ctx.reply("🧙‍♂️ Ваше магічне ім'я?");
    profile.name = (await conversation.waitFor("message:text")).message.text;

    // Валідація віку (Лекція 6)
    while (true) {
        await ctx.reply("📜 Ваш вік (10–100):");
        const age = parseInt((await conversation.waitFor("message:text")).message.text);
        if (age >= 10 && age <= 100) { profile.age = age; break; }
        await ctx.reply("❌ Будь ласка, введіть число від 10 до 100!");
    }

    // Валідація зросту (Лекція 6)
    while (true) {
        await ctx.reply("📏 Зріст у см (100–250):");
        const height = parseInt((await conversation.waitFor("message:text")).message.text);
        if (height >= 100 && height <= 250) { profile.height = height; break; }
        await ctx.reply("❌ Введіть коректний зріст (100–250 см).");
    }

    // Вибір цілі (Лекція 7)
    const goalButtons = new Keyboard().text("🔻 Відпочинок").text("⚖️ Стабільність").text("🔺 Прорив").resized().oneTime();
    await ctx.reply("🎯 Яка ваша магічна ціль?", { reply_markup: goalButtons });
    
    const goalText = (await conversation.waitFor("message:text")).message.text;
    if (goalText.includes("Відпочинок")) profile.goal = "lose";
    else if (goalText.includes("Прорив")) profile.goal = "gain";
    else profile.goal = "maintain";

    guildArchives[userId!] = { ...guildArchives[userId!], profile };
    saveData(guildArchives);
    await ctx.reply("✅ Магічний профіль оновлено!", { reply_markup: guildMenu });
}

// Реєстрація діалогів
bot.use(createConversation(setProfileWizard));
bot.use(createConversation(searchMage));

// --- КОМАНДИ ---

bot.command("start", (ctx) => {
    return ctx.reply("✨ Вітаємо в Fairy Tail! Я твій магічний архівіст.", { reply_markup: guildMenu });
});

bot.hears(["📋 Plan", "/plan"], async (ctx) => {
    const userId = ctx.from?.id.toString();
    const mage = guildArchives[userId!];

    if (!mage || !mage.profile) {
        return ctx.reply("📜 Спочатку заповніть профіль через ⚙️ Profile!");
    }

    // Розрахунок MP (Лекція 7)
    const baseMP = 2000;
    let adjustment = 0;
    let goalLabel = "";

    if (mage.profile.goal === "lose") { adjustment = -400; goalLabel = "Відпочинок"; }
    else if (mage.profile.goal === "gain") { adjustment = 300; goalLabel = "Магічний Прорив"; }
    else { adjustment = 0; goalLabel = "Стабільність"; }

    const recommended = baseMP + adjustment;
    const aiIdeas = await getMagicPlanAI(goalLabel);

    await ctx.reply(
        `✨ **Ваш План: ${goalLabel}** ✨\n\n` +
        `⚡️ Рекомендовано: ${recommended} MP / день\n\n` +
        `🔮 **Ідеї від ШІ:**\n${aiIdeas}\n\n` +
        `_Це загальні рекомендації гільдії._`,
        { parse_mode: "Markdown", reply_markup: guildMenu }
    );
});

bot.hears("⚙️ Profile", (ctx) => ctx.conversation.enter("setProfileWizard"));
bot.hears("🔍 Search", (ctx) => ctx.conversation.enter("searchMage"));

bot.hears("📊 Status", (ctx) => {
    const userId = ctx.from?.id.toString();
    const profile = guildArchives[userId!]?.profile;
    if (!profile) return ctx.reply("Профіль не знайдено!");
    ctx.reply(`👤 Маг: ${profile.name}\n🎂 Вік: ${profile.age}\n🎯 Ціль: ${profile.goal}`);
});

// ОБРОБКА ПОМИЛОК
bot.catch((err) => {
    console.error(err);
    err.ctx.reply("💥 Сталася помилка в магічних потоках!");
});

bot.start();
console.log("🦾 Бот Fairy Tail готовий до роботи!");