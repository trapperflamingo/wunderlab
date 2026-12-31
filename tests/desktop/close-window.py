# Closes the app's window as its close button does (a WM_DELETE_WINDOW message),
# which needs no window manager. Usage: close-window.py <window title>
import ctypes, sys
X = ctypes.CDLL('libX11.so.6')
P, L, I = ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int
X.XOpenDisplay.restype = P
X.XDefaultRootWindow.argtypes, X.XDefaultRootWindow.restype = [P], L
X.XQueryTree.argtypes = [P, L] + [ctypes.POINTER(L)] * 2 + [ctypes.POINTER(ctypes.POINTER(L)), ctypes.POINTER(ctypes.c_uint)]
X.XFetchName.argtypes = [P, L, ctypes.POINTER(ctypes.c_char_p)]
X.XInternAtom.argtypes, X.XInternAtom.restype = [P, ctypes.c_char_p, I], L
X.XGetWMProtocols.argtypes = [P, L, ctypes.POINTER(ctypes.POINTER(L)), ctypes.POINTER(I)]
X.XSendEvent.argtypes = [P, L, I, ctypes.c_long, P]
X.XFlush.argtypes = [P]

class ClientMessage(ctypes.Structure):
    _fields_ = [('type', I), ('serial', L), ('send_event', I), ('display', P), ('window', L), ('message_type', L),
                ('format', I), ('data', ctypes.c_long * 5), ('pad', ctypes.c_long * 12)]

d = X.XOpenDisplay(None)
delete, protocols = X.XInternAtom(d, b'WM_DELETE_WINDOW', 0), X.XInternAtom(d, b'WM_PROTOCOLS', 0)
sent = 0

def visit(w):
    global sent
    name, atoms, n = ctypes.c_char_p(), ctypes.POINTER(L)(), I()
    X.XFetchName(d, w, ctypes.byref(name))
    if name.value == sys.argv[1].encode() and X.XGetWMProtocols(d, w, ctypes.byref(atoms), ctypes.byref(n)):
        if delete in atoms[:n.value]:
            e = ClientMessage(33, 0, 1, d, w, protocols, 32)
            e.data[0] = delete
            X.XSendEvent(d, w, 0, 0, ctypes.byref(e))
            sent += 1
    r, p, kids, k = L(), L(), ctypes.POINTER(L)(), ctypes.c_uint()
    X.XQueryTree(d, w, ctypes.byref(r), ctypes.byref(p), ctypes.byref(kids), ctypes.byref(k))
    for c in kids[:k.value]:
        visit(c)

visit(X.XDefaultRootWindow(d))
X.XFlush(d)
sys.exit(0 if sent else 1)
