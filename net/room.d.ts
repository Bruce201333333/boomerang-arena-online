export {};

type RoomRole = 'host' | 'guest' | null;
type GameMessage = 'config' | 'start' | 'state' | 'end' | 'ready' | 'input';
interface Membership {
  readonly role: RoomRole;
  readonly code: string;
  readonly paired: boolean;
}

interface ArenaConnection extends Membership, EventTarget {
  readonly inviteUrl?: string;
  readonly members?: { id: string; name: string }[];
  readonly title?: string;
  locked?: boolean;
  create(name?: string, title?: string): Promise<string>;
  join(code: string, name?: string): Promise<string>;
  leave(): void;
  send(type: GameMessage, payload?: unknown, target?: string): boolean;
  addEventListener(type: 'change', listener: (event: CustomEvent<Membership>) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: 'disconnect', listener: (event: CustomEvent<string>) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener<T>(type: GameMessage, listener: (event: CustomEvent<T>) => void, options?: boolean | AddEventListenerOptions): void;
  addEventListener(type: string, listener: EventListenerOrEventListenerObject | null, options?: boolean | AddEventListenerOptions): void;
}

declare global {
  interface Window { ArenaRoom: ArenaConnection }
}
