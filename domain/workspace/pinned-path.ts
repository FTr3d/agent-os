import { constants, promises as fs } from "node:fs";
import type { FileHandle } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";
import { ApiError } from "./files.js";

const directoryFlags =
  constants.O_RDONLY |
  (constants.O_DIRECTORY ?? 0) |
  (constants.O_NOFOLLOW ?? 0);

function directoryPath(handle: FileHandle, expected: string) {
  // Linux resolves child names relative to the open directory even when
  // another process renames it. Other hosts retain canonical path checks.
  return process.platform === "linux" ? `/proc/self/fd/${handle.fd}` : expected;
}

async function pinDirectory(
  directory: string,
  create: boolean,
): Promise<FileHandle> {
  let handle: FileHandle;
  try {
    handle = await fs.open(directory, directoryFlags);
  } catch (error) {
    if (
      !create ||
      (error as NodeJS.ErrnoException).code !== "ENOENT" ||
      dirname(directory) === directory
    )
      throw error;
    const parent = await pinDirectory(dirname(directory), true);
    try {
      const child = join(
        directoryPath(parent, dirname(directory)),
        basename(directory),
      );
      try {
        await fs.mkdir(child);
      } catch (cause) {
        if ((cause as NodeJS.ErrnoException).code !== "EEXIST") throw cause;
      }
      handle = await fs.open(child, directoryFlags);
    } finally {
      await parent.close();
    }
  }
  try {
    if ((await fs.realpath(directoryPath(handle, directory))) !== directory)
      throw new ApiError(400, "Directory changed or contains a symlink");
    return handle;
  } catch (error) {
    await handle.close();
    throw error;
  }
}

/** Only accepts a previously authorized absolute file path. Keep the handle
 * alive through publication, cleanup and directory sync. */
export async function pinParent(absolute: string, create = false) {
  if (
    !isAbsolute(absolute) ||
    resolve(absolute) !== absolute ||
    !basename(absolute)
  )
    throw new ApiError(400, "Invalid destination path");
  const directory = dirname(absolute);
  const handle = await pinDirectory(directory, create);
  const path = join(directoryPath(handle, directory), basename(absolute));
  return { path, handle };
}

export async function withParent<T>(
  absolute: string,
  operation: (path: string, directory: FileHandle) => Promise<T>,
  create = false,
) {
  const { path, handle } = await pinParent(absolute, create);
  try {
    return await operation(path, handle);
  } finally {
    await handle.close();
  }
}
