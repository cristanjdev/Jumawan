import { create } from 'zustand';
import { convexClient } from '@/lib/convexClient';
import { api } from '../../convex/_generated/api';
import { snapshotRows, withLocalAssets } from '@/lib/content-snapshot';

export interface HeroSetting {
    _id: string;
    id: string;
    type: 'badge' | 'resume' | 'profile_image' | 'hover_logo';
    value: string;
    order_index: number;
    is_active: boolean;
    _creationTime: number;
}

interface HeroSettingsState {
    badges: string[];
    resumeUrl: string;
    profileImageUrl: string;
    hoverLogoUrl: string;
    loading: boolean;
    error: string | null;
    fetchSettings: () => Promise<void>;
}

type HeroValues = Pick<HeroSettingsState, 'badges' | 'resumeUrl' | 'profileImageUrl' | 'hoverLogoUrl'>;

/** The hero's values from its active settings rows */
function heroValues(rows: any[]): HeroValues {
    const data = withLocalAssets(rows);
    const badgeValues = data
        .filter((item: any) => item.type === 'badge')
        .map((item: any) => item.value);
    const value = (type: string) => data.find((item: any) => item.type === type)?.value || '';
    return {
        badges: badgeValues.length > 0 ? badgeValues : ['BSIT Student', 'Full Stack Developer', 'Freelancer'],
        resumeUrl: value('resume'), // Set via Convex admin, or add a file under public/ and use /filename.ext
        profileImageUrl: value('profile_image') || '/placeholder.svg',
        hoverLogoUrl: value('hover_logo'), // None: no hover logo
    };
}

// Starts from the saved snapshot; if the live settings can't be fetched, the snapshot stays
export const useHeroSettingsStore = create<HeroSettingsState>((set) => ({
    ...heroValues(snapshotRows('heroSettings')),
    loading: false,
    error: null,

    fetchSettings: async () => {
        try {
            const data = await convexClient.query(api.heroSettings.listActive);
            set({ ...heroValues(data || []), loading: false });
        } catch (error) {
            console.warn('Failed to fetch hero settings:', error);
            set({ loading: false });
        }
    },
}));
