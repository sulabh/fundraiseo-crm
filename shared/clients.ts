// Clients: the five phases, the six Roadshow stages, and the words of the Investor MIS.
export const PHASES: Record<string, string> = { A: 'Company papers', B: 'Checks', C: 'Pitch and money plan', D: 'Ready for investors', E: 'Deal' };
export type Phase = { p: string; all: number; done: number };
/** The phase a client is in now: the first one that is not finished. */
export const phaseOf = (list: Phase[]) => list.find((x) => x.all && x.done < x.all)?.p ?? (list.length ? 'E' : 'A');
export const STAGES = ['preparation', 'outreach', 'meetings', 'checks', 'termsheet', 'closing'] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_NAME: Record<Stage, string> = { preparation: 'Preparation', outreach: 'Outreach', meetings: 'Meetings', checks: 'Checks', termsheet: 'Term sheet', closing: 'Closing' };
export const CLOSED_HOW = ['Money raised', 'Stopped by the client', 'Stopped by us', 'Not now'] as const;

export const INVESTOR_KINDS = ['Fund', 'Angel', 'Angel group', 'Family office', 'Venture debt', 'Company'] as const;
export const INVESTOR_STATUS = ['Not asked yet', 'Deck sent', 'Interested', 'Meeting booked', 'Wants the data room', 'Term sheet', 'Said yes', 'Said no'] as const;
export const WARM: readonly string[] = ['Interested', 'Meeting booked', 'Wants the data room', 'Term sheet', 'Said yes'];
export const MIS_COLUMNS = ['Investor', 'Kind', 'Who do we talk to?', 'Email or phone', 'Where are we?', 'Last talk', 'Next step', 'Next step on'] as const;

export const CHECKS: [string, string][] = [['questions', 'First questions'], ['phone', 'Phone number'], ['linkedin', 'LinkedIn link'], ['website', 'Website link'], ['papers', 'Phase A documents']];
export const WORK_KINDS: [string, string][] = [['call', 'Call'], ['journey', 'Journey update'], ['investor', 'Investor meeting'], ['setup', 'Platform set-up'], ['papers', 'Papers check'], ['note', 'Note']];
export const NO_WHYS: [string, string, string][] = [['known', 'We know her or him already', 'reject'], ['not_founder', 'Not a founder', 'reject'], ['wrong', 'Wrong number', 'wrong'], ['later', 'Not now', 'not_interested']];
