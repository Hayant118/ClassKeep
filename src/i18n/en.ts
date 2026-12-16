/**
 * English source dictionary. Keys are the contract for every other locale:
 * adding a key here makes it required in zh.ts and in runtime language packs.
 */
export const en = {
  // Common actions
  'common.cancel': 'Cancel',
  'common.save': 'Save',
  'common.saving': 'Saving…',
  'common.close': 'Close',
  'common.delete': 'Delete',
  'common.edit': 'Edit',
  'common.add': 'Add',
  'common.back': '← Back',
  'common.next': 'Next →',
  'common.previous': '← Prev',
  'common.today': 'Today',
  'common.loading': 'Loading…',
  'common.retry': 'Retry',
  'common.search': 'Search',
  'common.all': 'All',
  'common.unknown': 'Unknown',

  // App shell
  'nav.home': 'Home',
  'nav.students': 'Students',
  'nav.calendar': 'Calendar',
  'nav.proposals': 'Proposals',
  'nav.review': 'Review',
  'nav.billing': 'Billing',
  'nav.courseware': 'Courseware',
  'nav.settings': 'Settings',
  'nav.reminders': 'Reminders',
  'nav.logout': 'Logout',
  'nav.menu': 'Menu',
  'nav.openMenu': 'Open menu',
  'nav.closeMenu': 'Close menu',

  // Settings — language picker
  'settings.language': 'Language',
  'settings.languageHint': 'Interface language for the whole app. Review and Proposal screens keep their own page language toggle for bilingual documents.',
  'settings.languageBundled': 'Included',
  'settings.languageDownload': 'Download',
  'settings.languageDownloaded': 'Downloaded',
  'settings.languageDownloading': 'Downloading…',
  'settings.languageFailed': 'Could not download this language. Showing English until the next retry.',
  'settings.languageSwitching': 'Applying language…',
  'settings.availableLanguages': 'Available languages',

  // Calendar holiday overlay
  'calendar.publicHoliday': 'Public holiday',
  'calendar.makeupWorkday': 'Make-up workday',
  'calendar.comingUp': 'Coming up in China',
  'calendar.comingUpHint': 'Public holidays & make-up workdays — tap to jump',
} as const;

export type TranslationKey = keyof typeof en;
export type Messages = Record<TranslationKey, string>;
