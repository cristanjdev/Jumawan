import { create } from "zustand";
import type { Card, ChatContext, ReplyLink } from "@/lib/chatbot/engine";

export interface ChatMessage {
  id: number;
  role: "user" | "bot";
  text: string;
  cards?: Card[];
  links?: ReplyLink[];
  suggestions?: string[];
  /** Which model answered */
  source?: "browser" | "server" | "gemini";
}

export const WELCOME: ChatMessage = {
  id: 0,
  role: "bot",
  text: "Ask me about my projects, skills, work experience, or how to reach me.",
  suggestions: ["What projects have you built?", "Which projects use Laravel?", "Are you available for work?"],
};

interface ChatState {
  open: boolean;
  messages: ChatMessage[];
  context: ChatContext;
  busy: boolean;
  revealingId: number | null;
  setOpen: (open: boolean) => void;
  add: (message: Omit<ChatMessage, "id">) => void;
  commitReply: (message: Omit<ChatMessage, "id">, nextContext: ChatContext | undefined, reveal: boolean) => void;
  clearRevealing: (id?: number) => void;
  setContext: (context: ChatContext) => void;
  setBusy: (busy: boolean) => void;
  reset: () => void;
}

let nextId = 1;

/** The conversation lives here, so it survives closing and reopening the panel */
export const useChatStore = create<ChatState>((set) => ({
  open: false,
  messages: [WELCOME],
  context: {},
  busy: false,
  revealingId: null,
  setOpen: (open) => set((s) => ({ open, revealingId: open ? s.revealingId : null })),
  add: (message) => set((s) => ({ messages: [...s.messages, { ...message, id: nextId++ }].slice(-60) })),
  commitReply: (message, nextContext, reveal) =>
    set((s) => {
      const id = nextId++;
      return {
        messages: [...s.messages, { ...message, id }].slice(-60),
        context: nextContext ?? s.context,
        busy: false,
        revealingId: reveal ? id : null,
      };
    }),
  clearRevealing: (id) =>
    set((s) => (id === undefined || s.revealingId === id ? { revealingId: null } : s)),
  setContext: (context) => set({ context }),
  setBusy: (busy) => set({ busy }),
  reset: () => set({ messages: [WELCOME], context: {}, busy: false, revealingId: null }),
}));
