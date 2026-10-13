# Active quality contract: CreatorStudio and CreatorDraftList

Status: IMPLEMENTED — NATIVE DEVICE VALIDATION PENDING. This is one persistence/recovery slice inside the broader editor mission.

| Contract item | Evidence / acceptance |
|---|---|
| Canonical paths | CreatorStudioShell → Look/Poster composer → CreatorContext → useAutosave → CreatorDraftService → ProjectStore/AssetRegistry/CrashJournal |
| Local data | Real editable document and owned media; no synthetic success state |
| Server dependencies | None for local draft persistence; publication/media APIs remain separate unverified acceptance paths |
| Reference | Snapchat camera/Memories/import observation; Expo persistent-files contract |
| Populated | Persist and reopen layers, geometry and media references |
| Saving | Await actual storage; serialize competing saves and drain newer edits |
| Failure | Reject Save & Close; retain dirty state; visible Retry; journal stays pending |
| Missing/corrupt | Show load failure; restore prior valid checkpoint where available |
| Background/exit | Flush live edits; remove AppState listener and debounce timer |
| Undo/redo | Restored content becomes dirty when different from confirmed saved revision |
| Accessibility | State announcement; retry role/label/hint; 44pt practical target |
| Regression | draftPersistence.test.ts, useAutosave.test.ts and existing creator suites |
| Native | Save/reopen/cache removal/error layout/large text/Back/recovery replay still required |
| Performance | Reuse owned files on subsequent saves; native copy latency/memory not measured |
| iOS | NOT VERIFIED |

No controls, route destinations, published-content capability or licensed assets were removed. The redundant Look-only autosave timer was removed after persistence was consolidated at the owner layer.
