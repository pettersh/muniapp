import { listName, textProblem } from "@muni/shared";
import { useState, type FormEvent } from "react";
import {
  Button,
  Dialog,
  DialogTrigger,
  Form,
  Heading,
  Input,
  Label,
  Modal,
  TextField,
} from "react-aria-components";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { save } from "../lists/save";
import { createList } from "../store/changes";
import { Icon } from "./icon";

/**
 * "New list": a row with a plus at the bottom of the home page (feature 3b FR-007), then a name,
 * and the new list opens (L-01, FR-001, FR-006).
 */
export function NewListDialog() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>, close: () => void) => {
    event.preventDefault();
    const parsed = listName.safeParse(name);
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
    const result = await save(createList(parsed.data));
    if (!result.saved) return;
    close();
    setName("");
    setError(null);
    void navigate(`/lists/${result.value}`);
  };

  return (
    <DialogTrigger
      onOpenChange={(open) => {
        if (!open) setError(null);
      }}
    >
      <Button className="new-list-row">
        <Icon name="add" />
        {t("home.newList")}
      </Button>
      <Modal className="modal" isDismissable>
        <Dialog className="dialog">
          {({ close }) => (
            <Form
              onSubmit={(event) => void submit(event, close)}
              validationBehavior="aria"
              className="form"
            >
              <Heading slot="title">{t("newList.title")}</Heading>
              <TextField
                value={name}
                onChange={setName}
                isInvalid={error !== null}
                className="field"
                aria-describedby={error ? "new-list-error" : undefined}
                // A dialog with one field opens with the focus in it, so the name can be typed at once
                // (WAI-ARIA dialog pattern, TA-01). The rule is about focus jumping on a page load.
                // eslint-disable-next-line jsx-a11y/no-autofocus
                autoFocus
              >
                <Label>{t("newList.name")}</Label>
                <Input className="input" />
              </TextField>
              <p role="alert" id="new-list-error" className="message message-error">
                {error}
              </p>
              <div className="actions">
                <Button type="submit" className="button">
                  {t("newList.create")}
                </Button>
                <Button className="button button-secondary" onPress={close}>
                  {t("common.cancel")}
                </Button>
              </div>
            </Form>
          )}
        </Dialog>
      </Modal>
    </DialogTrigger>
  );
}
