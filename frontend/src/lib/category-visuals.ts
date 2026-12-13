import {
  CalendarDays,
  Drama,
  Music,
  Palette,
  Presentation,
  Trophy,
  type LucideIcon,
} from 'lucide-react';

export interface CategoryVisual {
  icon: LucideIcon;
  badgeClass: string;
}

const CATEGORY_VISUALS: Record<string, CategoryVisual> = {
  concert: {
    icon: Music,
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  conference: {
    icon: Presentation,
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  sports: {
    icon: Trophy,
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200',
  },
  theatre: {
    icon: Drama,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  theater: {
    icon: Drama,
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  workshop: {
    icon: Palette,
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
};

const FALLBACK_CATEGORY_VISUAL: CategoryVisual = {
  icon: CalendarDays,
  badgeClass: 'bg-secondary text-secondary-foreground border-border',
};

/**
 * Returns the category icon and subtle badge classes with a neutral fallback for unknown categories.
 */
export function getCategoryVisual(category: string): CategoryVisual {
  const normalized = category.trim().toLowerCase();
  return CATEGORY_VISUALS[normalized] ?? FALLBACK_CATEGORY_VISUAL;
}
