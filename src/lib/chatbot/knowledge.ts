/**
 * What the chatbot knows: built from the site's content snapshot at build time (so "Publish to site" in the
 * admin updates it), plus the hand-written profile and FAQ in src/data/chatbot/profile.json.
 * Only relative imports here: the Vercel function in api/ imports this file too.
 */

export interface Profile {
  name: string;
  firstName: string;
  roles: string[];
  summary: string;
  location: string;
  email: string;
  github: string;
  linkedin: string;
  messenger: string;
  /** The resume PDF, from the hero settings */
  resume?: string;
  availability: string;
  hobbies: string;
  faq: { id: string; questions: string[]; answer: string }[];
  /**
   * Optional notes on tools no project shows, e.g. "MATLAB": "Used for signal processing coursework."
   * Shown when someone asks about that tool.
   */
  toolNotes?: Record<string, string>;
}

export interface KProject {
  id: string;
  title: string;
  year: string;
  category: string;
  featured: boolean;
  description: string;
  about: string;
  technologies: string[];
  image?: string;
  liveUrl?: string;
  githubUrl?: string;
}
export interface KCertificate {
  id: string;
  title: string;
  issuer: string;
  type: string;
  date: string;
  description: string;
  image?: string;
}
export interface KExperience {
  id: string;
  company: string;
  position: string;
  type: string;
  start: string;
  end: string;
  current: boolean;
  duration: string;
  location: string;
  responsibilities: string[];
  achievements: string[];
  technologies: string[];
}
export interface KEducation {
  id: string;
  school: string;
  degree: string;
  level: string;
  period: string;
  status: string;
  honors: string;
  location: string;
  description: string;
  achievements: { title: string; detail: string; group: string }[];
  coursework: string[];
}
export interface KSkillGroup {
  title: string;
  description: string;
  skills: string[];
  examples: string[];
}

export interface Knowledge {
  generatedAt: string;
  profile: Profile;
  projects: KProject[];
  certificates: KCertificate[];
  experience: KExperience[];
  education: KEducation[];
  skills: KSkillGroup[];
  tools: { name: string; category: string }[];
  /**
   * Words in project / certificate names that are ordinary English ("clinic", "library"), from the base
   * model's vocabulary. One of these alone doesn't name a project; search handles it instead.
   */
  commonWords?: string[];
}

/** A searchable piece of the portfolio */
export interface Doc {
  id: string;
  kind: "project" | "certificate" | "experience" | "education" | "skills" | "faq" | "profile";
  /** Index into the matching Knowledge list */
  ref: number;
  title: string;
  text: string;
}

// ---- Building it from the content snapshot (build time) -----------------------------------------------

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const list = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

export function buildKnowledge(snapshot: { assets: Record<string, string>; data: Record<string, Row[]> }, profile: Profile): Knowledge {
  const { data, assets } = snapshot;
  const image = (v: unknown) => {
    const id = /[?&]storageId=([a-z0-9]+)/i.exec(str(v))?.[1];
    // Content added locally (src/data/local-content.json) points straight at its file
    return id ? assets[id] : str(v).startsWith("/") ? str(v) : undefined;
  };
  const roles = (data.heroSettings ?? []).filter((h) => h.type === "badge").map((h) => str(h.value));

  return {
    generatedAt: new Date().toISOString(),
    profile: {
      ...profile,
      roles: roles.length ? roles : profile.roles,
      resume: image((data.heroSettings ?? []).find((h) => h.type === "resume")?.value) ?? profile.resume,
    },
    projects: (data.projects ?? [])
      .filter((p) => p.is_active !== false)
      .map((p) => ({
        id: str(p._id),
        title: str(p.title),
        year: str(p.year),
        category: str(p.category),
        featured: p.featured === true,
        description: str(p.description),
        about: str(p.about),
        technologies: list(p.technologies),
        image: image(p.image_url),
        liveUrl: str(p.live_url) || undefined,
        githubUrl: str(p.github_url) || undefined,
      })),
    certificates: (data.certificates ?? []).map((c) => ({
      id: str(c._id),
      title: str(c.title),
      issuer: str(c.issuer),
      type: str(c.type),
      date: str(c.issue_date),
      description: str(c.description),
      image: image(c.thumbnail_url) ?? image(c.image_url),
    })),
    experience: (data.workExperience ?? []).map((w) => ({
      id: str(w._id),
      company: str(w.company),
      position: str(w.position),
      type: str(w.type),
      start: str(w.start_date),
      end: str(w.end_date),
      current: w.current === true,
      duration: str(w.duration),
      location: str(w.location),
      responsibilities: list(w.responsibilities),
      achievements: list(w.achievements),
      technologies: list(w.technologies),
    })),
    education: (data.education ?? []).map((e) => ({
      id: str(e._id),
      school: str(e.school),
      degree: str(e.degree),
      level: str(e.level),
      period: str(e.period),
      status: str(e.status),
      honors: str(e.honors),
      location: str(e.location),
      description: str(e.description),
      achievements: (Array.isArray(e.achievements) ? (e.achievements as Row[]) : []).map((a) => ({
        title: str(a.title),
        detail: str(a.detail),
        group: str(a.group),
      })),
      coursework: list(e.coursework),
    })),
    skills: (data.skillCategories ?? []).map((s) => ({
      title: str(s.title),
      description: str(s.description),
      skills: list(s.skills),
      examples: list(s.examples),
    })),
    tools: (data.tools ?? []).map((t) => ({ name: str(t.name), category: str(t.category) })),
  };
}

// ---- Searchable pieces ----------------------------------------------------------------------------------

/** "FakeGPS" -> "Fake GPS", so its parts can be searched for */
const splitWords = (title: string) => {
  const split = title.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
  return split === title ? "" : ` (${split})`;
};

export function buildDocs(k: Knowledge): Doc[] {
  const docs: Doc[] = [];
  k.projects.forEach((p, ref) =>
    docs.push({
      id: `project:${p.id}`,
      kind: "project",
      ref,
      title: p.title,
      text: `${p.title}${splitWords(p.title)}. ${p.category} project from ${p.year}. ${p.description} ${p.about} Built with ${p.technologies.join(", ")}.`,
    }),
  );
  k.certificates.forEach((c, ref) =>
    docs.push({
      id: `certificate:${c.id}`,
      kind: "certificate",
      ref,
      title: c.title,
      text: `${c.title}. Certificate (${c.type}) from ${c.issuer}, ${c.date}. ${c.description}`,
    }),
  );
  k.experience.forEach((w, ref) =>
    docs.push({
      id: `experience:${w.id}`,
      kind: "experience",
      ref,
      title: `${w.position} at ${w.company}`,
      text: `${w.position} at ${w.company}, ${w.type} job. ${w.responsibilities.join(". ")}. ${w.achievements.join(". ")} Technologies: ${w.technologies.join(", ")}.`,
    }),
  );
  k.education.forEach((e, ref) =>
    docs.push({
      id: `education:${e.id}`,
      kind: "education",
      ref,
      title: `${e.degree}, ${e.school}`,
      text: `${e.degree} at ${e.school}, ${e.period}. ${e.honors} ${e.description} Achievements: ${e.achievements.map((a) => a.title).join(", ")}. Coursework: ${e.coursework.join(", ")}.`,
    }),
  );
  k.skills.forEach((s, ref) =>
    docs.push({
      id: `skills:${ref}`,
      kind: "skills",
      ref,
      title: s.title,
      text: `${s.title} skills: ${s.description} ${s.skills.join(", ")}. Examples: ${s.examples.join(", ")}.`,
    }),
  );
  k.profile.faq.forEach((f, ref) =>
    docs.push({ id: `faq:${f.id}`, kind: "faq", ref, title: f.questions[0], text: `${f.questions.join(" ")} ${f.answer}` }),
  );
  docs.push({
    id: "profile",
    kind: "profile",
    ref: 0,
    title: k.profile.name,
    text: `${k.profile.name}. ${k.profile.roles.join(", ")}. ${k.profile.summary} Based in ${k.profile.location}. ${k.profile.hobbies}`,
  });
  return docs;
}
