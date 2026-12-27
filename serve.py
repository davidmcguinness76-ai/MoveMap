"""Local preview: python serve.py, then open http://localhost:8000"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

# Windows can label .mjs files as plain text, which browsers refuse to run.
SimpleHTTPRequestHandler.extensions_map[".mjs"] = "text/javascript"

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8000), SimpleHTTPRequestHandler).serve_forever()
