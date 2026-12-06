interface FakeMmkvRecord {
  id: string;
  encryptionKey?: string;
  encryptionType?: string;
  map: Map<string, string | number | boolean>;
}

function loadIsolatedStorage(options?: {
  existingEncryptionKey?: string | null;
  randomBytes?: Uint8Array;
  failDraftsStore?: boolean;
}) {
  const secureMap = new Map<string, string>();
  if (options?.existingEncryptionKey) {
    secureMap.set("mmkv_encryption_key", options.existingEncryptionKey);
  }
  const setItemCalls: Array<{
    key: string;
    value: string;
    opts: unknown;
  }> = [];
  const createdStores: FakeMmkvRecord[] = [];

  let storage!: typeof import("@/src/lib/storage");
  jest.isolateModules(() => {
    const secureStore =
      require("expo-secure-store") as typeof import("expo-secure-store");
    (secureStore.getItemAsync as jest.Mock).mockImplementation(
      async (key: string) => secureMap.get(key) ?? null,
    );
    (secureStore.setItemAsync as jest.Mock).mockImplementation(
      async (key: string, value: string, opts: unknown) => {
        setItemCalls.push({ key, value, opts });
        secureMap.set(key, value);
      },
    );
    (secureStore.deleteItemAsync as jest.Mock).mockImplementation(
      async (key: string) => {
        secureMap.delete(key);
      },
    );

    const crypto = require("expo-crypto") as typeof import("expo-crypto");
    (crypto.getRandomBytes as jest.Mock).mockImplementation(
      (n: number) =>
        options?.randomBytes ??
        Uint8Array.from({ length: n }, (_, idx) => (idx + 1) * 16),
    );

    const mmkv =
      require("react-native-mmkv") as typeof import("react-native-mmkv");
    (mmkv.createMMKV as jest.Mock).mockImplementation(
      (cfg: {
        id: string;
        encryptionKey?: string;
        encryptionType?: string;
      }) => {
        if (options?.failDraftsStore && cfg.id === "draftsStore") {
          throw new Error("Simulated MMKV open failure");
        }
        const map = new Map<string, string | number | boolean>();
        createdStores.push({
          id: cfg.id,
          encryptionKey: cfg.encryptionKey,
          encryptionType: cfg.encryptionType,
          map,
        });
        return {
          getString: (k: string) => {
            const v = map.get(k);
            return typeof v === "string" ? v : undefined;
          },
          getNumber: (k: string) => {
            const v = map.get(k);
            return typeof v === "number" ? v : undefined;
          },
          getBoolean: (k: string) => {
            const v = map.get(k);
            return typeof v === "boolean" ? v : undefined;
          },
          set: (k: string, v: string | number | boolean) => map.set(k, v),
          remove: (k: string) => map.delete(k),
          clearAll: () => map.clear(),
          contains: (k: string) => map.has(k),
          getAllKeys: () => Array.from(map.keys()),
        };
      },
    );

    storage =
      require("@/src/lib/storage") as typeof import("@/src/lib/storage");
  });

  return { storage, secureMap, setItemCalls, createdStores };
}

describe("storage encryption, initialization, and corruption recovery", () => {
  test("generates and persists a 128-bit hex AES key on first init and configures AES-128 MMKV stores", async () => {
    const bytes = Uint8Array.from([
      0x00, 0x0a, 0x1b, 0x2c, 0x3d, 0x4e, 0x5f, 0x60, 0x71, 0x82, 0x93, 0xa4,
      0xb5, 0xc6, 0xd7, 0xff,
    ]);
    const { storage, setItemCalls, createdStores } = loadIsolatedStorage({
      existingEncryptionKey: null,
      randomBytes: bytes,
    });

    await storage.initStorage();

    const expectedHex = "000a1b2c3d4e5f60718293a4b5c6d7ff";
    expect(setItemCalls).toHaveLength(1);
    expect(setItemCalls[0].key).toBe("mmkv_encryption_key");
    expect(setItemCalls[0].value).toBe(expectedHex);
    expect(setItemCalls[0].opts).toEqual({
      keychainAccessible: 0,
    });

    expect(createdStores.map((s) => s.id).sort()).toEqual([
      "courseCache",
      "draftsStore",
      "settings",
    ]);
    for (const store of createdStores) {
      expect(store.encryptionKey).toBe(expectedHex);
      expect(store.encryptionType).toBe("AES-128");
    }

    // Calling initStorage a second time is idempotent
    await storage.initStorage();
    expect(createdStores).toHaveLength(3);
  });

  test("reuses an existing SecureStore encryption key and survives draftsStore init failure", async () => {
    const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { storage, setItemCalls, createdStores } = loadIsolatedStorage({
        existingEncryptionKey: "deadbeef00112233445566778899aabb",
        failDraftsStore: true,
      });

      await storage.initStorage();

      expect(setItemCalls).toHaveLength(0);
      expect(createdStores.map((s) => s.id).sort()).toEqual([
        "courseCache",
        "settings",
      ]);
      expect(() => storage.getDraftsStore()).toThrow(/draftsStore/);
    } finally {
      errorSpy.mockRestore();
    }
  });

  test("recovers from corrupted JSON and invalid schemas in courseCache by purging bad keys", async () => {
    const { storage, createdStores } = loadIsolatedStorage({
      existingEncryptionKey: "00112233445566778899aabbccddeeff",
    });
    await storage.initStorage();

    const courseStore = createdStores.find((s) => s.id === "courseCache");
    expect(courseStore).toBeDefined();

    // 1. Malformed JSON for courses -> returns null and deletes bad key
    courseStore?.map.set("courses", "{not-valid-json");
    expect(storage.getCachedCourses()).toBeNull();
    expect(courseStore?.map.has("courses")).toBe(false);

    // 2. Valid JSON failing Effect Schema decode -> returns null and deletes bad key
    const { storage: storage2, createdStores: stores2 } = loadIsolatedStorage({
      existingEncryptionKey: "00112233445566778899aabbccddeeff",
    });
    await storage2.initStorage();
    const courseStore2 = stores2.find((s) => s.id === "courseCache");
    courseStore2?.map.set(
      "courses",
      JSON.stringify([{ id: "not-a-number", bad: true }]),
    );
    expect(storage2.getCachedCourses()).toBeNull();
    expect(courseStore2?.map.has("courses")).toBe(false);

    // 3. Corrupted course_roles JSON -> purged and returns null
    courseStore2?.map.set("course_roles", "{bad-json");
    expect(storage2.getCachedCourseRole(101)).toBeNull();
    expect(courseStore2?.map.has("course_roles")).toBe(false);

    // 4. Partially invalid role map filters out unknown roles while keeping valid ones
    const { storage: storage3, createdStores: stores3 } = loadIsolatedStorage({
      existingEncryptionKey: "00112233445566778899aabbccddeeff",
    });
    await storage3.initStorage();
    const courseStore3 = stores3.find((s) => s.id === "courseCache");
    courseStore3?.map.set(
      "course_roles",
      JSON.stringify({ 101: "staff", 202: "superhacker", 303: 42 }),
    );
    expect(storage3.getCachedCourseRole(101)).toBe("staff");
    expect(storage3.getCachedCourseRole(202)).toBeNull();
    expect(storage3.getCachedCourseRole(303)).toBeNull();
  });

  test("falls back to safe defaults for corrupted theme/notification preferences and wipes user profile keys cleanly", async () => {
    const { storage, createdStores } = loadIsolatedStorage({
      existingEncryptionKey: "00112233445566778899aabbccddeeff",
    });
    await storage.initStorage();

    const settingsStore = createdStores.find((s) => s.id === "settings");
    settingsStore?.map.set("ui.theme", "ultraviolet");
    settingsStore?.map.set("notifications.frequency", "every_second");
    expect(storage.getThemePreference()).toBe("system");
    expect(storage.getNotificationSettings()).toEqual({
      enabled: true,
      frequency: "hourly",
      sleepHoursEnabled: true,
      sleepHoursStart: 23,
      sleepHoursEnd: 6,
    });

    storage.setCurrentUser({
      id: 77,
      name: "Alice",
      email: "alice@example.edu",
      avatar: "https://example.edu/a.png",
    });
    expect(storage.getCurrentUserSummary()).toEqual({
      id: 77,
      name: "Alice",
      avatar: "https://example.edu/a.png",
    });

    storage.clearUserProfile();
    expect(storage.getCurrentUserId()).toBeNull();
    expect(storage.getCurrentUserSummary()).toBeNull();
    expect(settingsStore?.map.has("user.email")).toBe(false);
  });
});
