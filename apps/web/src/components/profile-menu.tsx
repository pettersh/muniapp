import type { MeResponse } from "@muni/shared";
import { useState } from "react";
import { Button, Dialog, DialogTrigger, Heading, Link, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useBackButtonCloses } from "./back-button-closes";
import { Icon } from "./icon";
import { Avatar, ProfileHeader } from "./profile-header";

/**
 * The profile menu (FR-003, FR-004, research R6): opened from the profile header, full screen on a
 * phone, like Microsoft To Do's account sheet. It holds the picture, name and email address, a
 * close icon, "Settings", and "Admin" for the administrator. Escape, the close icon and the back
 * button close it, and focus returns to the header.
 */
export function ProfileMenu({ me }: { me: MeResponse }) {
  const { t } = useTranslation();
  const [isOpen, setOpen] = useState(false);
  const [close] = useState(() => () => setOpen(false));
  useBackButtonCloses(isOpen, close);

  // The number of open requests to join, for the administrator (feature 7b FR-010).
  const open = me.openJoinRequests ?? 0;

  // A chosen page replaces the menu's history entry, so "back" from it goes home.
  const replace = { replace: true };

  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={setOpen}>
      <ProfileHeader me={me} />
      <Modal className="sheet-modal" isDismissable>
        <Dialog className="sheet">
          <div className="sheet-top">
            <div className="sheet-profile">
              <Avatar me={me} />
              <div className="profile-text">
                <Heading slot="title" className="sheet-name">
                  <span className="profile-name">{me.displayName}</span>
                  <Icon name="chevronUp" />
                </Heading>
                <span className="profile-email">{me.email}</span>
              </div>
            </div>
            <Button className="icon-button" aria-label={t("icons.close")} onPress={close}>
              <Icon name="dismiss" />
            </Button>
          </div>
          <hr className="sheet-divider" />
          <ul className="sheet-links">
            <li>
              <Link href="/settings" routerOptions={replace} className="menu-link">
                <Icon name="settings" />
                {t("menu.settings")}
              </Link>
            </li>
            {me.isAdmin ? (
              <li>
                <Link
                  href="/admin"
                  routerOptions={replace}
                  className="menu-link"
                  aria-label={
                    open > 0
                      ? `${t("menu.admin")}, ${t("settings.about.requests", { count: open })}`
                      : undefined
                  }
                >
                  <Icon name="personShield" />
                  {t("menu.admin")}
                  {open > 0 ? (
                    <span className="badge" aria-hidden="true">
                      {open}
                    </span>
                  ) : null}
                </Link>
              </li>
            ) : null}
            {me.isAdmin ? (
              <li>
                <Link href="/admin/usage" routerOptions={replace} className="menu-link">
                  <Icon name="dataUsage" />
                  {t("menu.usage")}
                </Link>
              </li>
            ) : null}
          </ul>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}
