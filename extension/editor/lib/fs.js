import Gio from "gi://Gio";

/**
 * Writes bytes to a path. GIO replaces the destination through a temporary file,
 * so a failure leaves the previous file intact instead of a truncated one.
 */
export function writeBytes(path, bytes) {
  return new Promise((resolve, reject) => {
    const file = Gio.File.new_for_path(path);
    file.replace_contents_async(
      bytes,
      null,
      false,
      Gio.FileCreateFlags.REPLACE_DESTINATION,
      null,
      (f, res) => {
        try {
          f.replace_contents_finish(res);
          resolve();
        } catch (e) {
          reject(e);
        }
      },
    );
  });
}
