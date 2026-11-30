import { create } from 'zustand';
import { snapshotRows } from '@/lib/content-snapshot';

export interface WorkExperience {
  _id: string;
  id: string;
  company: string;
  position: string;
  type: 'Full-time' | 'Part-time' | 'Freelance' | 'Internship' | 'Contract';
  location: string;
  start_date: string;
  end_date?: string;
  current: boolean;
  duration?: string;
  achievements: string[];
  responsibilities: string[];
  technologies: string[];
  team_size?: string;
  company_size?: string;
  /** Photo for the card and the details modal, uploaded from the admin */
  image_url?: string;
  order_index: number;
  _creationTime: number;
}

interface ExperienceState {
  experiences: WorkExperience[];
}

// The saved snapshot of the content (see src/lib/content-snapshot.ts); visitors don't query Convex for it
export const useExperienceStore = create<ExperienceState>(() => ({
  experiences: snapshotRows<WorkExperience>('workExperience').map((e) => ({ ...e, id: e._id })),
}));

