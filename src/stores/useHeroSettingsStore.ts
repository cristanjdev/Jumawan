import { create } from 'zustand';
import { snapshotRows } from '@/lib/content-snapshot';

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
}

/** The hero's values from its active settings rows */
function heroValues(data: Pick<HeroSetting, 'type' | 'value'>[]): HeroSettingsState {
    const badgeValues = data.filter((item) => item.type === 'badge').map((item) => item.value);
    const value = (type: HeroSetting['type']) => data.find((item) => item.type === type)?.value || '';
    return {
        badges: badgeValues.length > 0 ? badgeValues : ['BSIT Student', 'Full Stack Developer', 'Freelancer'],
        resumeUrl: value('resume'), // Set via Convex admin, or add a file under public/ and use /filename.ext
        profileImageUrl: value('profile_image') || '/placeholder.svg',
        hoverLogoUrl: value('hover_logo'), // None: no hover logo
    };
}

// The saved snapshot of the content (see src/lib/content-snapshot.ts); visitors don't query Convex for it
export const useHeroSettingsStore = create<HeroSettingsState>(() => heroValues(snapshotRows<HeroSetting>('heroSettings')));
