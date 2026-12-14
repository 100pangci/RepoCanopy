export type Storage = {
  get(key: string): Promise<Record<string, unknown>>;
  set(value: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};
type Extension = {
  storage: { local: Storage };
  runtime: {
    id: string;
    getURL(path: string): string;
    sendMessage(msg: unknown): Promise<unknown>;
    onMessage: {
      addListener(
        fn: (
          msg: any,
          sender: any,
          reply: (value: unknown) => void,
        ) => boolean | void,
      ): void;
    };
  };
  i18n: { getMessage(key: string, substitutions?: string | string[]): string };
};
declare const chrome: Extension;
declare const browser: Extension;
export const ext: Extension = typeof browser !== "undefined" ? browser : chrome;
export const tr = (key: string, substitutions?: string | string[]) =>
  ext.i18n.getMessage(key, substitutions) || key;
