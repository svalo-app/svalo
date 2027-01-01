import type { SyncedKind } from '../data/records';
import type { Address, Bar, Doubt, GymEdit } from '../gym/gym';
import type { Planned, Template } from '../workout/types';

/** Shapes from docs/api.md. */
export interface Me {
  id: string;
  name: string;
  owner: boolean;
  /** Whoever runs the server has paused the account. */
  paused?: boolean;
  /** Some servers do not send it. */
  mayInvite?: boolean;
  /** Rules, reports and hidden people for shared gyms. Missing at an older server. rules: only where the server has some. */
  gymCare?: { rules?: { version: string; accepted: boolean } };
  passkeys: { id: string; name: string; created: number; used: number | null }[];
  devices: { id: string; name: string; created: number; used: number; current: boolean }[];
  /** The three below: see "Ways back in" in docs/api.md. doubtful: an older one may work again. */
  spareKey?: { created: number; doubtful: boolean } | null;
  returns?: Return[];
  /** Whoever runs the server made a link into this account. */
  recover?: { starts: number; expires: number } | null;
  /** The three below: shut: until then it lets in only devices the server knows. */
  email?: { address: string; since: number; shut: number | null } | null;
  /** before: the one that a mailbox replaced. It works until `due`, and stopping that step keeps it. Apart from `later`, because an app may meet a step there that it doesn't know. */
  password?: { created: number; before?: Omit<Later, 'what' | 'arg'> | null } | null;
  /** Steps that wait for seven days, because nothing better than a mailbox confirmed them. */
  later?: Later[];
  /** From server 0.3.2: the person went to another server, and this one only lets them read. Missing: it does not know moving. */
  moved?: Moved | null;
  /** How long the copy on this server goes on. null or missing: without an end, as for everybody with an invite. */
  plan?: Plan | null;
  /** The version of the terms that this person has not said yes to yet. */
  terms?: string | null;
}
export interface Moved {
  id: string;
  /** Where to. Whoever held an unlocked phone may have written it, so it is only ever shown as text. */
  to: string;
  device: string;
  at: number;
  /** When the copy here is deleted. null: nobody confirmed that, so it only stays locked. */
  due: number | null;
}
export interface Plan {
  /** late: the last payment failed. ended: read, take along and delete only. unsure: the server can't tell at the moment, and everything works. */
  state: 'free' | 'paid' | 'late' | 'ended' | 'unsure';
  until: number;
  /** Only a month does, until it is cancelled. A year is paid once. */
  renews?: boolean;
  every?: 'year' | 'month' | null;
  /** When the next month is charged. */
  next?: number | null;
  /** One can pay from then on. Missing: now. */
  opens?: number | null;
  /** Until then it can be taken back. */
  withdraw?: number | null;
  /** The day on which a resting copy is deleted. */
  deleted?: number | null;
  /** Not real money. */
  test?: boolean;
}
export interface Later {
  id: string;
  /** 'passkey', 'spare', 'email', 'address', 'leave', or one that only a newer server knows. */
  what: string;
  /** With 'leave': "operator" when whoever runs the server was asked for it. With 'spare': "replaced" when a new one works already. */
  arg: string;
  device: string;
  at: number;
  due: number;
}
/** Somebody came in without a passkey. */
export interface Return {
  id: string;
  how: 'spare' | 'link' | 'password' | 'mail' | 'google';
  device: string;
  at: number;
  /** Until then it counts as new, and some things are closed to it. */
  until: number;
  /** This device itself, or one that let it in. */
  mine: boolean;
  /** Somebody said that it was not them. */
  refused: boolean;
  /** How many records it changed. */
  records: number;
}
export interface Session {
  me: Me;
  token?: string;
}
export interface ServerRec {
  kind: SyncedKind;
  id: string;
  rev: number;
  body: object | null;
  by: 'me' | 'coach' | 'ai';
  at: number;
}
export type Result =
  | { ok: true; rev: number }
  | { ok: false; code: 'conflict'; current: ServerRec }
  | { ok: false; code: 'invalid'; message: string };
export interface SharedGym {
  id: string;
  rev: number;
  name: string;
  place?: string;
  removed: boolean;
  answers: Record<string, 'here' | 'gone'>;
  bars: Bar[];
  empty: Record<string, number>;
  ratio?: Record<string, number>;
  address?: Address;
  at?: [number, number];
  closed?: number;
  /** See Gym. */
  home?: true;
  mayHide?: true;
  /** This person added it. */
  mine?: true;
  /** Some servers do not send it, like the ones above. */
  doubts?: Doubt[];
  fresh?: string[];
}
/** One gym in the list of a country. */
export interface ListedGym {
  id: string;
  rev: number;
  name: string;
  /** Null for the ones under "zz". */
  address: Address | null;
  home?: true;
  at?: [number, number];
  /** Left out when empty, like all that follow. */
  here?: string[];
  gone?: string[];
  bars?: Bar[];
  empty?: Record<string, number>;
  ratio?: Record<string, number>;
}
/** No state: it is done. */
export interface EditResult {
  ok: boolean;
  /** Why it was refused. */
  code?: string;
  state?: 'done' | 'waits';
}
export interface SyncAnswer {
  results: Result[];
  records: ServerRec[];
  gyms: SharedGym[];
  cursor: string;
  more: boolean;
  /** The server lost its place, for example after a backup was put back. */
  resend?: boolean;
  notices: number;
  proposals: number;
}
export type ServerEdit = Omit<GymEdit, 'gym' | 'by' | 'state'> & {
  /** Missing on a hosted server. */
  by?: string;
  /** Some servers do not send it. */
  mine?: boolean;
  undone: boolean;
  state?: 'done' | 'waits' | 'dropped';
};
export interface Proposal {
  id: string;
  from: string;
  at: number;
  state: 'open' | 'accepted' | 'dismissed';
  /** machine: `items` is empty, and the changes are to `gym`. */
  kind: 'workout' | 'template' | 'machine';
  template?: string;
  name: string;
  gym: string;
  items: Planned[];
  /** The AI's own words, like `doubts`. */
  reason: string;
  changes?: MachineChange[];
  /** Exercises the gym would allow and does not now. */
  allows?: string[];
  doubts?: string;
}
export interface MachineChange {
  field: 'part' | 'empty' | 'ratio';
  /** The id of the part. */
  key: string;
  from: string | number | null;
  to: string | number;
  unsure?: true;
}
export interface Notice {
  id: number;
  at: number;
  read: boolean;
  undone: boolean;
  /** One of KINDS in coach.tsx, or a newer one this app does not know. */
  kind: string;
  who: string;
  template?: { id: string; name: string };
  before?: Template | null;
  after?: Template | null;
}
export interface Client {
  id: string;
  name: string;
  history: boolean;
  /** Some servers do not send it. */
  weight?: boolean;
  since: number;
}
/** Somebody who switched it on as well. */
export interface Friend {
  id: string;
  name: string;
  /** "2026-12-24", the latest first. */
  days: string[];
}
export interface Friends {
  /** False where the server does not offer it. */
  available?: boolean;
  sharing: boolean;
  friends: Friend[];
}
