# Runs one program in a terminal (pty) for Pocket. stdin/stdout carry the terminal's bytes; fd 3 carries "cols rows" lines.
import fcntl, os, pty, select, signal, struct, sys, termios
cols, rows, cwd, cmd = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3], sys.argv[4:]
pid, fd = pty.fork()
if pid == 0:
    os.close(3)
    try: os.chdir(cwd)
    except OSError: os.chdir(os.path.expanduser('~'))
    try: os.execvp(cmd[0], cmd)
    except OSError as e: os.write(2, f'{cmd[0]}: {e.strerror}\r\n'.encode()); os._exit(127)
def size(c, r): fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack('HHHH', r, c, 0, 0))
size(cols, rows)
def hang(*_):
    try: os.kill(pid, signal.SIGHUP)
    except OSError: pass
signal.signal(signal.SIGTERM, hang)
print(pid, file=sys.stderr, flush=True)
ctl, out, watch = b'', sys.stdout.fileno(), [fd, 0, 3]
def every(f, b):
    while b: b = b[os.write(f, b):]
while True:
    try: ready = select.select(watch, [], [])[0]
    except InterruptedError: continue
    if 3 in ready:
        b = os.read(3, 4096)
        if not b: watch.remove(3)
        ctl += b
        *lines, ctl = ctl.split(b'\n')
        for l in lines:
            try: size(*map(int, l.split()))
            except (ValueError, TypeError, OSError): pass
    if fd in ready:
        try: b = os.read(fd, 65536)
        except OSError: b = b''
        if not b: break
        every(out, b)
    if 0 in ready:
        b = os.read(0, 65536)
        if not b: hang(); watch.remove(0)
        else: every(fd, b)
_, st = os.waitpid(pid, 0)
sys.exit(os.waitstatus_to_exitcode(st) & 255)
