import { create } from 'zustand';
import { snapshotRows } from '@/lib/content-snapshot';

export interface Project {
  _id: string;
  id: string;
  title: string;
  description: string;
  /** Longer write-up shown in the project's details modal; paragraphs are separated by a blank line */
  about?: string;
  category?: string;
  year?: string;
  image_url?: string;
  live_url?: string;
  github_url?: string;
  technologies: string[];
  featured: boolean;
  order_index: number;
  _creationTime: number;
}

interface ProjectState {
  projects: Project[];
}

// The saved snapshot of the content (see src/lib/content-snapshot.ts); visitors don't query Convex for it
export const useProjectStore = create<ProjectState>(() => ({
  projects: snapshotRows<Project>('projects').map((p) => ({ ...p, id: p._id })),
}));

