import type { MeResponse } from "@muni/shared";
import { useState } from "react";
import { Button } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Icon } from "./icon";
import { UserInitials } from "./user-initials";

/**
 * The user's picture, 40 px round, or their initials when there is none or it cannot be shown
 * (FR-002). Decorative: the name is always next to it.
 */
export function Avatar({ me }: { me: MeResponse }) {
  const [failed, setFailed] = useState<string | null>(null);
  // A `me` stored before feature 3b has no `picture`.
  const picture = me.picture ?? null;
  if (picture && failed !== picture) {
    return <img className="avatar" src={picture} alt="" onError={() => setFailed(picture)} />;
  }
  return <UserInitials name={me.displayName} />;
}

/**
 * The top of the home page (FR-001, research R6): picture, display name and email address, each on
 * one line, and a chevron. It opens the profile menu. It shows the stored `me`, so offline too
 * (FR-008).
 */
export function ProfileHeader({ me }: { me: MeResponse }) {
  const { t } = useTranslation();
  return (
    <Button className="profile-header" aria-label={t("home.accountMenu", { name: me.displayName })}>
      <Avatar me={me} />
      <span className="profile-text" aria-hidden="true">
        <span className="profile-name">{me.displayName}</span>
        <span className="profile-email">{me.email}</span>
      </span>
      <Icon name="chevronDown" />
    </Button>
  );
}
