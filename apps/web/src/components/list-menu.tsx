import {
  listName as listNameSchema,
  taskSorts,
  textProblem,
  type ListRow,
  type TaskSort,
} from "@muni/shared";
import { useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  Form,
  Header,
  Heading,
  Input,
  Label,
  Menu,
  MenuItem,
  MenuSection,
  MenuTrigger,
  Modal,
  Popover,
  Separator,
  TextField,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { save } from "../lists/save";
import { shareList } from "../lists/share-text";
import { deleteList, renameList, setTaskSort } from "../store/changes";
import { storeMessages } from "../store/events";
import { useMembers } from "../store/queries";
import { Icon } from "./icon";

/**
 * The list's menu (US6), opened from a "more" icon (feature 3b FR-009): the sort order (UX-05),
 * rename (L-02), share as text (UX-06), and, for the owner, delete, which always asks first
 * (FR-003). Items keep their text next to their icons, as in Microsoft To Do.
 */
export function ListMenu({
  list,
  taskSort,
  isOwner,
  shareTitles,
  onDeleting,
}: {
  list: ListRow;
  taskSort: TaskSort;
  isOwner: boolean;
  /** The incomplete tasks' titles, in the order shown. */
  shareTitles: () => string[];
  /** Called just before the list is deleted here, so the page does not take it for a deletion elsewhere. */
  onDeleting: () => void;
}) {
  const { t } = useTranslation();
  const [dialog, setDialog] = useState<"rename" | "delete" | null>(null);
  // A shared list is deleted for every member, and the confirmation says so (FR-019).
  const shared = (useMembers(list.id)?.length ?? 0) > 1;
  const [name, setName] = useState(list.name);
  const [error, setError] = useState<string | null>(null);

  const share = async () => {
    const outcome = await shareList(list.name, shareTitles());
    if (outcome === "copied") storeMessages.emit({ kind: "info", text: t("list.copied") });
    if (outcome === "failed") storeMessages.emit({ kind: "info", text: t("list.shareFailed") });
  };

  const rename = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = listNameSchema.safeParse(name);
    if (!parsed.success) {
      setError(
        t(
          textProblem(parsed.error) === "tooLong"
            ? "validation.listName.tooLong"
            : "validation.listName.empty",
        ),
      );
      return;
    }
    if ((await save(renameList(list.id, parsed.data))).saved) setDialog(null);
  };

  const remove = async () => {
    setDialog(null);
    onDeleting();
    await save(deleteList(list.id));
  };

  return (
    <>
      <MenuTrigger>
        <Button className="icon-button" aria-label={t("icons.listMenu")}>
          <Icon name="moreVertical" />
        </Button>
        <Popover className="popover" placement="bottom end">
          <Menu
            className="menu"
            onAction={(key) => {
              if (key === "rename") {
                setName(list.name);
                setError(null);
                setDialog("rename");
              }
              if (key === "share") void share();
              if (key === "delete") setDialog("delete");
            }}
          >
            <MenuSection
              selectionMode="single"
              selectedKeys={[taskSort]}
              onSelectionChange={(keys) => {
                const [key] = [...keys];
                if (key && key !== taskSort) void save(setTaskSort(list.id, key as TaskSort));
              }}
            >
              <Header className="menu-header">
                <Icon name="arrowSort" />
                {t("list.sort")}
              </Header>
              {taskSorts.map((sort) => (
                <MenuItem key={sort} id={sort} className="menu-item menu-item-check">
                  {t(`list.sort.${sort}`)}
                </MenuItem>
              ))}
            </MenuSection>
            <Separator className="menu-separator" />
            <MenuSection>
              <MenuItem id="rename" className="menu-item" textValue={t("list.rename")}>
                <Icon name="rename" />
                {t("list.rename")}
              </MenuItem>
              <MenuItem id="share" className="menu-item" textValue={t("list.share")}>
                <Icon name="share" />
                {t("list.share")}
              </MenuItem>
              {isOwner ? (
                <MenuItem
                  id="delete"
                  className="menu-item menu-item-danger"
                  textValue={t("list.delete")}
                >
                  <Icon name="delete" />
                  {t("list.delete")}
                </MenuItem>
              ) : null}
            </MenuSection>
          </Menu>
        </Popover>
      </MenuTrigger>

      <Modal
        className="modal"
        isDismissable
        isOpen={dialog === "rename"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <Dialog className="dialog">
          <Form onSubmit={(event) => void rename(event)} validationBehavior="aria" className="form">
            <Heading slot="title">{t("list.rename.title")}</Heading>
            <TextField
              value={name}
              onChange={setName}
              isInvalid={error !== null}
              className="field"
              aria-describedby={error ? "rename-error" : undefined}
              // A dialog with one field opens with the focus in it, so the name can be typed at once
              // (WAI-ARIA dialog pattern, TA-01). The rule is about focus jumping on a page load.
              // eslint-disable-next-line jsx-a11y/no-autofocus
              autoFocus
            >
              <Label>{t("newList.name")}</Label>
              <Input className="input input-underline" />
            </TextField>
            <p role="alert" id="rename-error" className="message message-error">
              {error}
            </p>
            <div className="actions">
              <Button className="button button-secondary" onPress={() => setDialog(null)}>
                {t("common.cancel")}
              </Button>
              <Button type="submit" className="button">
                {t("common.save")}
              </Button>
            </div>
          </Form>
        </Dialog>
      </Modal>

      <Modal
        className="modal"
        isDismissable
        isOpen={dialog === "delete"}
        onOpenChange={(open) => !open && setDialog(null)}
      >
        <Dialog role="alertdialog" className="dialog">
          <Heading slot="title">{t("list.delete.confirmTitle", { name: list.name })}</Heading>
          <p>{t(shared ? "list.delete.confirmBodyShared" : "list.delete.confirmBody")}</p>
          <div className="actions">
            <Button className="button button-secondary" onPress={() => setDialog(null)}>
              {t("common.cancel")}
            </Button>
            <Button className="button button-danger" onPress={() => void remove()}>
              {t("list.delete.confirm")}
            </Button>
          </div>
        </Dialog>
      </Modal>
    </>
  );
}
