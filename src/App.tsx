import { useEffect, useMemo, useState } from 'react';
import type { Session as SupabaseSession } from '@supabase/supabase-js';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Toaster, toast } from 'sonner';
import { Bell, Menu, X } from 'lucide-react';
import { supabase } from './lib/supabase';
import { usePreferences } from './hooks/usePreferences';
import { useStudents } from './hooks/useStudents';
import { useClasses } from './hooks/useClasses';
import { useEnrollments } from './hooks/useEnrollments';
import { useSessions } from './hooks/useSessions';
import { checkAndAutoCompleteSessions } from './hooks/useSessions';
import { useReminders } from './hooks/useReminders';
import { useReminderSettings } from './hooks/useReminderSettings';
import type { Reminder, ThemePreference, AccentTheme } from './types';
import {
  checkPendingCompletionReminders,
  checkPreClassReminders,
  generateDailyDigest,
  isPreClassReminderStale,
} from './utils/reminders';
import { getNowInDisplayTz } from './utils/timezone';
import { I18nProvider, useI18n, type TranslationKey } from './i18n';
import { Auth } from './components/Auth';
import { Calendar } from './components/Calendar';
import { SettingsView } from './components/SettingsView';
import { StudentsView } from './components/StudentsView';
import { ProposalsView } from './components/ProposalsView';
import { ProposalEditor } from './components/ProposalEditor';
import { ReviewView } from './components/ReviewView';
import { BillingView } from './components/BillingView';
import { StudentDetailView } from './components/StudentDetailView';
import { HomeView } from './components/HomeView';
import { CoursewareView } from './components/CoursewareView';
import { RemindersView } from './components/RemindersView';

type TabKey = 'home' | 'students' | 'calendar' | 'proposals' | 'review' | 'billing' | 'courseware' | 'settings';

const TABS: TabKey[] = [
  'home',
  'students',
  'calendar',
  'proposals',
  'review',
  'billing',
  'courseware',
  'settings',
];

interface HeaderProps {
  unreadCount: number;
}

function Header({ unreadCount }: HeaderProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useI18n();
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const activeTab: TabKey = (() => {
    const path = location.pathname;
    if (path === '/') return 'home';
    if (path.startsWith('/proposals')) return 'proposals';
    if (path === '/review') return 'review';
    if (path === '/billing') return 'billing';
    if (path === '/calendar') return 'calendar';
    if (path === '/settings') return 'settings';
    if (path === '/courseware') return 'courseware';
    if (path.startsWith('/students')) return 'students';
    return 'home';
  })();

  const handleLogout = async () => {
    await supabase.auth.signOut();
  };

  const handleNav = (key: TabKey) => {
    navigate(key === 'home' ? '/' : `/${key}`);
    setIsMenuOpen(false);
  };

  const closeMenu = () => setIsMenuOpen(false);

  return (
    <header className="bg-white dark:bg-gray-900 border-b border-slate-200 dark:border-gray-700 sticky top-0 z-30">
      <div className="max-w-6xl mx-auto px-3 sm:px-4 py-4">
        <div className="flex items-center justify-between gap-4">
          <h1
            className="text-2xl font-bold text-slate-900 dark:text-gray-100 cursor-pointer hover:opacity-80 transition-opacity"
            onClick={() => navigate('/')}
            role="button"
            tabIndex={0}
          >
            ClassKeep
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <nav className="hidden sm:flex items-center gap-2 bg-slate-100 dark:bg-gray-800 p-1 rounded-lg">
              {TABS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleNav(key)}
                  className={`px-4 py-1.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                    activeTab === key
                      ? 'bg-white dark:bg-gray-700 text-[var(--accent)] shadow-sm'
                      : 'text-slate-600 dark:text-gray-300 hover:text-slate-900 dark:hover:text-gray-100'
                  }`}
                >
                  {t(`nav.${key}` as TranslationKey)}
                </button>
              ))}
            </nav>

            <button
              type="button"
              onClick={() => navigate('/reminders')}
              className="relative p-2 rounded-lg text-slate-600 dark:text-gray-300 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-gray-800 transition-colors"
              aria-label={t('nav.reminders')}
            >
              <Bell className="w-5 h-5" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold min-w-[18px] h-[18px] flex items-center justify-center rounded-full px-1">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="hidden sm:inline-flex px-4 py-1.5 rounded-md text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
            >
              {t('nav.logout')}
            </button>

            <button
              type="button"
              onClick={() => setIsMenuOpen(true)}
              className="sm:hidden p-2 rounded-lg text-slate-600 dark:text-gray-300 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-gray-800 transition-colors"
              aria-label={t('nav.openMenu')}
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>

      {isMenuOpen && (
        <>
          <div
            className="fixed inset-0 bg-black/40 z-40 sm:hidden"
            onClick={closeMenu}
            aria-hidden="true"
          />
          <div className="fixed right-0 top-0 h-full w-64 bg-white dark:bg-gray-900 shadow-xl z-50 sm:hidden flex flex-col">
            <div className="flex items-center justify-between p-4 border-b border-slate-200 dark:border-gray-700">
              <span className="text-lg font-semibold text-slate-800 dark:text-gray-100">{t('nav.menu')}</span>
              <button
                type="button"
                onClick={closeMenu}
                className="p-2 rounded-lg text-slate-600 dark:text-gray-300 hover:text-[var(--accent)] hover:bg-slate-100 dark:hover:bg-gray-800 transition-colors"
                aria-label={t('nav.closeMenu')}
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex flex-col p-4 gap-1 overflow-y-auto">
              {TABS.map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleNav(key)}
                  className={`text-left px-4 py-3 rounded-lg text-sm font-medium transition-colors ${
                    activeTab === key
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-slate-700 dark:text-gray-300 hover:bg-slate-50 dark:hover:bg-gray-800 hover:text-slate-900 dark:hover:text-gray-100'
                  }`}
                >
                  {t(`nav.${key}` as TranslationKey)}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  closeMenu();
                  handleLogout();
                }}
                className="text-left px-4 py-3 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
              >
                {t('nav.logout')}
              </button>
            </nav>
          </div>
        </>
      )}
    </header>
  );
}

function AppContent() {
  const navigate = useNavigate();
  const [authSession, setAuthSession] = useState<SupabaseSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);

  const { students, loading: studentsLoading, fetchStudents, updateStudent } = useStudents();
  const { classes, loading: classesLoading, fetchClasses, addClass, updateClass } = useClasses();
  const { enrollments, loading: enrollmentsLoading, fetchEnrollments, addEnrollment } = useEnrollments();
  const {
    sessions,
    loading: sessionsLoading,
    fetchSessions,
    updateSession,
    deleteSession,
  } = useSessions();
  const { fetchReminders, reminders } = useReminders();
  const { settings, loading: settingsLoading } = useReminderSettings();

  // Bell badge ignores pre_class reminders whose session started >30 min ago,
  // even if the background scan has not dismissed them yet.
  const unreadCount = useMemo(
    () =>
      reminders.filter(
        (r) => !isPreClassReminderStale(r, sessions, getNowInDisplayTz())
      ).length,
    [reminders, sessions]
  );

  const resolveClassForStudent = async (studentId: string): Promise<string> => {
    const student = students.find((s) => s.id === studentId);
    if (!student) throw new Error('Student not found');

    const existingClass = classes.find((cls) => {
      if (cls.type !== 'one-on-one') return false;
      const classEnrollments = enrollments.filter((e) => e.classId === cls.id);
      return classEnrollments.length === 1 && classEnrollments[0].studentId === studentId;
    });

    if (existingClass) return existingClass.id;

    const newClass = await addClass({
      name: `${student.name} (1-on-1)`,
      type: 'one-on-one',
      maxCapacity: 1,
      textbook: '',
      currentUnit: '',
    });

    await addEnrollment({
      studentId,
      classId: newClass.id,
      joinedAt: new Date().toISOString().split('T')[0],
      leftAt: null,
      customRate: null,
      paymentType: 'monthly_advance',
      status: 'active',
    });

    return newClass.id;
  };

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.warn('[ClassKeep] Auth session check failed.', error.message);
      }
      setAuthSession(data.session);
      setAuthLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setAuthSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (authSession) {
      fetchStudents();
      fetchClasses();
      fetchEnrollments();
      fetchSessions();
    }
  }, [authSession, fetchStudents, fetchClasses, fetchEnrollments, fetchSessions]);

  // Reminder checks: run on mount and every 60 seconds while the app is open.
  useEffect(() => {
    if (!authSession || studentsLoading || classesLoading || enrollmentsLoading || sessionsLoading || settingsLoading) {
      return;
    }

    const fromDbReminder = (row: Record<string, unknown>): Reminder => ({
      id: row.id as string,
      user_id: row.user_id as string,
      type: row.type as Reminder['type'],
      reference_id: (row.reference_id as string | undefined) ?? undefined,
      title: row.title as string,
      body: (row.body as string | undefined) ?? undefined,
      scheduled_at: (row.scheduled_at as string | undefined) ?? undefined,
      dismissed_at: (row.dismissed_at as string | undefined) ?? undefined,
      created_at: row.created_at as string,
    });

    const runChecks = async () => {
      const { data: userData } = await supabase.auth.getUser();
      if (!userData.user) return;

      const { data } = await supabase
        .from('ck_reminders')
        .select('*')
        .eq('user_id', userData.user.id)
        .is('dismissed_at', null);

      const existing = (data || []).map(fromDbReminder);

      if (settings.preClassEnabled) {
        await checkPreClassReminders(
          sessions,
          classes,
          students,
          existing,
          settings.preClassMinutes,
          enrollments
        );
      }

      if (settings.unreviewedEnabled) {
        await checkPendingCompletionReminders(
          sessions,
          classes,
          students,
          enrollments,
          existing
        );
      }

      if (settings.dailyDigestEnabled) {
        await generateDailyDigest(sessions, classes, students, existing, settings.dailyDigestTime);
      }

      await fetchReminders();
    };

    runChecks();
    const interval = setInterval(runChecks, 60_000);
    return () => clearInterval(interval);
  }, [
    authSession,
    studentsLoading,
    classesLoading,
    enrollmentsLoading,
    sessionsLoading,
    settingsLoading,
    sessions,
    classes,
    students,
    enrollments,
    settings,
    fetchReminders,
  ]);

  // Auto-complete past scheduled sessions on mount and every 5 minutes while the app is open.
  useEffect(() => {
    if (!authSession || studentsLoading || classesLoading || enrollmentsLoading || sessionsLoading) {
      return;
    }

    const runAutoComplete = async () => {
      try {
        const count = await checkAndAutoCompleteSessions(sessions, enrollments, students, classes);
        if (count > 0) {
          toast.success(`${count} sessions completed`, {
            action: {
              label: 'Review',
              onClick: () => navigate('/calendar'),
            },
          });
          await fetchSessions();
          await fetchEnrollments();
          await fetchStudents();
        }
      } catch (err) {
        console.error('[ClassKeep] Auto-complete failed', err);
      }
    };

    runAutoComplete();
    const interval = setInterval(runAutoComplete, 5 * 60 * 1000);
    return () => clearInterval(interval);
  }, [
    authSession,
    studentsLoading,
    classesLoading,
    enrollmentsLoading,
    sessionsLoading,
    sessions,
    enrollments,
    students,
    classes,
    fetchSessions,
    fetchEnrollments,
    fetchStudents,
    navigate,
  ]);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="text-slate-600 dark:text-gray-400 text-sm">Loading...</div>
      </div>
    );
  }

  if (!authSession) {
    return <Auth />;
  }

  const isCalendarLoading = studentsLoading || classesLoading || enrollmentsLoading;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-gray-900">
      <Header unreadCount={unreadCount} />
      <Toaster position="top-right" richColors />
      <main className="max-w-6xl mx-auto px-3 sm:px-4 pt-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))]">
        <Routes>
          <Route
            path="/"
            element={
              <HomeView
                students={students}
                classes={classes}
                enrollments={enrollments}
                sessions={sessions}
                sessionsLoading={sessionsLoading}
                updateStudent={updateStudent}
                updateClass={updateClass}
                updateSession={updateSession}
                deleteSession={deleteSession}
                fetchSessions={fetchSessions}
              />
            }
          />
          <Route path="/students" element={<StudentsView />} />
          <Route path="/students/:id" element={<StudentDetailView />} />
          <Route
            path="/calendar"
            element={
              isCalendarLoading ? (
                <div className="p-8 text-center text-slate-500">Loading calendar data...</div>
              ) : (
                <Calendar
                  students={students}
                  classes={classes}
                  enrollments={enrollments}
                  updateStudent={updateStudent}
                  onResolveClassForStudent={resolveClassForStudent}
                />
              )
            }
          />
          <Route path="/proposals" element={<ProposalsView />} />
          <Route path="/proposals/:proposalId" element={<ProposalEditor />} />
          <Route path="/review" element={<ReviewView students={students} classes={classes} enrollments={enrollments} />} />
          <Route path="/billing" element={<BillingView classes={classes} students={students} />} />
          <Route
            path="/courseware"
            element={<CoursewareView sessions={sessions} />}
          />
          <Route path="/settings" element={<SettingsView students={students} />} />
          <Route path="/reminders" element={<RemindersView />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

function useApplyAppearance(theme: ThemePreference, accentTheme: AccentTheme) {
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'light') {
      root.classList.remove('dark');
      return;
    }
    if (theme === 'dark') {
      root.classList.add('dark');
      return;
    }
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => root.classList.toggle('dark', mql.matches);
    apply();
    mql.addEventListener('change', apply);
    return () => mql.removeEventListener('change', apply);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.accent = accentTheme;
  }, [accentTheme]);
}

export default function App() {
  const { preferences, setPreferences } = usePreferences();
  useApplyAppearance(preferences.theme, preferences.accentTheme);

  return (
    <I18nProvider
      initialLocale={preferences.language ?? 'en'}
      onLocaleChange={(locale) => {
        void setPreferences({ language: locale });
      }}
    >
      <AppContent />
    </I18nProvider>
  );
}
