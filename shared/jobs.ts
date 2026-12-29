// The three jobs, and which pages each job sees. Used by the server and by the screens.
export const JOBS = ['member', 'delight', 'admin'] as const;
export type Job = (typeof JOBS)[number];

export const JOB_NAME: Record<Job, string> = { member: 'Member', delight: 'Customer Delight', admin: 'Admin' };
export const JOB_LONG: Record<Job, string> = {
  member: 'Member: convert leads',
  delight: 'Customer Delight: look after clients',
  admin: 'Admin',
};

export const MIN_ADMINS = 2; // "We always need two Admins" (24 Dec 2026)

export type View = 'work' | 'admin';
export type Page = { id: string; name: string; icon: string; stage: number; note: string };
export type Section = { name: string; tone?: 'member' | 'delight'; pages: Page[] };

const p = (id: string, name: string, icon: string, stage: number, note: string): Page => ({ id, name, icon, stage, note });

const LEAD_PAGES: Page[] = [
  p('not-called', 'Not called yet', 'circle-dashed', 2, 'People who have never had a call from us.'),
  p('my-leads', 'My leads', 'list', 2, 'All my open leads, called or not.'),
  p('onboarded', 'Onboarded clients', 'star', 2, 'The people I brought to FundRaiseo.'),
  p('rejected', 'Rejected leads', 'ban', 2, 'Not interested, rejected, or a wrong number.'),
];
const CLIENT_PAGES: Page[] = [
  p('my-clients', 'My clients', 'star', 5, 'Only the clients the Admin gave me.'),
  p('roadshow', 'Roadshow', 'presentation', 5, 'My Roadshows, stage by stage.'),
  p('investor-mis', 'Investor MIS', 'table-2', 5, 'The list of investors we talk to for a client.'),
  p('meetings', 'Meetings', 'calendar-days', 5, 'Meetings with clients and investors.'),
];
const ME_PAGES: Page[] = [
  p('notifications', 'Notifications', 'bell', 6, 'Everything that happened, newest on top.'),
  p('my-history', 'My history', 'history', 2, 'Every call I made, newest on top.'),
  p('emails', 'Emails', 'mail', 6, 'Did my people open their letters?'),
  p('feedback', 'Feedback', 'message-circle', 6, 'Tell us what to fix or make better.'),
];

/** The menu on the left. One menu for people with both jobs, no switching. */
export function menuFor(jobs: readonly Job[], view: View): Section[] {
  if (view === 'admin' && jobs.includes('admin')) {
    return [
      { name: 'Main', pages: [
        p('dashboard', 'Dashboard', 'layout-dashboard', 4, 'How is the whole team doing?'),
        p('pending', 'Pending leads', 'hourglass', 4, 'New leads that need your yes.'),
        p('leads', 'Leads', 'list', 4, 'Every lead of the whole team.'),
        p('team-not-called', 'Not called yet', 'circle-dashed', 4, 'People nobody has called yet.'),
        p('clients', 'Onboarded clients', 'star', 4, 'Check the new clients and say yes.'),
        p('roadshows', 'Roadshows', 'presentation', 5, 'Every Roadshow on one page.'),
        p('call-log', 'Call log', 'notebook-pen', 4, 'Every call the team made.'),
      ] },
      { name: 'Review', pages: [
        p('notifications', 'Notifications', 'bell', 6, 'Everything that happened, newest on top.'),
        p('duplicates', 'Duplicates', 'copy', 3, 'The same person two times? And Platform Match.'),
        p('all-rejected', 'Rejected leads', 'ban', 4, 'Bring someone back, or let them rest.'),
        p('data-health', 'Data health', 'heart-pulse', 6, 'Is every number right?'),
        p('all-emails', 'Emails', 'mail', 6, 'Who opened our letters?'),
        p('marketing', 'Marketing', 'megaphone', 6, 'Which advert brings clients?'),
        p('all-feedback', 'Feedback', 'message-circle', 6, 'Ideas from the team.'),
      ] },
      { name: 'Set up', pages: [
        p('team', 'Team & access', 'users', 1, 'Who can come in, and what can they do?'),
        p('allocation', 'Allocation rules', 'shuffle', 4, 'Who gets the new lead?'),
        p('next-steps', 'Next-step rules', 'footprints', 4, 'What should we do after each call?'),
        p('lists', 'Filters & lists', 'sliders-horizontal', 4, 'The words you can pick in every list.'),
        p('syncs', 'Syncs', 'refresh-cw', 3, 'Is every pipe open?'),
        p('security-log', 'Security log', 'shield-check', 4, 'Who came in, and who tried to?'),
      ] },
    ];
  }
  const member = jobs.includes('member'), delight = jobs.includes('delight');
  const today = delight
    ? p('today', "Today's work", 'sun', member ? 2 : 5, 'Everything to do today, in one list.')
    : p('today', "Today's calls", 'phone', 2, 'Who to call today, the most important first.');
  const out: Section[] = [{ name: 'Today', pages: [today] }];
  if (member) out.push({ name: 'Lead Conversion', tone: 'member', pages: LEAD_PAGES });
  if (delight) out.push({ name: 'Client Management', tone: 'delight', pages: CLIENT_PAGES });
  out.push({ name: 'Me', pages: ME_PAGES });
  return out;
}

/** Admins with another job can change between "My work" and "Admin". */
export const hasOwnWork = (jobs: readonly Job[]) => jobs.includes('member') || jobs.includes('delight');
export const canSwitch = (jobs: readonly Job[]) => jobs.includes('admin') && hasOwnWork(jobs);
export const firstView = (jobs: readonly Job[]): View => (jobs.includes('admin') ? 'admin' : 'work');
export const cleanJobs = (jobs: readonly Job[]): Job[] => JOBS.filter((j) => jobs.includes(j));
export const jobsText = (jobs: readonly Job[]) => cleanJobs(jobs).map((j) => JOB_NAME[j]).join(' + ');
