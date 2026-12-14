import { profilePicture, profilePictureMaxLength } from "@muni/shared";

const prefix = /^data:image\/[a-z0-9.+-]+;base64,\s*/i;

/**
 * The picture Better Auth fetched from Microsoft Graph, as Muni keeps it, or null (ADR-025,
 * feature 3b research R3). Better Auth labels every picture JPEG and puts a space after the comma;
 * the type is taken from the image's own first bytes instead, and only a JPEG or PNG of at most
 * 64 KB is kept. Anything else, or nothing, gives null, so the user sees initials.
 */
export function pictureFrom(value: unknown): string | null {
  if (typeof value !== "string" || value.length > profilePictureMaxLength + 64) return null;
  const match = prefix.exec(value);
  if (!match) return null;
  const data = value.slice(match[0].length).trim();
  const bytes = Buffer.from(data.slice(0, 16), "base64");
  const type = isJpeg(bytes) ? "jpeg" : isPng(bytes) ? "png" : null;
  if (!type) return null;
  const picture = `data:image/${type};base64,${data}`;
  return profilePicture.safeParse(picture).success ? picture : null;
}

function isJpeg(bytes: Buffer): boolean {
  return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

function isPng(bytes: Buffer): boolean {
  return [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte);
}
