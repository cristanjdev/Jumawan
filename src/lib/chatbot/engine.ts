/**
 * Turns a question into a reply. The models decide *what* is being asked (intent classifier, name
 * matching, search); the reply itself is put together from the portfolio's own content, so the bot
 * never states anything that isn't on the site.
 */
import type { Doc, KCertificate, KProject, Knowledge } from "./knowledge.js";
import { buildDocs } from "./knowledge.js";
import { EntityIndex, sameTech, type EntityHit } from "./entities.js";
import type { SearchHit } from "./retrieval.js";
import { contentWords, hashString, rawWords, stem } from "./text.js";

export const INTENTS = [
  "greeting", "thanks", "goodbye", "help", "who", "projects", "featured", "project_detail", "tech",
  "skills", "experience", "education", "certificates", "contact", "hire", "resume", "location", "offtopic",
] as const;
export type Intent = (typeof INTENTS)[number];

export interface Card {
  type: "project" | "certificate";
  id: string;
  title: string;
  subtitle: string;
  image?: string;
}
export interface ReplyLink {
  label: string;
  /** "#section" scrolls the page; anything else opens in a new tab */
  href: string;
}
export interface ChatContext {
  /** The project being discussed (its id, so it stays right if the content changes in between) */
  projectId?: string;
  tech?: string;
}
export interface Reply {
  text: string;
  cards?: Card[];
  links?: ReplyLink[];
  suggestions?: string[];
  intent: string;
  /** How sure the models were (0..1) */
  confidence: number;
  /** False when the browser should ask the server's stronger model instead */
  confident: boolean;
  context: ChatContext;
}

export interface IntentModel {
  predict(maskedQuestion: string): { label: string; p: number }[];
}
export interface Searcher {
  search(text: string, limit?: number): SearchHit[];
  /** Score above which a search hit counts as a real match */
  threshold: number;
}

const SMALL_TALK = new Set(["greeting", "thanks", "goodbye", "help"]);
const INTENT_MIN = 0.35;
const CONFIDENT = 0.6;

const CATEGORY_WORDS: Record<string, string[]> = {
  web: ["web", "website", "websites", "site", "sites", "webapp", "webapps"],
  mobile: ["mobile", "android", "ios", "phone", "phones"],
  desktop: ["desktop", "windows", "pc"],
  backend: ["backend", "api", "apis", "server"],
  embedded: ["embedded", "iot", "hardware", "arduino", "microcontroller", "esp32"],
  networking: ["networking", "network", "cisco"],
  documentation: ["documentation", "docs", "document", "documents", "paper", "papers"],
  digital: ["logic", "circuit", "circuits"],
  machine: ["machine", "ml", "neural", "ann", "regression", "prediction", "predictive"],
};

// Words that say "project" without saying which kind
const PROJECT_WORDS = new Set(
  "project app application system build make creat develop work software program anything something everything thing kind cristan sample example portfolio ever".split(" "),
);

/** "do you know Figma?", "have you used Jira", "are you familiar with Rust?": group 1 is the name asked about */
const ASKS_ABOUT_TOOL =
  /^(?:hi|hello|hey)?[,!\s]*(?:do|did|can|have|are) you (?:know|use|used|code in|program in|work with|worked with|have experience (?:with|in)|ever used|familiar with|good (?:at|with)|know how to use)\s+(?:the |a |an )?(.+?)[\s?.!]*$/i;
/** What follows "do you know" when it isn't a tool's name */
const NOT_A_TOOL = /^(me|you|him|her|them|us|it|this|that|what|how|who|where|when|why|if|about|anything|anyone|anybody|something|someone|somebody|everything|everyone|any|some|english|tagalog|filipino|cebuano|bisaya)\b/i;
/** Kinds of technology rather than one by name ("AI tools", "any frameworks"): the usual answers cover these */
const A_KIND = /\b(tools?|frameworks?|languages?|librar(y|ies)|databases?|apis?|ai|software|apps?|programming|coding|stack|tech|technolog(y|ies)|cloud|devops|design|testing)\b/i;

/** "do you also build…", "have you made…", "can you do…": asking whether I do a kind of work */
const ASKS_IF_BUILDS =
  /\b(?:do|did|can|could|have|would|will) you\b(?:\s+\w+){0,2}?\s+(?:build|built|make|made|create|created|develop|developed|do|done|code|program|design|designed|work on|worked on)\b/i;

/** "...for me", "...us a website": asking me to do the work, not whether I have */
const FOR_THEM = /\b(?:me|us|my|our)\b/i;
/** "your phone number", "how can I reach you": contact details, even when the classifier isn't sure */
const ASKS_FOR_CONTACT =
  /\b(?:phone|mobile|cell(?:phone)?|contact)\s+(?:number|no|details|info)\b|\byour\s+(?:e-?mail|number|phone)\b(?!\s+apps?)|\bhow (?:can|do|could|should) (?:i|we) (?:reach|contact|call|e-?mail|message|text) you\b/i;
/** Words that ask about programming in general rather than a technology by name ("can you code?") */
const GENERIC_TECH = new Set("code coding program programming develop development developer software tech technology technologies language languages stack know use well good".split(" ").map(stem));

// Questions that aren't about my work. Each kind gets its own short, polite answer, so the visitor knows
// the question was understood and simply isn't covered here (instead of a random project as the "closest match").
const NOT_WORK: { kind: string; test: RegExp }[] = [
  { kind: "age", test: /\bhow old (?:are|r) (?:you|u)\b|\byour age\b|\bbirth ?(?:day|date)\b|\bdate of birth\b|\bwhen (?:were|was) you born\b/i },
  { kind: "relationship", test: /\bare you (?:single|married|taken|dating|engaged)\b|\b(?:girl|boy) ?friends?\b|\b(?:gf|bf|jowa|crush|wife|husband|spouse|love life)\b|\bin a relationship\b|\b(?:date|marry) me\b/i },
  { kind: "family", test: /\b(?:do you have|your) (?:any )?(?:siblings?|brothers?|sisters?|kids|children|parents|family|mom|dad|mother|father)\b/i },
  { kind: "private", test: /\bhow (?:tall|heavy|short)\b|\byour (?:height|weight)\b|\b(?:zodiac|star sign|horoscope|mbti|blood type|personality type)\b/i },
  { kind: "beliefs", test: /\b(?:religion|religious|church|politics|political|vote|voted|voting|election)\b|\bbelieve in god\b/i },
  { kind: "money", test: /\b(?:salary|net worth|income)\b|\bhow much do you (?:earn|make)\b|\bare you rich\b/i },
  { kind: "address", test: /\b(?:home|house|exact) address\b|\byour address\b|\bwhere exactly do you live\b|\bwhere is your (?:house|home)\b/i },
  { kind: "hobbies", test: /\bdo you (?:play|like) (?:video |computer |online )?games\b|\bgam(?:ing|er)\b|\bhobb(?:y|ies)\b|\b(?:free|spare) time\b|\bfor fun\b|\boutside (?:of )?work\b|\bpastimes?\b/i },
  {
    kind: "favorites",
    test: /\b(?:fav(?:ou?rite)?|fave)\s+(?:food|dish|color|colour|movie|film|show|series|anime|song|music|band|artist|singer|book|game|sport|team|animal|pet|drink|place|season|number|car|actor|actress|celebrity|player|character)s?\b|\bdo you (?:like|love|prefer|enjoy|watch|play|drink|drive)\b|\bwhat (?:music|movies?|shows?|songs?|games?|sports?|anime|food|car) do you\b|\b(?:cats? or dogs?|dogs? or cats?)\b/i,
  },
  {
    kind: "general",
    test: /\bwhat time is it\b|\bwhat(?:'s| is) the (?:time|date|weather)\b|\bweather\b|\btoday'?s date\b|\d\s*[-+*/x×÷^]\s*\d|\bcapital of\b|\bmeaning of life\b|\bjokes?\b|\bwho(?: is|'s) the (?:president|prime minister|mayor|governor|king|queen)\b|\b(?:lend|borrow|loan)\b|\bgive me money\b|\bhow (?:do|can|to) (?:i |you )?(?:cook|bake)\b|\brecommend (?:me )?(?:a |an |some )?(?:movies?|books?|songs?|shows?|anime|games?|restaurants?|food|phones?)\b/i,
  },
  {
    kind: "task",
    test: /\b(?:write|do|solve|translate|debug|fix|draft|summari[sz]e)\b(?:\s+\w+){0,2}?\s+(?:my|for me|me (?:a|an|some))\b|\b(?:my|our) (?:homework|assignment|essay|thesis|exam|quiz|module)\b|\btranslate\b/i,
  },
  { kind: "opinion", test: /\bwhat do you think (?:about|of)\b|\byour (?:opinion|thoughts?|views?|take) (?:on|about)\b|\bhow do you feel about\b/i },
  // A keyboard mash ("asdfghjkl"): one "word" with a long run of consonants
  { kind: "unclear", test: /^\W*[a-z]*[bcdfghjklmnpqrstvwxz]{5,}[a-z]*\W*$/i },
];
/** Work words: "do you like coding?" and "your favorite project" are about my work, not small talk */
const WORK_TALK = /\b(?:cod(?:e|ing)|program\w*|develop\w*|work(?:ing)?|build\w*|projects?|design\w*|tech\w*|apps?|web\w*|websites?|software|freelanc\w*|jobs?|teams?|frameworks?|languages?|stack|remote|on-?site|hybrid|office|full-?time|part-?time|clients?|portfolio|career|school|stud(?:y|ying))\b/i;
/** "ok", "lol", "nice": nothing to answer, just keep the conversation going */
const ACKNOWLEDGES = /^(?:ok(?:ay)?|k+|lol+|haha+|hehe+|cool|nice|wow|great|alright|hmm+|i see|got it|noted)[.!\s]*$/i;
const SAYS_YES = /^(?:yes|yeah|yep|sure|of course|go on)[.!\s]*$/i;
const SAYS_NO = /^(?:no|nope|nah|not really|no thanks?|that's all|that is all)[.!\s]*$/i;

/** "your favorite project", "which project are you proudest of": my featured work */
const ASKS_FAVORITE_WORK = /\b(?:fav(?:ou?rite)?|fave|best|proudest|top)\s+(?:projects?|works?|apps?|systems?)\b|\bproud(?:est)? of\b/i;

const ASKS_IF_BOT = /\b(bot|robot|ai|a\.i\.|chatgpt|gpt|human|real person|really you|automated|virtual assistant|how were you made|what are you|what (?:ai )?model|which (?:ai )?model|what llm|which llm|powered by|underlying model|model (?:are you|do you|is this))\b/i;
const ASKS_CHAT_MODEL = /\b(?:what|which)\s+(?:ai\s+)?(?:model|llm|ai)\b|\b(?:are you|is this chat|is this bot)\s+(?:using|running|powered by)\b|\bmodel\s+(?:are you|do you|is this)\b|\bpowered by\b/i;

const FOLLOW_UP = /\b(it|its|it's|that|this|that one|this one|the project|the app|the system)\b/i;

export class ChatEngine {
  readonly entities: EntityIndex;
  readonly docs: Doc[];

  constructor(
    readonly k: Knowledge,
    private intents: IntentModel,
    private searcher: Searcher,
    docs?: Doc[],
  ) {
    this.entities = new EntityIndex(k);
    this.docs = docs ?? buildDocs(k);
  }

  /** The question as the classifier sees it: names replaced by stand-ins */
  understand(question: string) {
    const hits = this.entities.find(question);
    const masked = EntityIndex.mask(question, hits);
    const predictions = this.intents.predict(masked);
    return { hits, masked, predictions };
  }

  reply(rawQuestion: string, context: ChatContext = {}): Reply {
    const question = rawQuestion.trim().slice(0, 300);
    const { hits, predictions } = this.understand(question);
    const top = predictions[0] ?? { label: "offtopic", p: 0 };
    const intent = top.label as Intent;
    const words = new Set(rawWords(question));
    const pick = <T,>(options: T[]) => options[hashString(question) % options.length];
    const of = (kind: EntityHit["kind"]) => hits.filter((h) => h.kind === kind);
    const normQ = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const askedNorm = normQ(question);
    const done = (r: Omit<Reply, "intent" | "confidence" | "confident" | "context"> & Partial<Reply>, confident = true): Reply => {
      const cleanedSuggestions = r.suggestions
        ? r.suggestions.filter((s, idx, arr) => {
            const key = normQ(s);
            return key && key !== askedNorm && arr.findIndex((x) => normQ(x) === key) === idx;
          })
        : undefined;
      return {
        intent,
        confidence: top.p,
        confident,
        context: {},
        ...r,
        suggestions: cleanedSuggestions?.length ? cleanedSuggestions : undefined,
      };
    };

    if (!question) return done(this.help());

    // Direct questions about which AI model / LLM powers this chat never disclose the provider
    const botFaq = this.k.profile.faq.find((f) => f.id === "bot");
    if (botFaq && ASKS_CHAT_MODEL.test(question) && !/\b(projects?|built|portfolio|skills?|tools?)\b/i.test(question)) {
      return done({
        text: botFaq.answer,
        links: [{ label: "Contact form", href: "#contact" }, { label: "Messenger", href: this.k.profile.messenger }],
        intent: "help",
      });
    }

    // "Do you know Figma?" about a tool the portfolio doesn't list: say so plainly instead of guessing
    const unlisted = hits.length === 0 ? ASKS_ABOUT_TOOL.exec(question)?.[1]?.trim() : undefined;
    if (unlisted && unlisted.split(/\s+/).length <= 3 && !NOT_A_TOOL.test(unlisted) && !A_KIND.test(unlisted)) return done({ ...this.unknownTech(unlisted), intent: "tech" });

    // Not about my work: say so plainly, in a way that fits the question
    const aside = this.notWork(question, hits.length > 0);
    if (aside) return done({ ...aside, intent: "offtopic" });

    // 1. Greetings and thanks (only when nothing else is asked)
    if (SMALL_TALK.has(intent) && top.p >= INTENT_MIN && hits.length === 0) {
      if (intent === "greeting")
        return done({ ...this.help(), text: `${pick(["Hi!", "Hello!", "Hello there!"])} I'm ${this.k.profile.firstName}. Ask me about my projects, skills and experience, or how to get in touch.` });
      if (intent === "thanks")
        return done({ text: pick(["You're welcome. Is there anything else you'd like to know?", "Glad to help. Feel free to ask anything else about my work.", "You're welcome!"]), suggestions: this.suggestions() });
      if (intent === "goodbye")
        return done({ text: "Thanks for visiting! If you'd like to work together, the contact form is the quickest way to reach me.", links: [{ label: "Contact form", href: "#contact" }] });
      // "Are you a bot?" always gets the honest answer: the chat speaks as Cristan, but it isn't Cristan typing
      const honest = this.k.profile.faq.find((f) => f.id === "bot");
      if (honest && ASKS_IF_BOT.test(question)) return done({ text: honest.answer, links: [{ label: "Contact form", href: "#contact" }, { label: "Messenger", href: this.k.profile.messenger }] });
      return done(this.help());
    }

    // 2. A project named in the question
    const projects = of("project");
    if (projects.length) {
      const exact = projects.filter((h) => h.score >= 1);
      if (exact.length === 1 || projects.length === 1) {
        const ref = (exact[0] ?? projects[0]).ref as number;
        return done({ ...this.project(ref, words), intent: "project_detail", context: { projectId: this.k.projects[ref].id } });
      }
      const list = (exact.length ? exact : projects).map((h) => this.k.projects[h.ref as number]);
      return done({ text: `${list.length} projects match that name. Which one do you mean?`, cards: list.slice(0, 4).map(projectCard), intent: "project_detail" }, top.p >= CONFIDENT);
    }

    // 3. A technology ("Laravel projects", "does Cristan know Python?"), except "his GitHub" (a profile)
    const tech = of("tech");
    const profileSites = tech.length > 0 && tech.every((t) => /^(github|gitlab|linkedin)$/i.test(t.ref as string));
    if (profileSites && (intent === "contact" || ["his", "your", "profile", "account", "link", "username", "page", "have", "has"].some((w) => words.has(w)))) {
      return done({ ...this.contact(), intent: "contact" });
    }
    if (tech.length && !["contact", "resume", "location", "education"].includes(intent)) {
      return done({ ...this.tech(tech.map((t) => t.ref as string)), intent: "tech", context: { tech: tech[0].ref as string } });
    }

    // 4. A certificate, workplace or school
    const certs = of("certificate");
    if (certs.length) return done({ ...this.certificates(certs.map((h) => this.k.certificates[h.ref as number]), true), intent: "certificates" });
    const company = of("company")[0];
    const school = of("school")[0];
    if (school && (intent === "education" || !company)) return done({ ...this.education(school.ref as number), intent: "education" });
    if (company) return done({ ...this.experience(company.ref as number), intent: "experience" });

    // 5. A follow-up about the project just discussed ("what is it built with?")
    const previous = context.projectId ? this.k.projects.findIndex((p) => p.id === context.projectId) : -1;
    if (previous >= 0 && FOLLOW_UP.test(question) && ["project_detail", "tech", "projects", "featured", "skills"].includes(intent)) {
      return done({ ...this.project(previous, words), intent: "project_detail", context: { projectId: context.projectId } });
    }

    if (ASKS_FOR_CONTACT.test(question)) return done({ ...this.contact(), intent: "contact" });
    if (ASKS_FAVORITE_WORK.test(question)) return done({ ...this.featured(), intent: "featured" });

    // 6. "Do you also build IoT?", "do you make games?": a kind of work, answered with my projects of that kind
    const category = categoryOf(words);
    const builds = ASKS_IF_BUILDS.test(question);
    if (builds && FOR_THEM.test(question)) return done({ ...this.hire(), intent: "hire" }); // "can you make me a website?"
    const elsewhere = top.p >= INTENT_MIN && !["projects", "project_detail", "tech", "skills"].includes(intent);
    if (builds && !elsewhere && (category || top.p < INTENT_MIN || intent === "projects")) {
      return done({ ...this.projects(question, words), intent: "projects" }, Boolean(category) || top.p >= CONFIDENT);
    }

    // 7. The question's intent
    const sure = top.p >= INTENT_MIN;
    if (sure) {
      const confident = top.p >= CONFIDENT;
      switch (intent) {
        case "who": return done(this.who(), confident);
        case "projects": return done(this.projects(question, words), confident);
        case "featured": return done(this.featured(), confident);
        case "skills": return done(this.skills(), confident);
        case "experience": return done(this.experience(), confident);
        case "education": return done(this.education(), confident);
        case "certificates": return done(this.certificatesAbout(question), confident);
        case "contact": return done(this.contact(), confident);
        case "hire": return done(this.hire(), confident);
        case "resume": return done(this.resume(), confident);
        case "location": return done(this.location(), confident);
        case "tech":
          // "do you know me?" sounds like a technology question but isn't one
          if (unlisted && NOT_A_TOOL.test(unlisted)) break;
          // "can you code?" names no technology: answer with what I work with
          if (contentWords(question).every((w) => GENERIC_TECH.has(w))) return done({ ...this.skills(), intent: "skills" }, confident);
          return done(this.unknownTech(), false);
        default: break; // project_detail without a name, off-topic: try a search first
      }
    }

    // 8. Search the portfolio
    const found = this.searcher.search(question, 4).filter((h) => h.score >= this.searcher.threshold);
    if (found.length && !(intent === "offtopic" && top.p >= CONFIDENT && found[0].score < this.searcher.threshold * 1.5)) {
      // Sure only of a clear match that the classifier doesn't point elsewhere from
      const KIND_INTENTS: Record<string, string[]> = { project: ["projects", "project_detail", "featured", "tech"], certificate: ["certificates"], experience: ["experience", "hire"], education: ["education"], skills: ["skills", "tech"], faq: [], profile: ["who"] };
      const disagrees = top.p >= 0.25 && !KIND_INTENTS[found[0].doc.kind]?.includes(intent) && found[0].doc.kind !== "faq";
      return done({ ...this.fromSearch(found, words), intent: `search:${found[0].doc.kind}`, confidence: found[0].score }, found[0].score >= this.searcher.threshold * 1.3 && !disagrees);
    }

    // 9. Off-topic, or nothing found
    if (intent === "offtopic" && sure)
      return done({ ...this.notWork(question, false, true)!, intent: "offtopic" }, top.p >= CONFIDENT);
    return done(
      {
        text: "I'm not sure about that one. This chat only knows what's on my portfolio, so try asking about my projects, skills, experience or education, or message me directly.",
        links: [{ label: "Contact form", href: "#contact" }],
        suggestions: this.suggestions(),
        intent: "unknown",
      },
      false,
    );
  }

  // ---- Replies ----------------------------------------------------------------------------------------

  /**
   * A question that isn't about my work, answered as such ("That's personal…", "That's not related to my portfolio…").
   * With `named` (the question mentions one of my projects or tools), only tasks are caught: "write me a Python script".
   * `fallback` gives the general answer when no kind matches (the classifier already decided it's off-topic).
   */
  private notWork(question: string, named: boolean, fallback = false) {
    const p = this.k.profile;
    const keepToWork = "This chat is just for questions about my work: my projects, skills, experience and education.";
    if (ACKNOWLEDGES.test(question)) return { text: "Is there anything else you'd like to know about my work?", suggestions: this.suggestions() };
    if (SAYS_YES.test(question)) return { text: "Go ahead, what would you like to know? You can ask about my projects, skills, experience or education.", suggestions: this.suggestions() };
    if (SAYS_NO.test(question)) return { text: "Alright, thanks for stopping by! If you'd like to work together, the contact form is the quickest way to reach me.", links: [{ label: "Contact form", href: "#contact" }] };
    const kind = NOT_WORK.find(({ kind, test }) => test.test(question) && (!named || kind === "task") && !(["favorites", "hobbies", "opinion"].includes(kind) && WORK_TALK.test(question)))?.kind;
    const messenger = { label: "Messenger", href: p.messenger };
    switch (kind) {
      case "age": return { text: `I keep personal details like my age and birthday off this chat. ${keepToWork}`, suggestions: this.suggestions() };
      case "relationship": return { text: `I keep my personal life off this chat. ${keepToWork}`, suggestions: this.suggestions() };
      case "family": return { text: `I keep my family's details off this chat. ${keepToWork}`, suggestions: this.suggestions() };
      case "private": return { text: `That's not something I share here. ${keepToWork}`, suggestions: this.suggestions() };
      case "opinion": return { text: "I keep this chat to facts about my work, so I don't share opinions here. If you'd like to talk about it, message me.", links: [{ label: "Messenger", href: p.messenger }], suggestions: this.suggestions() };
      case "unclear": return { text: "I didn't quite catch that. Try asking about my projects, skills, experience or education.", suggestions: this.suggestions() };
      case "beliefs": return { text: `I keep religion and politics off this chat. ${keepToWork}`, suggestions: this.suggestions() };
      case "money": return { text: "I don't share my income or money matters here. If you'd like to work together, message me and we can talk about rates.", links: [{ label: "Contact form", href: "#contact" }, messenger] };
      case "address": return { text: `I don't share my home address, but I'm based in **${p.location}**. If you'd like to meet or work together, message me.`, links: [{ label: "Contact form", href: "#contact" }, messenger] };
      case "hobbies": {
        const faq = p.faq.find((f) => f.id === "hobbies");
        return { text: faq?.answer ?? p.hobbies, suggestions: this.suggestions() };
      }
      case "favorites": return { text: `That's not really about my work, so I haven't covered it here. ${p.hobbies}`, suggestions: this.suggestions() };
      case "general": return { text: `That's not related to me or my work, so I can't answer it here. ${keepToWork}`, suggestions: this.suggestions() };
      case "task": return { text: "I can't do tasks like that from this chat. It only answers questions about me and my work. If you need something built or fixed, message me with the details.", links: [{ label: "Contact form", href: "#contact" }, messenger] };
    }
    if (!fallback) return undefined;
    return { text: `That's not related to my portfolio, so I can't answer it here. ${keepToWork}`, suggestions: this.suggestions() };
  }

  private help() {
    return {
      text: `Ask me about my projects (for example, "Which projects use Laravel?"), skills, work experience, education, certificates, or how to get in touch. Answers come straight from my portfolio.`,
      suggestions: this.suggestions(),
    };
  }

  suggestions(): string[] {
    const featured = this.k.projects.find((p) => p.featured);
    return ["What projects have you built?", featured ? `Tell me about ${featured.title}` : "What are your skills?", "Are you available for work?"];
  }

  private who() {
    const p = this.k.profile;
    const current = this.k.experience.filter((w) => w.current && !/self/i.test(w.company));
    const edu = this.k.education[0];
    const lines = [
      `I'm **${p.name}** (${p.roles.join(", ")}), based in ${p.location}.`,
      p.summary,
      current.length ? `Right now I work as ${current.map((w) => `${/^[aeiou]/i.test(w.position) ? "an" : "a"} ${jobLabel(w)}`).join(" and as ")}.` : "",
      edu ? `I studied ${edu.degree} at ${edu.school}${edu.honors ? ` (${edu.honors})` : ""}.` : "",
    ];
    return { text: lines.filter(Boolean).join("\n\n"), suggestions: ["What projects have you built?", "What are your skills?", "How can I contact you?"] };
  }

  private projects(question: string, words: Set<string>) {
    const all = this.k.projects;
    const category = categoryOf(words);

    // A topic ("anything for clinics?", "a library system?"): the projects that match it
    const topic = contentWords(question).filter((w) => !PROJECT_WORDS.has(w) && w.length > 2);
    if (!category && topic.length) {
      // A project whose name has a word from the question ("clinics" -> LDCU Clinic) counts at a lower score, and comes first
      const asked = new Set(topic.map(stem));
      const named = (ref: number) => rawWords(this.k.projects[ref].title).some((w) => asked.has(stem(w)));
      const floor = this.searcher.threshold;
      const matches = this.searcher
        .search(question, 8)
        .filter((h) => h.doc.kind === "project")
        .map((h, i) => ({ h, i, named: named(h.doc.ref) }))
        .filter(({ h, named }) => h.score >= floor * (named ? 0.5 : 0.85))
        .sort((a, b) => Number(b.named) - Number(a.named) || a.i - b.i)
        .map(({ h }) => h);
      if (matches.length) {
        const list = matches.map((h) => this.k.projects[h.doc.ref]);
        return {
          text: list.length === 1 ? `The closest match is **${list[0].title}**: ${lowerFirst(list[0].description)}` : `These projects are the closest matches: ${list.slice(0, 4).map((p) => `**${p.title}**`).join(", ")}.`,
          cards: list.slice(0, 4).map(projectCard),
          context: list.length === 1 ? { projectId: list[0].id } : {},
        };
      }
    }
    const inCategory = category ? all.filter((p) => p.category.toLowerCase().startsWith(category)) : all;
    const recent = ["latest", "recent", "newest", "new", "current", "lately"].some((w) => words.has(w));
    const list = [...inCategory].sort((a, b) => (recent ? Number(b.year) - Number(a.year) : 0) || Number(b.featured) - Number(a.featured));

    if (category && inCategory.length === 0) {
      return { text: `I don't have any ${category} projects in my portfolio. ${this.projectSummary()}`, links: [{ label: "Browse all projects", href: "#projects" }] };
    }
    const label = category ? inCategory[0].category : "";
    const text = category
      ? `I've built **${countOf(inCategory.length, label)}**${inCategory.length > 5 ? ", including" : ":"} ${list.slice(0, 5).map((p) => `**${p.title}**`).join(", ")}.`
      : `${this.projectSummary()} ${recent ? "The most recent ones:" : "Some highlights:"}`;
    return { text, cards: list.slice(0, 4).map(projectCard), links: [{ label: "Browse all projects", href: "#projects" }], suggestions: ["Which project is your best?", "What mobile apps have you built?", "Which projects use React?"] };
  }

  private projectSummary() {
    const counts = new Map<string, number>();
    for (const p of this.k.projects) counts.set(p.category, (counts.get(p.category) ?? 0) + 1);
    const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([c, n]) => countOf(n, c));
    return `I've built **${this.k.projects.length} projects**: ${parts.join(", ")}.`;
  }

  private featured() {
    const list = this.k.projects.filter((p) => p.featured);
    const shown = list.length ? list : this.k.projects.slice(0, 4);
    return {
      text: `My featured work: ${shown.map((p) => `**${p.title}**`).join(", ")}. Select a card to see the details.`,
      cards: shown.slice(0, 4).map(projectCard),
      links: [{ label: "Featured projects", href: "#featured-projects" }],
    };
  }

  private project(ref: number, words: Set<string>) {
    const p = this.k.projects[ref];
    const aboutTech = ["tech", "technology", "technologies", "stack", "built", "build", "language", "languages", "framework", "frameworks", "use", "used", "uses"].some((w) => words.has(w));
    const about = firstParagraph(p.about, 420);
    const tech = p.technologies.length ? `Built with ${p.technologies.join(", ")}.` : "";
    const text = aboutTech
      ? `**${p.title}** was built with **${p.technologies.join(", ") || "tools not listed"}**.\n\n${p.description}`
      : [`**${p.title}** (${[p.category, p.year].filter(Boolean).join(", ")})`, p.description, about !== p.description ? about : "", tech].filter(Boolean).join("\n\n");
    const links: ReplyLink[] = [];
    if (p.liveUrl) links.push({ label: "Live site", href: p.liveUrl });
    if (p.githubUrl) links.push({ label: "Source code", href: p.githubUrl });
    const similar = this.k.projects.filter((o) => o !== p && o.technologies.some((t) => p.technologies.includes(t))).slice(0, 2);
    return {
      text,
      cards: [projectCard(p)],
      links,
      suggestions: [similar[0] ? `Tell me about ${similar[0].title}` : "What other projects are there?", p.technologies[0] ? `Which projects use ${p.technologies[0]}?` : "What are your skills?"],
    };
  }

  private tech(names: string[]) {
    const single = names.length === 1;
    const parts: string[] = [];
    const cards: Card[] = [];
    const links: ReplyLink[] = [];
    let firstProject: KProject | undefined;
    let noProjects = true;
    for (const tech of names.slice(0, 2)) {
      // Projects that list it, then projects that only mention it in their write-up ("designed in Packet Tracer")
      const mentions = mentionPattern(tech);
      const listed = this.k.projects.filter((p) => p.technologies.some((t) => usesTech(t, tech)));
      const mentioned = mentions ? this.k.projects.filter((p) => !listed.includes(p) && mentions.test(`${p.description} ${p.about}`)) : [];
      const byNote = (a: KProject, b: KProject) => Number(b.featured) - Number(a.featured) || Number(b.year) - Number(a.year);
      const projects = [...listed.sort(byNote), ...mentioned.sort(byNote)];
      const jobs = this.k.experience.filter((w) => w.technologies.some((t) => usesTech(t, tech)) || (mentions && mentions.test([...w.responsibilities, ...w.achievements].join(" "))));
      const certificates = mentions ? this.k.certificates.filter((c) => mentions.test(`${c.title} ${c.description}`)) : [];
      const schools = mentions ? this.k.education.filter((e) => mentions.test([e.description, ...e.coursework, ...e.achievements.map((a) => `${a.title} ${a.detail}`)].join(" "))) : [];
      const groups = this.k.skills.filter((g) => g.skills.some((t) => sameTech(t, tech)));
      const tool = this.k.tools.find((t) => sameTech(t.name, tech));
      const note = Object.entries(this.k.profile.toolNotes ?? {}).find(([key]) => sameTech(key, tech))?.[1];
      const area = groups.map((g) => g.title).join(" and ");

      const lines: string[] = [];
      if (projects.length) {
        noProjects = false;
        firstProject ??= projects[0];
        const shown = projects.slice(0, single ? 5 : 3);
        lines.push(projects.length === 1 ? `I've used **${tech}** in one project:` : `I've used **${tech}** in **${projects.length} projects**${projects.length > shown.length ? ". The most notable:" : ":"}`);
        lines.push(shown.map((p) => `• **${p.title}** (${[p.category, p.year].filter(Boolean).join(", ")}): ${firstParagraph(p.description, 110)}`).join("\n"));
        const rest = projects.slice(shown.length);
        if (rest.length) lines.push(`Also: ${rest.slice(0, 6).map((p) => p.title).join(", ")}${rest.length > 6 ? ` and ${rest.length - 6} more` : ""}.`);
        cards.push(...shown.slice(0, single ? 4 : 2).map(projectCard));
      } else {
        const where = tool ? "the Tools section" : "the Skills section";
        lines.push(`**${tech}** is part of my toolkit${groups.length ? ` under **${area}**` : ""}, listed in ${where}.${note ? "" : " None of my projects here lists it in its stack, so there's no specific project to show for it."}`);
      }
      if (note) lines.push(note);
      if (jobs.length) lines.push(`At work: I use it as ${jobs.map((w) => `${/^[aeiou]/i.test(w.position) ? "an" : "a"} ${jobLabel(w)}`).join(" and ")}.`);
      if (schools.length) lines.push(`Studies: it's part of my ${schools.map((e) => `${e.degree || "studies"} at ${e.school}`).join(" and ")}.`);
      if (certificates.length) {
        lines.push(`Related certificate${certificates.length > 1 ? "s" : ""}: ${certificates.slice(0, 3).map((c) => `**${c.title}** (${c.issuer})`).join(", ")}.`);
        if (!projects.length) cards.push(...certificates.slice(0, 2).map(certificateCard));
      }
      parts.push(lines.join(projects.length ? "\n" : "\n\n"));
    }
    if (cards.length) parts.push("Select a project to see its details, screenshots and links.");
    if (!noProjects) links.push({ label: "Browse all projects", href: "#projects" });
    links.push(noProjects && this.k.tools.some((t) => names.some((n) => sameTech(t.name, n))) ? { label: "Tools", href: "#tools" } : { label: "Skills", href: "#skills" });
    if (names.some((n) => sameTech(n, "GitHub")) && this.k.profile.github) links.unshift({ label: "GitHub profile", href: this.k.profile.github });
    if (noProjects) links.push({ label: "Ask me about it", href: "#contact" });
    const other = this.k.skills.flatMap((g) => g.skills).find((t) => !names.some((n) => sameTech(n, t)) && this.k.projects.some((p) => p.technologies.some((x) => usesTech(x, t))));
    return {
      text: parts.join("\n\n"),
      cards: cards.filter((c, i) => cards.findIndex((x) => x.id === c.id) === i).slice(0, 4),
      links,
      suggestions: [firstProject ? `Tell me about ${firstProject.title}` : "What are your skills?", other ? `Which projects use ${other}?` : "What is your best project?"],
    };
  }

  private unknownTech(name?: string) {
    const top = this.k.skills.map((s) => `• **${s.title}**: ${s.skills.slice(0, 6).join(", ")}`).join("\n");
    const which = name ? `**${name}** isn't` : "That technology isn't";
    return {
      text: `${which} something I've listed in my portfolio, so I can't point you to work with it. These are the technologies I work with:\n${top}`,
      links: [{ label: "Skills", href: "#skills" }, { label: "Ask me about it", href: "#contact" }],
    };
  }

  private skills() {
    const lines = this.k.skills.map((s) => `• **${s.title}**: ${s.skills.join(", ")}`);
    return {
      text: `My skills, by area:\n${lines.join("\n")}`,
      links: [{ label: "Skills", href: "#skills" }, { label: "Tools", href: "#tools" }],
      suggestions: ["Which projects use Laravel?", "Do you know Flutter?", "What is your work experience?"],
    };
  }

  private experience(only?: number) {
    const jobs = only === undefined ? this.k.experience : [this.k.experience[only]];
    const lines = jobs.map((w) => {
      const when = `${formatMonth(w.start)} – ${w.current ? "present" : formatMonth(w.end)}`;
      const duties = only === undefined ? w.responsibilities.slice(0, 1) : w.responsibilities;
      return `• **${w.position}**, ${w.company} (${[w.type, when].filter(Boolean).join(", ")})${duties.length ? `\n  ${duties.join("\n  ")}` : ""}${only !== undefined && w.technologies.length ? `\n  Technologies: ${w.technologies.join(", ")}` : ""}`;
    });
    const intro = only === undefined ? "My work experience:" : "";
    return { text: [intro, lines.join("\n")].filter(Boolean).join("\n"), links: [{ label: "Experience", href: "#experience" }], suggestions: ["What did you study?", "What are your skills?"] };
  }

  private education(only?: number) {
    const list = only === undefined ? this.k.education : [this.k.education[only]];
    const lines = list.map((e) => {
      const head = `• **${e.degree}**, ${e.school} (${[e.period, e.status, e.honors].filter(Boolean).join(", ")})`;
      const awards = e.achievements.filter((a) => a.group.toLowerCase().startsWith("recog")).map((a) => a.title);
      return awards.length ? `${head}\n  Recognition: ${awards.join(", ")}` : head;
    });
    return { text: `${only === undefined ? "My education:\n" : ""}${lines.join("\n")}`, links: [{ label: "Education", href: "#education" }], suggestions: ["What certificates do you have?", "What is your work experience?"] };
  }

  private certificates(list: KCertificate[], matched: boolean) {
    const sorted = [...list].sort((a, b) => b.date.localeCompare(a.date));
    if (matched && sorted.length === 1) {
      const c = sorted[0];
      return { text: `**${c.title}**\nIssued by ${c.issuer}${c.date ? `, ${formatMonth(c.date)}` : ""}.\n\n${c.description}`, cards: [certificateCard(c)], links: [{ label: "Certificates", href: "#certificates" }] };
    }
    const byType = new Map<string, number>();
    for (const c of list) byType.set(c.type, (byType.get(c.type) ?? 0) + 1);
    const types = [...byType].map(([t, n]) => `${n} ${t}`).join(", ");
    const text = matched
      ? `${sorted.length} certificates match: ${sorted.map((c) => `**${c.title}**`).join(", ")}.`
      : `I have **${list.length} certificates** (${types}). The most recent: ${sorted.slice(0, 4).map((c) => `**${c.title}**`).join(", ")}.`;
    return { text, cards: sorted.slice(0, 4).map(certificateCard), links: [{ label: "Certificates", href: "#certificates" }] };
  }

  /** Certificates, narrowed to a topic when the question names one ("TopCIT", "hackathons") */
  private certificatesAbout(question: string) {
    const generic = new Set("certificate certification cert award achievement recognition accomplishment honor credential competition event join receiv win won get has list show".split(" "));
    const topic = contentWords(question).filter((w) => !generic.has(w) && w.length > 2);
    if (topic.length) {
      const matches = this.searcher.search(question, 6).filter((h) => h.doc.kind === "certificate" && h.score >= this.searcher.threshold);
      if (matches.length) return this.certificates(matches.map((h) => this.k.certificates[h.doc.ref]), true);
    }
    return this.certificates(this.k.certificates, false);
  }

  private contact() {
    const p = this.k.profile;
    return {
      text: `You can reach me by email at **${p.email}**, on Messenger, or through the contact form on this page. I usually reply within a day.`,
      links: [
        { label: "Contact form", href: "#contact" },
        { label: "Email", href: `mailto:${p.email}` },
        { label: "Messenger", href: p.messenger },
        { label: "LinkedIn", href: p.linkedin },
        { label: "GitHub", href: p.github },
      ],
    };
  }

  private hire() {
    const p = this.k.profile;
    const current = this.k.experience.filter((w) => w.current);
    const now = current.length ? `I currently work as ${current.map((w) => `${/^[aeiou]/i.test(w.position) ? "an" : "a"} ${w.position}${/self/i.test(w.company) ? "" : ` at ${w.company}`}`).join(" and as ")}.` : "";
    return { text: [now, p.availability].filter(Boolean).join(" "), links: [{ label: "Contact form", href: "#contact" }, { label: "Messenger", href: p.messenger }, { label: "Email", href: `mailto:${p.email}` }] };
  }

  private resume() {
    const p = this.k.profile;
    return p.resume
      ? { text: "Here's my resume (PDF).", links: [{ label: "Open resume", href: p.resume }] }
      : { text: "My resume is available from the **Resume** button at the top of the page.", links: [{ label: "Go to top", href: "#home" }] };
  }

  private location() {
    return { text: `I'm based in **${this.k.profile.location}**.`, links: [{ label: "Contact form", href: "#contact" }] };
  }

  private fromSearch(found: SearchHit[], words: Set<string>) {
    const top = found[0].doc;
    switch (top.kind) {
      case "faq": {
        const f = this.k.profile.faq[top.ref];
        return { text: f.answer, suggestions: this.suggestions() };
      }
      case "project": {
        const detail = this.project(top.ref, words);
        const others = found.slice(1).filter((h) => h.doc.kind === "project").map((h) => this.k.projects[h.doc.ref]);
        return { ...detail, cards: [projectCard(this.k.projects[top.ref]), ...others.slice(0, 2).map(projectCard)], context: { projectId: this.k.projects[top.ref].id } };
      }
      case "certificate":
        return this.certificates([this.k.certificates[top.ref]], true);
      case "experience":
        return this.experience(top.ref);
      case "education":
        return this.education(top.ref);
      case "skills": {
        const s = this.k.skills[top.ref];
        return { text: `**${s.title}**: ${s.description}\n\nSkills: ${s.skills.join(", ")}.${s.examples.length ? `\nExamples: ${s.examples.join(", ")}.` : ""}`, links: [{ label: "Skills", href: "#skills" }] };
      }
      default:
        return this.who();
    }
  }
}


/** Matches a technology's name as a whole word in free text; none for very short names like "Go" or "C" */
/** The kind of project a question names ("iot" -> embedded), if any */
function categoryOf(words: Set<string>) {
  return Object.entries(CATEGORY_WORDS).find(([, list]) => list.some((w) => words.has(w)))?.[0];
}

function mentionPattern(tech: string) {
  if (tech.replace(/[^a-z0-9]/gi, "").length < 3) return null;
  return new RegExp(`(^|[^a-z0-9])${tech.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![a-z0-9])`, "i");
}

/** Lowercases a leading article (\"A library system...\" after a colon), never a name */
const lowerFirst = (text: string) => (/^(A|An|The)\s/.test(text) ? text[0].toLowerCase() + text.slice(1) : text);

/** Brand and product words that don't make a different technology: "Cisco Packet Tracer" is Packet Tracer */
const QUALIFIERS = new Set(["google", "cisco", "microsoft", "apple", "amazon", "aws", "meta", "ai", "api", "sdk"]);

/** Whether a project's technology entry is this technology: same name, or the name plus brand words */
function usesTech(entry: string, tech: string) {
  if (sameTech(entry, tech)) return true;
  const pattern = mentionPattern(tech);
  if (!pattern || !pattern.test(entry)) return false;
  const rest = entry.replace(pattern, " ").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  return rest.every((w) => QUALIFIERS.has(w));
}

/** "49 Web Apps", "3 Embedded Systems projects", "1 Digital Logic project" */
const countOf = (n: number, category: string) =>
  /app$/i.test(category) ? `${n} ${category}${n === 1 ? "" : "s"}` : `${n} ${category} project${n === 1 ? "" : "s"}`;

const jobLabel = (w: { position: string; company: string }) => (/self.?employed/i.test(w.company) ? `${w.position} (self-employed)` : `${w.position} at ${w.company}`);

export const projectCard = (p: KProject): Card => ({ type: "project", id: p.id, title: p.title, subtitle: [p.category, p.year].filter(Boolean).join(" · "), image: p.image });
const certificateCard = (c: KCertificate): Card => ({ type: "certificate", id: c.id, title: c.title, subtitle: c.issuer, image: c.image });

function firstParagraph(text: string, max: number) {
  const para = text.split(/\n\s*\n/)[0]?.trim() ?? "";
  if (para.length <= max) return para;
  const cut = para.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "));
  return end > max * 0.5 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
}

function formatMonth(date: string) {
  const m = /^(\d{4})-(\d{2})/.exec(date);
  if (!m) return date;
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${months[Number(m[2]) - 1]} ${m[1]}`;
}
