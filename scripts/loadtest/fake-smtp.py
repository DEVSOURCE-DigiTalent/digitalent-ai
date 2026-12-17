#!/usr/bin/env python3
"""
A tiny SMTP server for measuring: it accepts every message after a fixed delay and keeps nothing.
Lets the bulk invitation import be timed with a mail server that takes as long as a real one,
without sending anything to anyone.

  python scripts/loadtest/fake-smtp.py [--port 2525] [--delay-ms 300]
Listens on 127.0.0.1 only. Stop it with Ctrl+C. Prints the number of messages accepted every 25.
"""
import argparse
import socketserver
import threading
import time

COUNT = 0
LOCK = threading.Lock()


class Handler(socketserver.StreamRequestHandler):
    def reply(self, text):
        self.wfile.write((text + "\r\n").encode())
        self.wfile.flush()

    def handle(self):
        global COUNT
        self.reply("220 fake-smtp ready")
        in_data = False
        for raw in self.rfile:
            line = raw.decode("utf-8", "replace").rstrip("\r\n")
            if in_data:
                if line == ".":
                    in_data = False
                    time.sleep(self.server.delay_ms / 1000)
                    with LOCK:
                        COUNT += 1
                        if COUNT % 25 == 0:
                            print(f"accepted {COUNT} messages", flush=True)
                    self.reply("250 queued")
                continue
            verb = line.split(" ", 1)[0].upper()
            if verb in ("EHLO", "HELO"):
                self.reply("250 fake-smtp")
            elif verb in ("MAIL", "RCPT", "RSET", "NOOP"):
                self.reply("250 ok")
            elif verb == "DATA":
                in_data = True
                self.reply("354 end with <CRLF>.<CRLF>")
            elif verb == "QUIT":
                self.reply("221 bye")
                return
            else:
                self.reply("250 ok")


class Server(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=2525)
    parser.add_argument("--delay-ms", type=int, default=300)
    args = parser.parse_args()
    server = Server(("127.0.0.1", args.port), Handler)
    server.delay_ms = args.delay_ms
    print(f"fake SMTP on 127.0.0.1:{args.port}, {args.delay_ms} ms per message", flush=True)
    server.serve_forever()
