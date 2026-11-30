import { create } from 'zustand';
import { convexClient } from '@/lib/convexClient';
import { api } from '../../convex/_generated/api';
import { snapshotRows, withLocalAssets } from '@/lib/content-snapshot';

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
  loading: boolean;
  error: string | null;
  fetchProjects: () => Promise<void>;
}

const withId = (rows: any[]): Project[] => withLocalAssets(rows).map((p: any) => ({ ...p, id: p._id }));

// Starts from the saved snapshot; if the live list can't be fetched, the snapshot stays
export const useProjectStore = create<ProjectState>((set, get) => ({
  projects: withId(snapshotRows('projects')),
  loading: false,
  error: null,
  fetchProjects: async () => {
    set({ loading: get().projects.length === 0, error: null });
    try {
      const data = await convexClient.query(api.projects.list);
      set({ projects: withId(data || []), loading: false });
    } catch (error) {
      console.warn('Failed to fetch projects:', error);
      set({ loading: false });
    }
  },
}));
