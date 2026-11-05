"use client";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import * as creator from "@/lib/api/services/creator";
import { parseApiError } from "@/lib/api/http";
import { useToast } from "@/components/ui/Toast";

export function CanonicalCredentialAsset({ assetId }: { assetId: string }) {
  const [discloseAi, setDiscloseAi] = useState(false);
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  const query = useQuery({
    queryKey: ["content-credentials", assetId],
    queryFn: () => creator.fetchContentCredentials(assetId),
  });
  const serverDisclosure =
    query.data?.some((credential) => credential.hasAiDisclosure === true) ??
    false;
  useEffect(() => {
    if (serverDisclosure) setDiscloseAi(true);
  }, [serverDisclosure]);

  const attach = async () => {
    setBusy(true);
    try {
      await creator.attachContentCredentials(
        assetId,
        {
          title: "Creator media provenance",
          actions: [
            {
              action: "c2pa.created",
              softwareAgent: "Thryftverse Web Creator",
            },
          ],
        },
        discloseAi,
      );
      await query.refetch();
      show("Content credentials attached", "success");
    } catch (error) {
      show(
        parseApiError(error, "Couldn’t attach content credentials").message,
        "error",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      className="mt-3 rounded-md border border-border-subtle p-3"
      aria-label="Media provenance"
    >
      <p className="text-caption font-medium">Media provenance</p>
      <label className="mt-2 flex items-center gap-2 text-caption">
        <input
          type="checkbox"
          checked={discloseAi}
          onChange={(event) => setDiscloseAi(event.target.checked)}
        />
        Disclose AI-assisted or generated edits
      </label>
      <button
        type="button"
        disabled={busy}
        className="mt-2 text-caption underline disabled:opacity-50"
        onClick={() => void attach()}
      >
        {busy ? "Saving…" : "Attach or update credentials"}
      </button>
      {query.isLoading ? (
        <p role="status" className="mt-2 text-meta">
          Loading provenance…
        </p>
      ) : null}
      <ul className="mt-2 space-y-2 text-meta text-text-secondary">
        {(query.data ?? []).map((credential, index) => (
          <li key={String(credential.id ?? index)}>
            <span>
              C2PA {String(credential.specVersion)} ·{" "}
              {credential.hasAiDisclosure ? "AI disclosed" : "No AI disclosure"}{" "}
              · {credential.verified ? "Verified" : "Not verified"}
            </span>
            <details className="mt-1">
              <summary className="cursor-pointer underline">
                Inspect manifest and assertions
              </summary>
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-surface-alt p-2">
                {JSON.stringify(credential.manifest ?? {}, null, 2)}
                {Array.isArray(credential.assertionTypes)
                  ? `\nAssertions: ${(credential.assertionTypes as unknown[]).map(String).join(", ")}`
                  : ""}
              </pre>
            </details>
          </li>
        ))}
      </ul>
      {query.isError ? (
        <p role="alert" className="mt-2 text-meta text-danger-text">
          Provenance could not be loaded.
        </p>
      ) : null}
    </section>
  );
}
