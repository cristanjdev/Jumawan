import { create } from 'zustand';
import { convexClient } from '@/lib/convexClient';
import { api } from '../../convex/_generated/api';
import { snapshotRows, withLocalAssets } from '@/lib/content-snapshot';

export interface Certificate {
  _id: string;
  id: string;
  title: string;
  issuer: string;
  issue_date: string;
  credential_id?: string;
  credential_url?: string;
  verification_image_url?: string;
  image_url?: string;
  /** A small copy of image_url, for the cards */
  thumbnail_url?: string;
  description?: string;
  order_index: number;
  type?: 'participation' | 'recognition';
  _creationTime: number;
}

interface CertificateState {
  certificates: Certificate[];
  loading: boolean;
  error: string | null;
  fetchCertificates: () => Promise<void>;
  subscribeToChanges: () => () => void;
}

const withId = (rows: any[]): Certificate[] => withLocalAssets(rows).map((c: any) => ({ ...c, id: c._id }));

// Starts from the saved snapshot; if the live list can't be fetched, the snapshot stays
export const useCertificateStore = create<CertificateState>((set, get) => ({
  certificates: withId(snapshotRows('certificates')),
  loading: false,
  error: null,

  fetchCertificates: async () => {
    set({ loading: get().certificates.length === 0, error: null });
    try {
      const data = await convexClient.query(api.certificates.list);
      set({ certificates: withId(data || []), loading: false });
    } catch (error) {
      console.warn('Failed to fetch certificates:', error);
      set({ loading: false });
    }
  },

  // Convex provides automatic reactivity via useQuery - this is a no-op for compatibility
  subscribeToChanges: () => {
    // Convex handles reactivity automatically
    return () => {};
  },
}));
