import type { MeResponse } from "@muni/shared";
import { useEffect, useState } from "react";
import { Button, Dialog, DialogTrigger, Heading, Link, Modal } from "react-aria-components";
import { useTranslation } from "react-i18next";
import { Icon } from "./icon";
import { Avatar, ProfileHeader } from "./profile-header";

/** Marks the history entry pushed while a sheet is open. */
const sheetState = "muniSheet";

/**
 * Lets the device's back button close a sheet (FR-004): a history entry is pushed while it is open,
 * and going back closes it. When it closes another way, that entry is taken off again, unless a
 * link in it has already replaced the entry with the page it opened.
 */
function useBackButtonCloses(isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    window.history.pushState({ ...window.history.state, [sheetState]: true }, "");
    let popped = false;
    const onPop = () => {
      popped = true;
      close();
    };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      const state = window.history.state as Record<string, unknown> | null;
      if (!popped && state?.[sheetState]) window.history.back();
    };
  }, [isOpen, close]);
}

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
                <Link href="/admin" routerOptions={replace} className="menu-link">
                  <Icon name="personShield" />
                  {t("menu.admin")}
                </Link>
              </li>
            ) : null}
          </ul>
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}
