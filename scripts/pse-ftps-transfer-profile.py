#!/usr/bin/env python3
"""PSE one-shot bounded FTPS throughput comparison; NO BUILD, NO DEPLOY.

Tests two encrypted clients with the same synthetic 2 MiB payload.
No production ZIP mutation, no credentials/host printed; verify cleanup.
"""
import ftplib
import io
import os
import re
import socket
import ssl
import subprocess
import tempfile
import time
from collections import defaultdict
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

class TunableTLS(ftplib.FTP_TLS):
    """Probe-only data socket hint; control TLS and PROT P are unchanged."""

    send_buffer_hint = 0
    negotiated_send_buffer = None

    def ntransfercmd(self, cmd, rest=None):
        conn, estimated_size = super().ntransfercmd(cmd, rest)
        try:
            if self.send_buffer_hint:
                conn.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, self.send_buffer_hint)
            self.negotiated_send_buffer = conn.getsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF)
            return conn, estimated_size
        except Exception:
            conn.close()
            raise


    def storbinary(self, cmd, fp, blocksize=8192, callback=None, rest=None):
        """Observe the existing stdlib TLS STOR path without changing its framing.

        Python ftplib calls callback AFTER each data-socket sendall(). The final
        voidresp() is instrumented separately; remaining post-block time
        includes TLS close_notify / unwrap. Never log filenames or credentials.
        """
        if not cmd.startswith("STOR "):
            return super().storbinary(cmd, fp, blocksize=blocksize,
                                      callback=callback, rest=rest)
        begin = time.monotonic()
        previous = begin
        first_done = None
        last_done = None
        chunks = 0
        nbytes = 0
        worst_block_s = 0.0
        self._pse_stor_ack_s = None
        self._pse_stor_active = True
        response_code = "NO_226"

        def progress(block):
            nonlocal previous, first_done, last_done, chunks, nbytes, worst_block_s
            now = time.monotonic()
            worst_block_s = max(worst_block_s, now - previous)
            if first_done is None:
                first_done = now
            last_done = now
            previous = now
            chunks += 1
            nbytes += len(block)
            if callback is not None:
                callback(block)

        try:
            answer = super().storbinary(cmd, fp, blocksize=blocksize,
                                        callback=progress, rest=rest)
            response_code = answer[:3] if isinstance(answer, str) else "UNKNOWN"
            return answer
        finally:
            finish = time.monotonic()
            self._pse_stor_active = False
            after_last_s = max(0.0, finish - last_done) if last_done else 0.0
            ack_s = self._pse_stor_ack_s
            # Includes any TLS shutdown after the final sendall callback;
            # not necessarily a server processing delay.
            tls_shutdown_s = max(0.0, after_last_s - ack_s) if ack_s is not None else 0.0
            print(
                "PSE_FTPS_STOR_TRACE"
                " bytes=%d blocks=%d blocksize=%d"
                " first_block_ms=%.1f slowest_block_ms=%.1f"
                " send_window_ms=%.1f after_last_block_ms=%.1f"
                " control_reply_ms=%s tls_shutdown_est_ms=%s"
                " stor_total_ms=%.1f response=%s" %
                (
                    nbytes, chunks, blocksize,
                    (first_done - begin) * 1000 if first_done else 0.0,
                    worst_block_s * 1000,
                    (last_done - begin) * 1000 if last_done else 0.0,
                    after_last_s * 1000,
                    "%.1f" % (ack_s * 1000) if ack_s is not None else "NA",
                    "%.1f" % (tls_shutdown_s * 1000) if ack_s is not None else "NA",
                    (finish - begin) * 1000,
                    response_code,
                ), flush=True,
            )

    def voidresp(self):
        # FTP_TLS.storbinary() calls voidresp only after data-socket TLS
        # shutdown. Capture the wait for FTP control channel completion (226).
        start = time.monotonic()
        try:
            return super().voidresp()
        finally:
            if getattr(self, "_pse_stor_active", False):
                self._pse_stor_ack_s = time.monotonic() - start


def get_origin(env_file, name):
    found = []
    for line in env_file.splitlines():
        match = re.fullmatch(r"\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*", line)
        if match and match.group(1) == name:
            found.append(match.group(2).strip('"\''))
    if len(found) != 1:
        raise ValueError("Missing unique validated " + name)
    origin = urlsplit(found[0])
    if (origin.scheme != "https" or not origin.hostname or origin.port not in (None, 443)
            or origin.username or origin.password or origin.path not in ("", "/")
            or origin.query or origin.fragment or not re.fullmatch(r"[a-z0-9][a-z0-9.\-]+", origin.hostname)):
        raise ValueError("Invalid frontend origin")
    return origin.hostname

def main():
    host = get_origin(os.environ["ENV_FILE"], "WC_URL_CLIENT")
    remote_dir = "/domains/" + host + "/public_html/"
    uri = os.environ["FTP_SERVER"]
    if "://" not in uri:
        uri = "ftps://" + uri
    parsed = urlsplit(uri)
    if (parsed.scheme not in ("ftp", "ftps") or not parsed.hostname or parsed.port not in (None, 21)
            or parsed.path not in ("", "/") or parsed.username or parsed.password):
        raise ValueError("Invalid FTPS host")
    server = parsed.hostname
    username = os.environ["FTP_USERNAME"]
    password = os.environ["FTP_PASSWORD"]
    if not username or not password:
        raise ValueError("Missing FTPS credentials")
    run_id = os.environ["GITHUB_RUN_ID"]
    if not run_id.isdecimal():
        raise ValueError("Missing numeric run id")
    # A workflow or actor must explicitly authorize this temporary write probe.
    # Other runs only permit the read-only cache inventory.
    if os.environ.get("PSE_BENCHMARK_ENABLED") != "1":
        raise ValueError("One-shot FTPS benchmark authorization missing")
    names = [".pse-ftps-profile-" + run_id + "-python.tmp",
             ".pse-ftps-profile-" + run_id + "-lftp.tmp"]
    names.extend(".pse-ftps-profile-" + run_id + "-block-" + str(i) + ".tmp"
                 for i in range(4))
    ftp = TunableTLS(context=ssl.create_default_context(), timeout=35)
    try:
        begin = time.monotonic()
        ftp.connect(server, parsed.port or 21)
        ftp.auth()
        ftp.login(username, password)
        ftp.prot_p()
        ftp.set_pasv(True)
        ftp.cwd(remote_dir)
        if ftp.pwd().rstrip("/") != remote_dir.rstrip("/"):
            raise RuntimeError("FTPS root mismatch")
        ftp.voidcmd("TYPE I")
        print("FTPS_SECURE_CONNECTION_SECONDS=%.2f" % (time.monotonic() - begin), flush=True)

        # Existing immutable deployment ZIP is READ ONLY; inspect aggregate sizes only.
        try:
            remote_size = ftp.size("pse-astro.zip")
            if not remote_size or remote_size > 64 * 1024 * 1024:
                raise ValueError("Unexpected archive size")
            with tempfile.TemporaryFile() as archive:
                t0 = time.monotonic()
                ftp.retrbinary("RETR pse-astro.zip", archive.write, blocksize=256 * 1024)
                print("FTPS_READ_EXISTING_ZIP_BYTES=%d SECONDS=%.2f" %
                      (remote_size, time.monotonic() - t0), flush=True)
                archive.seek(0)
                with ZipFile(archive) as z:
                    totals = defaultdict(lambda: [0, 0, 0])
                    for entry in z.infolist():
                        if entry.is_dir():
                            continue
                        name = entry.filename
                        if name.startswith("client/images/"):
                            bucket = "client-images"
                        elif name.startswith("client/_astro/"):
                            bucket = "client-js-css"
                        elif name.startswith("server/"):
                            bucket = "server"
                        elif name.startswith("client/data/"):
                            bucket = "client-data"
                        elif name.startswith("client/"):
                            bucket = "client-other"
                        else:
                            bucket = "root-other"
                        totals[bucket][0] += entry.compress_size
                        totals[bucket][1] += entry.file_size
                        totals[bucket][2] += 1
                    for bucket, (compressed, raw, count) in sorted(totals.items()):
                        print("ZIP_GROUP %s compressed=%d raw=%d count=%d" %
                              (bucket, compressed, raw, count), flush=True)
        except ftplib.error_perm as exc:
            if not str(exc).startswith("550"):
                raise
            print("ZIP_READ_STATUS=not-present", flush=True)

        with tempfile.TemporaryDirectory() as folder:
            payload = Path(folder) / "synthetic.bin"
            # Compare actual signed production ZIP scale (~2 MiB), not a
            # 6 MiB transfer that can monopolize the hosting FTPS connection.
            amount = 2 * 1024 * 1024
            with payload.open("wb") as stream:
                for _ in range(2):
                    stream.write(os.urandom(1024 * 1024))
            try:
                t0 = time.monotonic()
                with payload.open("rb") as stream:
                    ftp.storbinary("STOR " + names[0], stream, blocksize=256 * 1024)
                secs = time.monotonic() - t0
                if ftp.size(names[0]) != amount:
                    raise RuntimeError("Python FTPS size mismatch")
                print("BENCH_PYTHON_FTPS bytes=%d seconds=%.2f mibps=%.2f" %
                      (amount, secs, amount / 1048576 / secs), flush=True)
            finally:
                try:
                    ftp.delete(names[0])
                except ftplib.error_perm:
                    pass
            # AWS-only runner scouting uses one 2-MiB STOR to avoid
            # multiplying FTPS load across several randomly assigned runners.
            # The outer finally below still verifies cleanup for all names.
            if os.environ.get("PSE_PROFILE_SHORT") == "1":
                print("PSE_FTPS_SHORT_PROFILE=PASS; synthetic 2-MiB only", flush=True)
                return
            # Interleaved A/B/B/A tests of TLS STOR write block size with
            # the exact same 2 MiB payload, certificate verification, and
            # kernel-managed socket send buffer in every trial.
            # Avoid setting SO_SNDBUF: prior live test showed large 4 MiB
            # hints were slower. The production client remains unchanged.
            block_sizes = (64 * 1024, 256 * 1024, 256 * 1024, 64 * 1024)
            ftp.send_buffer_hint = 0
            for i, block_size in enumerate(block_sizes):
                temp_name = names[i + 2]
                try:
                    start = time.monotonic()
                    with payload.open("rb") as stream:
                        ftp.storbinary("STOR " + temp_name, stream, blocksize=block_size)
                    seconds = time.monotonic() - start
                    if ftp.size(temp_name) != amount:
                        raise RuntimeError("FTPS block size trial size mismatch")
                    print("BENCH_PYTHON_BLOCK_SIZE trial=%d blocksize=%d"
                          " send_buffer=%s bytes=%d seconds=%.2f mibps=%.2f" %
                          (i + 1, block_size, ftp.negotiated_send_buffer,
                           amount, seconds, amount / 1048576 / seconds),
                          flush=True)
                finally:
                    ftp.delete(temp_name)

            cmds = """
set cmd:fail-exit yes
set net:timeout 35
set net:max-retries 1
set net:socket-buffer 4194304
set ftp:passive-mode yes
set ftp:ssl-force yes
set ftp:ssl-protect-data yes
set ssl:verify-certificate yes
cd {remote}
put {local} -o {name}
bye
""".format(remote=remote_dir, local=str(payload), name=names[1])
            try:
                start = time.monotonic()
                p = subprocess.run(["lftp", "-u", username + "," + password, "ftp://" + server],
                                   input=cmds, text=True, capture_output=True, timeout=110)
                secs = time.monotonic() - start
                if p.returncode != 0:
                    # Do NOT print lftp output in case the host echoes auth/config.
                    raise RuntimeError("LFTP upload failed, exit code " + str(p.returncode))
                if ftp.size(names[1]) != amount:
                    raise RuntimeError("LFTP FTPS size mismatch")
                print("BENCH_LFTP_BUFFER4M bytes=%d seconds=%.2f mibps=%.2f" %
                      (amount, secs, amount / 1048576 / secs), flush=True)
            finally:
                try:
                    ftp.delete(names[1])
                except ftplib.error_perm:
                    pass
    finally:
        # A process interrupted by a resumable transport failure must not
        # silently claim cleanup. Restrict removal to the unique run-ID probes.
        not_removed = []
        for name in names:
            try:
                ftp.delete(name)
            except ftplib.error_perm as exc:
                if not str(exc).startswith("550"):
                    not_removed.append(name)
            except ftplib.all_errors:
                not_removed.append(name)
            try:
                ftp.size(name)
                not_removed.append(name)
            except ftplib.error_perm as exc:
                if not str(exc).startswith("550"):
                    not_removed.append(name)
            except ftplib.all_errors:
                not_removed.append(name)
        try:
            ftp.quit()
        except ftplib.all_errors:
            ftp.close()
        if not_removed:
            raise RuntimeError("FTPS probe cleanup could not be verified")
        print("PSE_FTPS_PROBES_REMOVED=PASS count=%d" % len(names), flush=True)

if __name__ == "__main__":
    main()
