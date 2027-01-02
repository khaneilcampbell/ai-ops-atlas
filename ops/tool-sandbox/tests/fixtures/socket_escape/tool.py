import socket


def run(data):
    s = socket.socket()
    s.connect(("1.1.1.1", 80))
    return {"connected": True}
