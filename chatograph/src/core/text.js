// Text helpers: words, emoji, laughter, links, stopwords.

/** A word: letters/digits, optionally joined by a hyphen or apostrophe. */
export const RE_WORD = /[\p{L}\p{N}]+(?:[-'’][\p{L}\p{N}]+)*/gu;

// An emoji "grapheme": flags, keycaps, or a pictograph with optional variation
// selector / skin tone, optionally ZWJ-joined to more pictographs, optionally
// followed by a subdivision-flag tag sequence.
const EMOJI_SRC =
  '(?:\\p{RI}\\p{RI}' +
  '|[0-9#*]\\uFE0F?\\u20E3' +
  '|\\p{Extended_Pictographic}(?:\\uFE0F|\\p{EMod})*' +
  '(?:\\u200D\\p{Extended_Pictographic}(?:\\uFE0F|\\p{EMod})*)*' +
  '(?:[\\u{E0020}-\\u{E007E}]+\\u{E007F})?)';

export const RE_EMOJI = new RegExp(EMOJI_SRC, 'gu');

// Pictographic by Unicode's definition, but typographic in a chat.
const NOT_EMOJI = new Set(['©', '®', '™', '‼', '⁉', '〰', '〽', '㊗', '㊙', '↔', '↕', '↖', '↗', '↘', '↙', '↩', '↪', '▪', '▫', '◻', '◼', '◽', '◾', 'ℹ', 'Ⓜ']);

const RE_SKIN = /[\u{1F3FB}-\u{1F3FF}]/gu;

/** Canonical key for counting: no skin tone, no variation selector. */
export function emojiKey(e) {
  return e.replace(RE_SKIN, '').replace(/️/g, '');
}

/** All emoji in a string, in order. */
export function findEmoji(text) {
  if (!text) return [];
  const m = text.match(RE_EMOJI);
  if (!m) return [];
  const out = [];
  for (const e of m) {
    if (NOT_EMOJI.has(emojiKey(e))) continue;
    out.push(e);
  }
  return out;
}

/** Form of an emoji key that renders in colour (adds VS16 to text-default symbols). */
export function emojiDisplay(key) {
  const cp = key.codePointAt(0);
  const single = key.length === (cp > 0xffff ? 2 : 1);
  return single && cp < 0x1f000 ? key + '️' : key;
}

export const normWord = (w) => w.toLowerCase().replace(/ё/g, 'е').replace(/’/g, "'");

// "ахаха", "хах", "хихи", "хд", "кек", "haha", "lol", "lmao", "jajaja", "ыыы"…
const RE_LAUGH = new RegExp(
  '^(?:' +
    '(?=[ах]*а)(?=[ах]*х)[ах]{3,}' + // хах, ахах, ахахаха, аххахах
    '|(?:хе){2,}х?|(?:хи){2,}х?|(?:хо){2,}х?|(?:хы){2,}х?' +
    '|(?=а?[пх]*п)(?=а?[пх]*х)а?[пх]{3,}|пха+х[ах]*' + // пхпх, апхпхп, пхахах
    '|ы{3,}|ъ[ыъ]{2,}|к[еэ]к+|лол+|ло+л|ору+|ржу+|ржака|хд+|хдд+' +
    '|(?=[ah]*a)(?=[ah]*h)[ah]{4,}' + // haha, ahah, hahaha
    '|(?:he){2,}h?|(?:hi){2,}h?|l+o+l+|lmf?ao+|rofl+|kek+|xd+|(?:ja){2,}j?|(?:js){2,}j?|(?:kk){2,}k?' +
    ')$'
);

export const isLaugh = (w) => w.length >= 2 && RE_LAUGH.test(w);

export const LAUGH_EMOJI = new Set(['😂', '🤣', '😹', '😆', '😅', '💀']);

export const RE_LINK = /\b(?:https?:\/\/|www\.)[^\s<>"'`)\]}]+/gi;

/** Hostname of a URL-ish string, lower-case, without "www.". */
export function domainOf(url) {
  const m = /^(?:https?:\/\/)?(?:[^@/\s]+@)?([^/:?#\s]+)/i.exec(url);
  if (!m) return '';
  let h = m[1].toLowerCase().replace(/\.$/, '');
  if (h.startsWith('www.')) h = h.slice(4);
  return h.includes('.') ? h : '';
}

const words = (s) => s.trim().split(/\s+/);

// Function words and conversational glue. Deliberately keeps colourful fillers
// ("блин", "короче", "типа", "капец") — they are the fun part of a top list.
const RU = words(`
и в во не что он на я с со как а то все она так его но да ты к у же вы за бы по только ее мне было вот от меня
еще нет о из ему теперь когда даже ну вдруг ли если уже или ни быть был него до вас нибудь опять уж вам ведь там
потом себя ничего ей может они тут где есть надо ней для мы тебя их чем была сам чтоб без будто чего раз тоже себе
под будет ж тогда кто этот того потому этого какой совсем ним здесь этом один почти мой тем чтобы нее сейчас были
куда зачем всех никогда можно при наконец два об другой хоть после над больше тот через эти нас про всего них какая
много разве три эту моя впрочем хорошо свою этой перед иногда лучше чуть том нельзя такой им более всегда конечно
всю между это эта очень просто щас ща вообще ладно ок окей оки ага угу неа давай давайте пока привет спасибо
пожалуйста кажется наверное значит именно либо тебе твой твоя твое твои мои мое наш наша наше наши ваш ваша ваше
ваши свой своя свое свои своих своей своего своим весь вся будут буду будешь будем будете есть нету че чо шо што оч
мб кст спс пж плиз пжл норм тк тд тп др какие какое какую каких каком каким чей чья чьи также зато хотя пусть пускай
аж ой ай эх ух ах ого ооо ааа эээ ммм хм хмм мда нда эм вон сюда туда оттуда отсюда везде нигде никто ничто никак
некто нечто кому кого чему кем ком мной мною тобой тобою собой нами вами ими ними нему нею ею такая такое такие
таких такую таким такой таком этих этим этими эту тех теми той ту те то тому та самый самая самое самые самого самой
которые который которая которое которых которым которой которого которую будь был было бы были могу можешь может
можем можете могут мог могла могли надо нужно нужен нужна нужны хочу хочешь хочет хотим хотите хотят хотел хотела
делать делаю делаешь делает сделать сделал сделала говорю говорит говорил сказал сказала знаю знаешь знает думаю
думаешь идти иду идешь идет пошел пошла пойду пойдем еще ещё тоже либо только лишь уже пока почему как так тут там
вот чтото что-то кто-то как-то где-то когда-то какой-то какая-то какие-то какое-то чего-то кого-то почему-то
из-за из-под по-моему все-таки всё-таки то-есть короч да нет ага неа сегодня завтра вчера когда потом сейчас тогда
день дня раз два три четыре пять шесть семь восемь девять десять первый второй мне тебе нам вам им ему ей кто что
где когда зачем какой сколько чей откуда куда через около возле вместо кроме среди вроде типо ещо всё
`);

const EN = words(`
the a an and or but if then else so that this these those there here what when where who whom whose how why which
for of to in on at with from about as by up out off over under into onto than too very really also just only even
i you he she it we they me my mine your yours his her hers its our ours their theirs him them us myself yourself
is are was were be been being am do does did doing done have has had having will would can could should shall may
might must not no yes yeah yep yup nope nah ok okay k kk oh ah uh um hmm hm hey hi hello thanks thank please pls plz
im i'm ive i've ill i'll id i'd dont don't cant can't wont won't didnt didn't doesnt doesn't isnt isn't wasnt wasn't
arent aren't werent weren't havent haven't hasnt hasn't hadnt hadn't wouldnt wouldn't couldnt couldn't shouldnt
shouldn't thats that's its it's whats what's lets let's theres there's heres here's hes he's shes she's were we're
theyre they're youre you're youve you've youll you'll weve we've well we'll theyve they've theyll they'll youd you'd
got get gets getting go goes going gone went come comes coming came know knows knew think thinks thought say says
said see sees saw make makes made want wants wanted need needs like likes one two three all some any more most much
many few lot lots now today tomorrow yesterday still again already yet ever never always maybe gonna wanna gotta
u ur r y n tho rn idk tbh btw imo ikr nvm bc cuz cause because while until before after during between both each
other another such same own being been am not no nor only own same than then once here there why how all any both
will just don should now thing things stuff way back good right sure
who's how's where's when's why's y'all yall ain't aint gonna wont cant didnt lemme gimme kinda sorta bit
`);

const UK = words(`
і й та в у не що він на я з як а то все вона так його але ти до ви за би по тільки її мені було ось від мене ще ні
про із йому тепер коли навіть ну чи якщо вже або бути був них вас знову вам адже там потім себе нічого їй може вони
тут де є треба для ми тебе їх чим була сам без ніби чого теж собі під буде тоді хто цей того тому цього який зовсім
ним цьому один майже мій тим щоб неї зараз були куди навіщо всіх ніколи можна при два інший хоч після над більше той
через ці нас всього яка багато три цю моя добре свою цієї перед іноді краще той такий їм завжди звичайно всю між це
ця дуже просто взагалі гаразд ага угу давай поки привіт дякую будь ласка здається мабуть значить саме тобі твій твоя
наш наша ваш ваша свій своя весь вся будуть буду
`);

const UZ = words(`
va bu u men sen biz siz ular ham lekin yoki uchun bilan bor yoq yo'q ha nima qanday qachon kim shu osha o'sha emas edi
deb esa juda ham endi keyin hozir bugun ertaga kecha yana faqat agar chunki kerak mumkin bo'ladi boladi qil qilib
menga senga unga bizga sizga meni seni uni bizni sizni mening sening uning bizning sizning qayerda nega ana mana hop
xop mayli rahmat salom ва бу у мен сен биз сиз улар ҳам лекин ёки учун билан бор йўқ ҳа нима қандай қачон ким шу эмас
эди деб эса жуда энди кейин ҳозир бугун эртага кеча яна фақат агар чунки керак мумкин раҳмат салом майли хўп
`);

export const STOPWORDS = new Set([...RU, ...EN, ...UK, ...UZ].map(normWord));

// Speech-filler words worth calling out per person ("слово-паразит").
export const FILLERS = new Set(
  words(`короче типа блин капец жесть реально прям кстати вообще просто ладно значит наверное конечно походу
  ваще щас literally basically actually honestly like literally lowkey fr ngl bro bruh dude`).map(normWord)
);

/** True if a normalised word should be counted in "top words". */
export function isContentWord(w) {
  if (w.length < 3 || w.length > 30) return false;
  if (STOPWORDS.has(w)) return false;
  const c = w.charCodeAt(0);
  if (c >= 48 && c <= 57 && /^[\d-]+$/.test(w)) return false; // pure numbers
  return true;
}

/** Share of upper-case letters, and how many letters there are. */
export function capsInfo(text) {
  let letters = 0;
  let upper = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const lo = ch.toLowerCase();
    const up = ch.toUpperCase();
    if (lo === up) continue; // not a cased letter
    letters++;
    if (ch === up) upper++;
  }
  return { letters, upper };
}

/** One-line excerpt, at most `max` characters. */
export function snippet(text, max = 140) {
  const s = (text || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut) + '…';
}
