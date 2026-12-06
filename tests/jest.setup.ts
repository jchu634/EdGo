// Shared Jest environment setup for EdGo tests.
// Native modules that have no JS runtime implementation are given lightweight
// default stubs here; individual test files can override them with jest.mock().

(
  globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
  AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY: 0,
}));

jest.mock("expo-crypto", () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(n)),
}));

jest.mock("react-native-mmkv", () => {
  const createInMemoryMMKV = () => {
    const store = new Map<string, string | number | boolean>();
    return {
      getString: (key: string) => {
        const value = store.get(key);
        return typeof value === "string" ? value : undefined;
      },
      getNumber: (key: string) => {
        const value = store.get(key);
        return typeof value === "number" ? value : undefined;
      },
      getBoolean: (key: string) => {
        const value = store.get(key);
        return typeof value === "boolean" ? value : undefined;
      },
      set: (key: string, value: string | number | boolean) => {
        store.set(key, value);
      },
      remove: (key: string) => {
        store.delete(key);
      },
      clearAll: () => {
        store.clear();
      },
      contains: (key: string) => store.has(key),
      getAllKeys: () => Array.from(store.keys()),
    };
  };
  return {
    createMMKV: jest.fn(() => createInMemoryMMKV()),
  };
});

jest.mock("expo-sqlite", () => ({
  openDatabaseSync: jest.fn(() => ({
    execSync: jest.fn(),
  })),
}));

jest.mock("expo-drizzle-studio-plugin", () => ({
  useDrizzleStudio: jest.fn(),
}));

jest.mock("react-native-turboxml", () => ({
  parseXml: jest.fn(async () => null),
}));

jest.mock("uniwind", () => ({
  Uniwind: {
    setTheme: jest.fn(),
  },
  useUniwind: jest.fn(() => ({ theme: "light" })),
  useResolveClassNames: jest.fn(() => ({})),
}));
