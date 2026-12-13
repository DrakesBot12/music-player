// Слова, которые чаще всего звучат в том, что вы слушаете. Считается здесь же, по текстам из библиотеки.

/** Союзы, местоимения, предлоги, «yeah» и прочее, что есть в любой песне */
const STOP = new Set(
  `а без более бы был была были было быть в вам вами вас ваш ваша ваше ваши весь во вот все всего всегда всей всем всеми всему всех всю вся всё вы где да даже для до другой других его ее её ей ему если есть еще ещё ж же за зачем здесь и из из-за или им ими иногда их к как какая какие какой какую как-то когда когда-то кого ком кому кто кто-то куда ли либо лишь ль меж между меня мне мной мною много может можно мои моим моими моих мой моя моё мою моей моего моему моем мы на над надо нам нами нас наш наша наше наши не него нее неё ней нем нет нету ни нибудь никогда никого никто ним ними них ничего ничто но ну о об один одна одни одно однажды около он она они оно от ото очень пока под после потом потому почему почти при про просто пусть раз разве с сам сама сами само самый свой своя свои своё свою своей своих своим своего себе себя сейчас сквозь со так такая такие такое такой таких там твои твой твоя твоё твою твоей твоего твоему твоих твоим твоими твоем те тебе тебя тем теми тех то тобой тобою тогда того тоже той только том тому тот точно ту тут ты у уж уже хоть хотя чего чем через что чтоб чтобы что-то чтото чуть чья чьи чей эй эта эти этим этих это этого этой этом этому этот эту я вновь снова опять ведь вдруг зато итак кроме лучше больше меньше нужно нужен нужна стал стала стало стали буду будет будем будут будешь будь есть-то нынче теперь сегодня вроде типа короче давай походу по будто словно могу можешь может могут можем нашей нашем нашу нашим наших рядом вместо хотел никак нигде везде туда сюда оттуда
  ага ай ах ахах ау бум ла ля на-на да-да о-о ой ооо оо ох па пам ра ту-ту у-у уа уо уоу ууу уу ух фа ха хей хэй э эх эу эээ ээ яу ю йо йоу ай-ай воу вау оу ой-ой мм ммм м а-а ааа аа е-е ей-ей ее еее е б т д я-я скр скрр бр брр пр прр р пау грр го айо эйо
  припев куплет бридж интро аутро текст песни
  a about after ah aha ain ain't all am an and any are aren't around as at away ay aye ayy ayo back be because been before being but by can can't cannot cause 'cause cuz coz come could couldn't d did didn't do does doesn't doin doing don done don't down each else em even ever every for from get gets gettin getting go goes goin going gon gonna got gotta had has have haven't havin having he he's her here here's hers hey hey-hey him his ho how huh i i'd i'll i'm i've if im in into is isn't it it's its itself just ki know la lah let let's lil like ll m made make makes makin mhm mm mmm me more my myself na nah neither never no nope nor not now o of off oh ohh on one only ooh oo oooh or other our out over own pa put re really right s said same say sayin she she's should skrt skrrt skr so some still such sure t take than that that's the their them then there there's these they they're thing things this those though through til till to too tryna two uh uh-huh um under until up us ve very wa wait wanna want was wasn't way we we'll we're we've well went were what what's whatever when where which while who who's whoa whole why will with without won won't woo would wouldn't wow y y'all ya yah yay yea yeah yeh yep yes yo you you'd you'll you're you've your yours yuh bout 'bout ok okay okey gone tell see look lookin lot told put act big new something somethin nothing nothin anything everything i'ma ima imma again think need give gimme much many only`
    .split(/\s+/)
    .map(norm),
);

function norm(w: string) {
  return w.replace(/ё/g, "е");
}

const RU_END =
  /(?:иями|ями|ами|иях|ьями|ого|его|ому|ему|ыми|ими|ешь|ишь|ете|ите|ают|яют|уют|ала|яла|ила|али|яли|или|ать|ять|ить|еть|ись|ась|ться|тся|ах|ях|ам|ям|ов|ев|ей|ий|ый|ой|ом|ем|ую|юю|ая|яя|ое|ее|ые|ие|ых|их|ым|им|ет|ит|ут|ют|ат|ят|ал|ял|ил|ел|ию|ия|ии|ью|ья|ье|а|я|о|е|у|ю|ы|и|ь|й)$/;

/** Основа слова: «любовь», «любви» и «любовью» считаем одним словом. Грубо, но для счёта хватает. */
export function stemOf(word: string): string {
  const w = norm(word);
  if (/^любв|^любов/.test(w)) return "любов";
  if (/^[а-я-]+$/.test(w)) {
    const s = w.replace(RU_END, "");
    return s.length >= 3 ? s : w;
  }
  if (/^[a-z'-]+$/.test(w)) {
    const s = w.replace(/in'$/, "ing").replace(/'s$/, "").replace(/'$/, "");
    return s.length > 3 ? s.replace(/(ch|sh|ss|x)es$/, "$1").replace(/([^s])s$/, "$1") : s;
  }
  return w;
}

/** Слова строки без служебных. */
export function wordsIn(line: string): string[] {
  const out: string[] = [];
  for (const m of line.toLowerCase().replace(/[’`´]/g, "'").matchAll(/[\p{L}][\p{L}'-]*/gu)) {
    const w = m[0].replace(/^['-]+|['-]+$/g, "");
    // одна буква, тянущиеся «а-а-а» и «оооо» — не слова
    if (w.length < 2 || STOP.has(norm(w)) || /^(.)\1*$/.test(w) || /^(.{1,3})(-\1)+$/.test(w)) continue;
      // «whoa-oh», «да-да», «ну-ка» — из одних служебных кусочков
      if (w.includes("-") && w.split("-").every((x) => x.length < 3 || STOP.has(norm(x)))) continue;
    out.push(w);
  }
  return out;
}

/** Текст песни, разобранный один раз: основа → сколько раз, в каких написаниях и первая строка с ней */
export type SongWords = Map<string, { n: number; forms: Map<string, number>; line: string }>;

export function songWords(lines: string[]): SongWords {
  const out: SongWords = new Map();
  for (const line of lines)
    for (const w of wordsIn(line)) {
      const k = stemOf(w);
      const g = out.get(k) ?? { n: 0, forms: new Map<string, number>(), line };
      g.n++;
      g.forms.set(w, (g.forms.get(w) ?? 0) + 1);
      out.set(k, g);
    }
  return out;
}

export interface TopWord {
  word: string;
  /** Насколько слово заметно, 0–1: у первого — 1 */
  weight: number;
  /** Сколько раз прозвучало */
  n: number;
  /** Где: самые заметные первыми */
  songs: { id: string; line: string; n: number }[];
}

/** Не больше стольких повторов за одно прослушивание: иначе припев из одного слова побеждает всех */
const PER_SONG = 8;

/** songs — песни и сколько раз каждую слушали (можно с долями). Слово должно встретиться хотя бы в двух песнях. */
export function topWords(songs: { id: string; times: number; words: SongWords }[], limit = 40): TopWord[] {
  const all = new Map<string, { score: number; n: number; forms: Map<string, number>; songs: TopWord["songs"] }>();
  for (const s of songs)
    for (const [k, g] of s.words) {
      const a = all.get(k) ?? { score: 0, n: 0, forms: new Map<string, number>(), songs: [] };
      a.score += Math.min(PER_SONG, g.n) * s.times;
      a.n += g.n * s.times;
      for (const [f, c] of g.forms) a.forms.set(f, (a.forms.get(f) ?? 0) + c * s.times);
      a.songs.push({ id: s.id, line: g.line, n: g.n * s.times });
      all.set(k, a);
    }
  const least = songs.length > 3 ? 2 : 1;
  const top = [...all.values()]
    .filter((a) => a.songs.length >= least && a.n >= 1)
    .sort((a, b) => b.score - a.score || b.songs.length - a.songs.length)
    .slice(0, limit);
  return top.map((a) => ({
    word: [...a.forms].reduce((x, y) => (y[1] > x[1] ? y : x))[0],
    weight: a.score / top[0].score,
    n: Math.round(a.n),
    songs: a.songs.sort((x, y) => y.n - x.n),
  }));
}
