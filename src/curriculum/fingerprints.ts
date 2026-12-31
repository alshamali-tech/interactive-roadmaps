/**
 * Precomputed lesson fingerprints — the bridge between the metadata catalog and
 * content-update detection.
 *
 * graph.ts builds each skeleton lesson from the catalog and registers the
 * catalog's precomputed fingerprint here. contentUpdates.lessonFingerprint
 * consults this registry FIRST, so a lesson whose markdown/widgets have not been
 * lazy-loaded yet still reports the correct fingerprint (the one a returning
 * learner already has stored). Without this, every un-hydrated lesson would hash
 * its empty content and show a false UPDATED badge.
 *
 * A registry entry stays valid for the lesson object's whole life: hydration
 * fills the object's content in place with exactly the data the fingerprint was
 * computed from, so the registered value remains correct after hydration too.
 *
 * Leaf module (no imports) so both graph.ts and contentUpdates.ts can depend on
 * it without a cycle.
 */
const registry = new WeakMap<object, string>();

export function registerFingerprint(lesson: object, fingerprint: string): void {
  registry.set(lesson, fingerprint);
}

export function registeredFingerprint(lesson: object): string | undefined {
  return registry.get(lesson);
}