import { describe, expect, it, vi } from "vitest";

// Conta nova: o documento não existe. O app precisa ser avisado (null) para
// liberar gravação e sincronização — antes ficava esperando para sempre.
describe("watchRemote · conta nova", () => {
  it("avisa com null quando não há documento", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_FIREBASE_API_KEY", "k");
    vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "p");
    let listener;
    vi.doMock("firebase/app", () => ({ getApps: () => [{}], initializeApp: () => ({}) }));
    vi.doMock("firebase/firestore", () => ({
      getFirestore: () => ({}),
      initializeFirestore: () => ({}),
      doc: () => ({}),
      onSnapshot: (_ref, next) => {
        listener = next;
        return () => {};
      },
      setDoc: async () => {},
      getDoc: async () => ({ exists: () => false }),
      serverTimestamp: () => 0,
      persistentLocalCache: () => ({}),
      persistentMultipleTabManager: () => ({}),
    }));
    const { watchRemote } = await import("../persistence.js");
    const onState = vi.fn();
    watchRemote("uid-1", onState, () => {});
    await vi.waitFor(() => expect(listener).toBeTypeOf("function"));
    listener({ exists: () => false });
    expect(onState).toHaveBeenCalledWith(null, 0);
    vi.unstubAllEnvs();
    vi.doUnmock("firebase/app");
    vi.doUnmock("firebase/firestore");
  });
});
