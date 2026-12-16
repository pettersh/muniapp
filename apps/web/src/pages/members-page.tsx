import type { InvitationEntry, ListRow, MembershipRow } from "@muni/shared";
import { useCallback, useEffect, useState } from "react";
import { Button, Dialog, Heading, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useParams } from "react-router";
import { useOffline } from "../api";
import { announce } from "../components/announcer";
import { Icon } from "../components/icon";
import { Page } from "../components/page";
import { PersonName, usePersonName } from "../components/person-name";
import { listColorStyle } from "../lists/color-style";
import { useSession } from "../session";
import { listLeft, storeMessages } from "../store/events";
import { useList, useMembers } from "../store/queries";
import {
  createInvitation,
  leaveList,
  listInvitations,
  removeMember,
  revokeInvitation,
  transferOwnership,
  type Failure,
} from "../store/sharing";
import { ListNotFound } from "./list-page";

/** "Invite with link": the device's share menu where there is one, otherwise the clipboard. */
async function shareLink(text: string, url: string): Promise<"shared" | "copied" | "failed"> {
  if (typeof navigator.share === "function") {
    try {
      await navigator.share({ text, url });
      return "shared";
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return "shared";
      // Fall back to the clipboard below.
    }
  }
  try {
    await navigator.clipboard.writeText(`${text} ${url}`);
    return "copied";
  } catch {
    return "failed";
  }
}

type Confirm =
  | { kind: "waiting"; invitationId: string; name: string }
  | { kind: "remove"; userId: string; name: string }
  | { kind: "makeOwner"; userId: string; name: string }
  | { kind: "leave" };

/**
 * The members of a list (SH-05, research R11): everyone, owner first, with initials, name and role.
 * The owner also invites with a link, sees and revokes the invitations that still work, removes
 * editors and makes another member owner. An editor can leave. Everything that changes who may
 * see the list needs a connection (rule 11).
 */
export function MembersPage() {
  const { listId } = useParams();
  const list = useList(listId);
  if (list === undefined) return null;
  // The user left, or was removed and the sync said so: back to the lists (rules 10 and 11).
  if (list === null)
    return listId && listLeft(listId) ? <Navigate to="/" replace /> : <ListNotFound />;
  return <MembersView list={list} />;
}

function MembersView({ list }: { list: ListRow }) {
  const { t, i18n } = useTranslation();
  const { me } = useSession();
  const navigate = useNavigate();
  const offline = useOffline();
  const members = useMembers(list.id);
  const own = members?.find((m) => m.userId === me?.id);
  const isOwner = own?.role === "owner";
  const [invitations, setInvitations] = useState<InvitationEntry[] | "offline" | null>(null);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const say = (failure: Failure) =>
    setProblem(
      t(
        failure === "offline"
          ? "members.needsConnection"
          : failure === "notSynced"
            ? "members.notSynced"
            : "members.inviteFailed",
      ),
    );

  const loadInvitations = useCallback(async () => {
    const result = await listInvitations(list.id);
    if (result.ok) setInvitations(result.value);
    else setInvitations(result.reason === "offline" ? "offline" : []);
  }, [list.id]);

  useEffect(() => {
    if (isOwner) void loadInvitations();
  }, [isOwner, loadInvitations, offline]);

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "short" }).format(ms);

  const invite = async () => {
    setProblem(null);
    setBusy(true);
    const result = await createInvitation(list.id);
    setBusy(false);
    if (!result.ok) {
      say(result.reason);
      return;
    }
    const url = `${window.location.origin}/invite#${result.value.token}`;
    // The text says that a person new to Muni is approved first (feature 7b FR-002).
    const outcome = await shareLink(
      `${t("members.shareText", { name: list.name })} ${t("shareText.newPeople")}`,
      url,
    );
    if (outcome === "copied") storeMessages.emit({ kind: "info", text: t("members.linkCopied") });
    if (outcome === "failed") storeMessages.emit({ kind: "info", text: t("members.shareFailed") });
    void loadInvitations();
  };

  const revoke = async (invitation: InvitationEntry) => {
    setProblem(null);
    const result = await revokeInvitation(list.id, invitation.id);
    if (!result.ok) {
      say(result.reason);
      return;
    }
    announce(t("members.revoked"));
    void loadInvitations();
  };

  const confirmed = async () => {
    if (!confirm) return;
    const action = confirm;
    setConfirm(null);
    setProblem(null);
    setBusy(true);
    if (action.kind === "waiting") {
      // Revoking an invitation with an open request withdraws the request too (FR-007).
      const result = await revokeInvitation(list.id, action.invitationId);
      setBusy(false);
      if (!result.ok) return say(result.reason);
      announce(t("members.waiting.withdrawn"));
      void loadInvitations();
    } else if (action.kind === "remove") {
      const result = await removeMember(list.id, action.userId);
      setBusy(false);
      if (!result.ok) return say(result.reason);
      announce(t("members.removed", { name: action.name }));
    } else if (action.kind === "makeOwner") {
      const result = await transferOwnership(list.id, action.userId);
      setBusy(false);
      if (!result.ok) return say(result.reason);
      announce(t("members.madeOwner", { name: action.name }));
    } else {
      const result = await leaveList(list.id);
      setBusy(false);
      if (!result.ok) return say(result.reason);
      announce(t("members.left", { list: list.name }));
      void navigate("/", { replace: true });
    }
  };

  const others = (members ?? []).filter((m) => m.userId !== me?.id);

  return (
    <Page
      title={t("members.title")}
      heading={t("members.heading", { name: list.name })}
      className="page-list"
      style={listColorStyle(list.color)}
      back={`/lists/${list.id}`}
    >
      <p role="alert" className="message message-error">
        {problem}
      </p>

      <section aria-labelledby="members-heading">
        <h2 id="members-heading" className="visually-hidden">
          {t("members.list")}
        </h2>
        <ul className="members">
          {(members ?? []).map((member) => (
            <MemberRow
              key={member.userId}
              member={member}
              isMe={member.userId === me?.id}
              canManage={isOwner && member.userId !== me?.id}
              busy={busy}
              onRemove={(name) => setConfirm({ kind: "remove", userId: member.userId, name })}
              onMakeOwner={(name) => setConfirm({ kind: "makeOwner", userId: member.userId, name })}
            />
          ))}
        </ul>
      </section>

      {isOwner ? (
        <section className="card" aria-labelledby="invite-heading">
          <h2 id="invite-heading" className="section-heading">
            <Icon name="personAdd" />
            {t("members.invite")}
          </h2>
          <p className="muted">{t("members.inviteHint")}</p>
          <p className="muted invite-only-note">{t("inviteOnly.approvalNeeded")}</p>
          <Button className="button" onPress={() => void invite()} isPending={busy}>
            {t("members.invite")}
          </Button>
          <h3 id="invitations-heading">{t("members.invitations")}</h3>
          {invitations === "offline" ? (
            <p className="muted">{t("members.invitationsOffline")}</p>
          ) : invitations && invitations.length === 0 ? (
            <p className="muted">{t("members.invitationsNone")}</p>
          ) : invitations ? (
            <ul className="invitations" aria-labelledby="invitations-heading">
              {invitations.map((invitation) =>
                invitation.state === "waiting" ? (
                  <li key={invitation.id} className="invitation-row">
                    {/* The name is as the person gave it at sign-in: plain text, never a link. */}
                    <span>
                      {t("members.waiting.entry", { name: invitation.requesterName ?? "" })}
                    </span>
                    <Button
                      className="button button-secondary"
                      aria-label={t("members.waiting.revokeLabel", {
                        name: invitation.requesterName ?? "",
                      })}
                      onPress={() =>
                        setConfirm({
                          kind: "waiting",
                          invitationId: invitation.id,
                          name: invitation.requesterName ?? "",
                        })
                      }
                    >
                      {t("members.revoke")}
                    </Button>
                  </li>
                ) : (
                  <li key={invitation.id} className="invitation-row">
                    <span>
                      {t("members.invitationDates", {
                        created: formatDate(invitation.createdAt),
                        expires: formatDate(invitation.expiresAt),
                      })}
                    </span>
                    <Button
                      className="button button-secondary"
                      aria-label={t("members.revokeLabel", {
                        created: formatDate(invitation.createdAt),
                      })}
                      onPress={() => void revoke(invitation)}
                    >
                      {t("members.revoke")}
                    </Button>
                  </li>
                ),
              )}
            </ul>
          ) : null}
        </section>
      ) : null}

      {own?.role === "editor" ? (
        <Button className="row-button" onPress={() => setConfirm({ kind: "leave" })}>
          <Icon name="signOut" />
          {t("members.leave")}
        </Button>
      ) : null}
      {isOwner && others.length > 0 ? <p className="muted">{t("members.ownerLeave")}</p> : null}

      <Modal
        className="modal"
        isDismissable
        isOpen={confirm !== null}
        onOpenChange={(open) => !open && setConfirm(null)}
      >
        <Dialog role="alertdialog" className="dialog">
          {confirm ? (
            <>
              <Heading slot="title">
                {confirm.kind === "leave"
                  ? t("members.leave.confirmTitle", { list: list.name })
                  : t(`members.${confirm.kind}.confirmTitle`, { name: confirm.name })}
              </Heading>
              <p>
                {confirm.kind === "leave"
                  ? t("members.leave.confirmBody")
                  : t(`members.${confirm.kind}.confirmBody`, {
                      name: confirm.name,
                      list: list.name,
                    })}
              </p>
              <div className="actions">
                <Button className="button button-secondary" onPress={() => setConfirm(null)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  className={confirm.kind === "makeOwner" ? "button" : "button button-danger"}
                  onPress={() => void confirmed()}
                >
                  {t(`members.${confirm.kind}.confirm`)}
                </Button>
              </div>
            </>
          ) : null}
        </Dialog>
      </Modal>
    </Page>
  );
}

function MemberRow({
  member,
  isMe,
  canManage,
  busy,
  onRemove,
  onMakeOwner,
}: {
  member: MembershipRow;
  isMe: boolean;
  canManage: boolean;
  busy: boolean;
  onRemove: (name: string) => void;
  onMakeOwner: (name: string) => void;
}) {
  const { t } = useTranslation();
  const name = usePersonName(member.userId) ?? "";
  return (
    <li className="member-row">
      <PersonName id={member.userId} withInitials />
      {isMe ? <span className="muted">{t("members.you")}</span> : null}
      <span className="member-role muted">{t(`members.role.${member.role}`)}</span>
      {canManage && member.role === "editor" ? (
        <span className="member-actions">
          <Button
            className="button button-secondary"
            aria-label={t("members.makeOwnerLabel", { name })}
            isDisabled={busy}
            onPress={() => onMakeOwner(name)}
          >
            {t("members.makeOwner")}
          </Button>
          <Button
            className="button button-secondary"
            aria-label={t("members.removeLabel", { name })}
            isDisabled={busy}
            onPress={() => onRemove(name)}
          >
            {t("members.remove")}
          </Button>
        </span>
      ) : null}
    </li>
  );
}
