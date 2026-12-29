// Which page opens for which address.
import type { ReactNode } from 'react';
import type { View } from '../../shared/jobs.ts';
import type { Me } from './Shell.tsx';
import { AddLead, History, LeadPage, MyClients, MyLeads, MyRejected, NotCalled, Today } from './Leads.tsx';
import { AllClients, AllLeads, AllRejected, CallLog, Check, Dashboard, Pending, TeamNotCalled } from './Admin.tsx';
import { Board, ClientPage, ClosedOne, Meetings, MisList, MyClientList, TodaysWork } from './Clients.tsx';
import { GivePage, Quiet, Roadshows } from './Roadshows.tsx';
import { Allocation, Lists, NextSteps, SecurityLog } from './SetUp.tsx';
import { AllEmails, DataHealth, Feedback, Forget, Marketing, MyEmails } from './Extras.tsx';
import { GetApp } from './PhoneApp.tsx';
import { Duplicates, Syncs } from './Gate.tsx';
import { MyKeys } from './MyKeys.tsx';
import { Team } from './Team.tsx';
import { NoticePage, type Message, type Press } from './Notices.tsx';

export function pageFor(p: { spot: string; rest: string[]; me: Me; view: View; inMenu: boolean; reload: () => Promise<void>; open: Message[]; news: string; press: Press }): ReactNode | null {
  const { spot, rest, me } = p, id = Number(rest[0]), member = me.jobs.includes('member'), delight = me.jobs.includes('delight'), admin = me.jobs.includes('admin');
  if (spot === 'my-keys') return <MyKeys me={me} />;
  if (spot === 'get-app') return <GetApp />;
  if (admin && spot === 'forget' && id) return <Forget key={id} id={id} />;
  if (spot === 'lead' && id) return <LeadPage key={id} id={id} me={me} />;
  if (spot === 'add-lead' && (member || admin)) return <AddLead me={me} />;
  if (spot === 'client' && id && (admin || delight)) return <ClientPage key={id} id={id} tab={rest[1] ?? ''} />;
  if (admin && spot === 'check' && id) return <Check key={id} id={id} />;
  if (admin && spot === 'give' && id) return <GivePage key={id} id={id} />;
  if (!p.inMenu) return null; const tab = rest[0] ?? '';
  switch (spot) {
    case 'notifications': return <NoticePage key={p.view} view={p.view} open={p.open} news={p.news} press={p.press} />;
    case 'today': return delight ? <TodaysWork both={member} me={me} /> : <Today me={me} />;
    case 'not-called': return <NotCalled />;
    case 'my-leads': return <MyLeads />;
    case 'onboarded': return <MyClients />;
    case 'rejected': return <MyRejected />;
    case 'my-history': return <History />;
    case 'my-clients': return <MyClientList />;
    case 'roadshow': return tab === 'closed' && Number(rest[1]) ? <ClosedOne key={rest[1]} id={Number(rest[1])} /> : <Board tab={tab} />;
    case 'investor-mis': return <MisList />;
    case 'meetings': return <Meetings />;
    case 'dashboard': return <Dashboard me={me} tab={tab} />;
    case 'pending': return <Pending />;
    case 'leads': return <AllLeads tab={tab} />;
    case 'team-not-called': return <TeamNotCalled />;
    case 'clients': return <AllClients tab={tab} quiet={<Quiet />} />;
    case 'roadshows': return <Roadshows tab={tab} />;
    case 'call-log': return <CallLog />;
    case 'all-rejected': return <AllRejected tab={tab} />;
    case 'allocation': return <Allocation />;
    case 'next-steps': return <NextSteps />;
    case 'lists': return <Lists tab={tab} />;
    case 'security-log': return <SecurityLog tab={tab} />;
    case 'emails': return <MyEmails />;
    case 'feedback': return <Feedback admin={false} />;
    case 'all-emails': return <AllEmails tab={tab} />;
    case 'marketing': return <Marketing />;
    case 'all-feedback': return <Feedback admin />;
    case 'data-health': return <DataHealth tab={tab} />;
    case 'duplicates': return <Duplicates tab={tab} />;
    case 'syncs': return <Syncs me={me} reload={p.reload} />;
    case 'team': return <Team me={me} rest={rest} reload={p.reload} />;
  }
  return null;
}
