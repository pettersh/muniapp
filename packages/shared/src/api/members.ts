import { z } from "zod";
import { uuid } from "../lists/fields.js";

/** Body of `PUT /api/lists/:listId/owner` (data-model.md Validation "Transfer ownership body"). */
export const transferOwnershipBody = z.strictObject({ userId: uuid });
export type TransferOwnershipBody = z.infer<typeof transferOwnershipBody>;
