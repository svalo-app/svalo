import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import type { Route } from './nav';

/** False for screens that wait below the top one. They stay in place so that scrolling and typed text survive going back. */
export const Active = createContext(true);
export const useActive = () => useContext(Active);
/** What is open beside a list, so that its row can be marked. Nothing on a phone. */
export const Beside = createContext<Route | null>(null);
/** For the row that opens this: true where it is open beside the list. */
export const useOpened = () => {
  const now = useContext(Beside);
  return (at: Route['at'], id?: string) =>
    now?.at === at && (id === undefined || ('id' in now && now.id === id) || ('ex' in now && now.ex === id)) ? 'true' : undefined;
};
