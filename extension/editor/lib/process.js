import Gio from "gi://Gio";

/** Runs a program without a shell and resolves with its exit status and output. */
export function runProcess(argv) {
  return new Promise((resolve, reject) => {
    let proc;
    try {
      proc = Gio.Subprocess.new(argv, Gio.SubprocessFlags.STDOUT_PIPE | Gio.SubprocessFlags.STDERR_PIPE);
    } catch (e) {
      reject(e);
      return;
    }
    proc.communicate_utf8_async(null, null, (p, res) => {
      try {
        const [, stdout, stderr] = p.communicate_utf8_finish(res);
        resolve({ ok: p.get_successful(), status: p.get_exit_status(), stdout: stdout ?? "", stderr: stderr ?? "" });
      } catch (e) {
        reject(e);
      }
    });
  });
}
