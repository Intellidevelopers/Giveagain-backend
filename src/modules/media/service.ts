import { randomUUID } from "node:crypto";
import { mkdir, writeFile, readFile } from "node:fs/promises";
import sharp from "sharp";
import { v2 as cloud } from "cloudinary";
import { cfg, providers } from "../../config";
import { check, Row } from "../../core/contracts";
import { repository } from "../../core/repository";
export const media = repository("asset");
const mediaPath = cfg.NODE_ENV === "test" ? "var/test-media" : "var/media";
const base = "/api/v1/media/";
export async function upload(
  owner: string,
  value: string,
  privateFile: boolean,
  reader = "",
) {
  check(owner, "Please sign in", 401);
  if (value.startsWith(base)) {
    const row = await media.get(value.slice(base.length));
    check(
      !reader &&
        !row.reader &&
        row.owner === owner &&
        row.private === (privateFile ? "yes" : "no"),
    );
    return value;
  }
  check(
    value.startsWith("data:image/jpeg;base64,"),
    "Choose a JPEG photo",
    400,
  );
  const raw = Buffer.from(value.slice(23), "base64");
  check(raw.length > 0 && raw.length <= 10000000, "Invalid photo size", 400);
  const buffer = await sharp(raw, { limitInputPixels: 26000000 })
    .rotate()
    .resize({
      width: 1600,
      height: 1600,
      fit: "inside",
      withoutEnlargement: true,
    })
    .jpeg({ quality: 84 })
    .toBuffer()
    .catch(() => null);
  check(buffer, "Invalid photo", 400);
  const id = randomUUID();
  if (providers.cloudinary)
    await cloud.uploader.upload(
      "data:image/jpeg;base64," + buffer.toString("base64"),
      {
        public_id: id,
        type: privateFile ? "authenticated" : "upload",
        overwrite: false,
      },
    );
  else {
    await mkdir(mediaPath, { recursive: true });
    await writeFile(mediaPath + "/" + id + ".jpg", buffer, { mode: 0o600 });
  }
  await media.add(
    owner,
    {
      storage: providers.cloudinary ? "cloudinary" : "local",
      private: privateFile ? "yes" : "no",
      reader,
    },
    id,
  );
  return base + id;
}
export async function storePhotos(b: Row, uid: string) {
  for (const k of ["photo", "cover", "images", "image", "documents"])
    if (b[k]) {
      const values = b[k].split("|");
      check(values.length <= 6, "Too many images", 400);
      const urls: string[] = [];
      for (const v of values)
        urls.push(await upload(uid, v, k === "documents"));
      b[k] = urls.join("|");
    }
}
export async function asset(id: string, me: Row) {
  const file = await media.get(id),
    restricted = file.private === "yes";
  check(
    file.reader
      ? me.id === file.owner || me.id === file.reader
      : !restricted ||
          ["admin", "super_admin", "moderator"].includes(me.role) ||
          me.id === file.owner,
  );
  if (file.storage === "cloudinary") {
    check(providers.cloudinary, "Cloud storage unavailable", 503);
    if (file.reader) {
      const signed = cloud.utils.private_download_url(id, "jpg", {
        type: "authenticated",
        expires_at: Math.floor(Date.now() / 1000) + 60,
      });
      const response = await fetch(signed, {
        signal: AbortSignal.timeout(15000),
      });
      check(response.ok, "Photo unavailable", 502);
      return { restricted, buffer: Buffer.from(await response.arrayBuffer()) };
    }
    return {
      restricted,
      url: restricted
        ? cloud.utils.private_download_url(id, "jpg", {
            type: "authenticated",
            expires_at: Math.floor(Date.now() / 1000) + 60,
          })
        : cloud.url(id, { secure: true, format: "jpg" }),
    };
  }
  return {
    restricted,
    buffer: await readFile(mediaPath + "/" + file.id + ".jpg"),
  };
}
