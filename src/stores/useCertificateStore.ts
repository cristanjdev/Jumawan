import { create } from 'zustand';
import { snapshotRows } from '@/lib/content-snapshot';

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
}

// The saved snapshot of the content (see src/lib/content-snapshot.ts); visitors don't query Convex for it
export const useCertificateStore = create<CertificateState>(() => ({
  certificates: snapshotRows<Certificate>('certificates').map((c) => ({ ...c, id: c._id })),
}));

