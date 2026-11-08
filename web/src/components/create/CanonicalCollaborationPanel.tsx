"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as creator from "@/lib/api/services/creator";
import { searchUsers } from "@/lib/api/services/users";
import { parseApiError } from "@/lib/api/http";
import { useToast } from "@/components/ui/Toast";

export function CanonicalCollaborationPanel({
  documentId,
  role,
}: {
  documentId: string;
  role: string;
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<{
    id: string;
    label: string;
  } | null>(null);
  const [inviteRole, setInviteRole] = useState<"editor" | "viewer">("editor");
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  const client = useQueryClient();
  const collaborators = useQuery({
    queryKey: ["creator-collaborators", documentId],
    queryFn: () => creator.fetchCreatorCollaborators(documentId),
  });
  const presence = useQuery({
    queryKey: ["creator-presence", documentId],
    queryFn: () => creator.fetchCreatorPresence(documentId),
    refetchInterval: 15000,
  });
  const invitees = useQuery({
    queryKey: ["creator-invitee-search", search],
    queryFn: ({ signal }) => searchUsers(search.trim(), signal),
    enabled: role === "owner" && search.trim().length >= 2 && selected === null,
    staleTime: 15000,
  });
  const refresh = async () =>
    Promise.all([
      client.invalidateQueries({
        queryKey: ["creator-collaborators", documentId],
      }),
      client.invalidateQueries({ queryKey: ["creator-presence", documentId] }),
    ]);
  const invite = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setBusy(true);
    try {
      await creator.inviteCreatorCollaborator(
        documentId,
        selected.id,
        inviteRole,
      );
      setSelected(null);
      setSearch("");
      await refresh();
      show("Invitation created", "success");
    } catch (error) {
      show(
        parseApiError(error, "Couldn’t invite collaborator").message,
        "error",
      );
    } finally {
      setBusy(false);
    }
  };
  const displayName = (member: creator.CreatorCollaborator) =>
    member.displayName || (member.username ? `@${member.username}` : "Creator");

  return (
    <section className="mt-8 border-t border-border-subtle pt-5">
      <h2 className="text-body font-semibold">Sharing</h2>
      <p className="mt-1 text-caption text-text-secondary">
        Invite a person to edit this project or let them view it.
      </p>
      {role === "owner" ? (
        <form
          className="mt-3 flex flex-wrap gap-2"
          onSubmit={(event) => void invite(event)}
        >
          <div className="relative min-w-0 flex-1">
            <input
              value={selected?.label ?? search}
              onChange={(event) => {
                setSelected(null);
                setSearch(event.target.value);
              }}
              minLength={2}
              maxLength={120}
              aria-label="Search people to invite"
              placeholder="Search by username or name"
              className="w-full rounded-md border border-border bg-input px-3 py-2 text-body"
            />
            {!selected && (invitees.data?.length ?? 0) > 0 ? (
              <ul
                aria-label="People matching search"
                className="absolute z-10 mt-1 max-h-48 w-full overflow-auto rounded border border-border bg-surface shadow-lg"
              >
                {invitees.data?.map((person) => (
                  <li key={person.id}>
                    <button
                      type="button"
                      className="min-h-11 w-full px-3 text-left text-caption hover:bg-surface-alt"
                      onClick={() => {
                        const label = `${person.displayName || person.username} (@${person.username})`;
                        setSelected({ id: person.id, label });
                        setSearch(label);
                      }}
                    >
                      {person.displayName || `@${person.username}`} · @
                      {person.username}
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {!selected && search.trim().length >= 2 && invitees.isError ? (
              <p role="alert" className="mt-1 text-meta text-danger-text">
                People search is unavailable.{' '}
                <button type="button" className="underline" onClick={() => void invitees.refetch()}>
                  Try again
                </button>
              </p>
            ) : null}
            {!selected &&
            search.trim().length >= 2 &&
            invitees.isSuccess &&
            !invitees.isFetching &&
            (invitees.data?.length ?? 0) === 0 ? (
              <p className="mt-1 text-meta text-text-muted">No people found.</p>
            ) : null}
          </div>
          <select
            value={inviteRole}
            onChange={(event) =>
              setInviteRole(event.target.value as "editor" | "viewer")
            }
            aria-label="Collaborator access"
            className="rounded-md border border-border bg-input px-2"
          >
            <option value="editor">Can edit</option>
            <option value="viewer">Can view</option>
          </select>
          <button
            type="submit"
            disabled={busy || !selected}
            className="min-h-10 rounded-md px-3 text-caption font-semibold underline disabled:opacity-50"
          >
            {busy ? "Inviting…" : "Invite"}
          </button>
        </form>
      ) : null}
      {collaborators.isError ? (
        <p role="alert" className="mt-2 text-meta text-danger-text">
          Sharing details could not be loaded.{' '}
          <button type="button" className="underline" onClick={() => void collaborators.refetch()}>
            Try again
          </button>
        </p>
      ) : collaborators.isPending ? (
        <p className="mt-2 text-meta text-text-muted">Loading sharing details…</p>
      ) : null}
      <ul className="mt-3 divide-y divide-border-subtle">
        {(collaborators.data ?? []).map((member) => (
          <li
            key={member.userId}
            className="flex items-center gap-2 py-2 text-caption"
          >
            <span className="min-w-0 flex-1">
              {displayName(member)} · {member.role} · {member.state}
            </span>
            {member.role !== "owner" && role === "owner" ? (
              <>
                {member.state === "active" ? (
                  <select
                    aria-label={`Access for ${displayName(member)}`}
                    value={member.role}
                    onChange={(event) =>
                      void creator
                        .setCreatorCollaboratorRole(
                          documentId,
                          member.userId,
                          event.target.value as "editor" | "viewer",
                        )
                        .then(refresh)
                        .catch((error: unknown) =>
                          show(
                            parseApiError(error, "Couldn’t change access")
                              .message,
                            "error",
                          ),
                        )
                    }
                  >
                    <option value="editor">Can edit</option>
                    <option value="viewer">Can view</option>
                  </select>
                ) : null}
                <button
                  type="button"
                  className="text-danger-text underline"
                  onClick={() =>
                    void creator
                      .removeCreatorCollaborator(documentId, member.userId)
                      .then(refresh)
                      .catch((error: unknown) =>
                        show(
                          parseApiError(error, "Couldn’t remove collaborator")
                            .message,
                          "error",
                        ),
                      )
                  }
                >
                  Remove
                </button>
              </>
            ) : null}
          </li>
        ))}
      </ul>
      {presence.isPending ? (
        <p className="mt-2 text-meta text-text-muted">Loading active collaborators…</p>
      ) : presence.isError ? (
        <p className="mt-2 text-meta text-text-muted">
          Presence is temporarily unavailable.
        </p>
      ) : (
        <p className="mt-2 text-meta text-text-muted">
          Editing now:{" "}
          {(presence.data ?? [])
            .map((entry) => {
              const member = collaborators.data?.find(
                (candidate) => candidate.userId === entry.userId,
              );
              return member
                ? `${displayName(member)} (${entry.activity})`
                : `Collaborator (${entry.activity})`;
            })
            .join(", ") || "No collaborators active"}
        </p>
      )}
    </section>
  );
}
