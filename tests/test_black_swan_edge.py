import json, tempfile, threading, unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from urllib.request import Request, urlopen
from urllib.error import HTTPError
from black_swan_edge.runtime import DeviceRegistry, EdgeRuntime, HierarchicalScheduler, OllamaRouter, WindowQuota, Handler, serve

class Clock:
    def __init__(self): self.now=10.0
    def __call__(self): return self.now

class Tests(unittest.TestCase):
    def test_quota_limit_and_reset(self):
        c=Clock(); q=WindowQuota(2,5,c)
        self.assertTrue(q.acquire()[0]); self.assertTrue(q.acquire()[0])
        ok,retry=q.acquire(); self.assertFalse(ok); self.assertGreater(retry,0)
        c.now+=5; self.assertTrue(q.acquire()[0])
    def test_bounded_parent_first_queue(self):
        q=HierarchicalScheduler(2)
        self.assertTrue(q.submit("sensor","sensor",{})); self.assertTrue(q.submit("hub","hub",{}))
        self.assertFalse(q.submit("device","device",{})); self.assertEqual(q.take().task_id,"hub")
        self.assertEqual(q.snapshot()["rejected"],1)
    def test_unknown_tier_denied(self):
        with self.assertRaises(ValueError): HierarchicalScheduler().submit("x","unknown",{})
    def test_egress_default_deny(self):
        self.assertEqual(OllamaRouter("http://127.0.0.1:11434").base,"http://127.0.0.1:11434")
        for u in ["https://127.0.0.1:443","http://example.com:80","http://192.168.1.5:80","http://localhost:80"]:
            with self.assertRaises(ValueError): OllamaRouter(u)
    def test_wildcard_bind_denied(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError): serve(EdgeRuntime(d),"0.0.0.0",8766)
    def test_owner_hmac_allowlist(self):
        body={"temp":21}; sig=DeviceRegistry.sign("owned-1",body,"local-key")
        reg=DeviceRegistry({"owned-1":"local-key"})
        self.assertTrue(reg.authenticate("owned-1",body,sig))
        self.assertFalse(reg.authenticate("other",body,sig))
        self.assertFalse(reg.authenticate("owned-1",{"temp":99},sig))
    def test_queue_quota_and_ledger(self):
        with tempfile.TemporaryDirectory() as d:
            r=EdgeRuntime(d,capacity=1,quota_limit=2)
            self.assertTrue(r.submit("hub",{})["accepted"])
            self.assertFalse(r.submit("sensor",{})["accepted"])
            self.assertEqual(len(r.ledger.recent()),2)
    def test_event_persistence_and_unknown_device(self):
        with tempfile.TemporaryDirectory() as d:
            r=EdgeRuntime(d,devices={"hub-1":"key"}); b={"type":"heartbeat"}
            sig=DeviceRegistry.sign("hub-1",b,"key")
            self.assertTrue(r.ingest("hub-1",b,sig)); self.assertFalse(r.ingest("nope",b,sig))
            self.assertEqual(r.ledger.recent()[1]["kind"],"iot_event")
    def test_saturation_watchers_are_not_fake_healthy(self):
        with tempfile.TemporaryDirectory() as d:
            r=EdgeRuntime(d,quota_limit=1); r.submit("hub",{})
            self.assertEqual(r.status()["state"],"degraded")
            self.assertEqual(r.watchers()["device"],"not_configured")
    def test_token_persists(self):
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(EdgeRuntime(d).token,EdgeRuntime(d).token)
    def test_http_mutation_requires_bearer(self):
        with tempfile.TemporaryDirectory() as d:
            r=EdgeRuntime(d); Handler.runtime=r; server=HTTPServer(("127.0.0.1",0),Handler)
            t=threading.Thread(target=server.serve_forever,daemon=True); t.start()
            try:
                url=f"http://127.0.0.1:{server.server_port}/v1/tasks"; data=json.dumps({"tier":"hub"}).encode()
                with self.assertRaises(HTTPError) as e: urlopen(Request(url,data=data,method="POST"))
                self.assertEqual(e.exception.code,401)
                req=Request(url,data=data,headers={"Authorization":"Bearer "+r.token},method="POST")
                with urlopen(req) as response: self.assertEqual(response.status,202)
            finally: server.shutdown(); server.server_close(); t.join(timeout=2)
    def test_ollama_loopback_protocol(self):
        class Stub(BaseHTTPRequestHandler):
            def do_POST(self):
                self.server.path_seen=self.path; self.rfile.read(int(self.headers.get("Content-Length","0")))
                b=json.dumps({"response":"local","done":True}).encode()
                self.send_response(200); self.send_header("Content-Length",str(len(b))); self.end_headers(); self.wfile.write(b)
            def log_message(self,*args): pass
        server=HTTPServer(("127.0.0.1",0),Stub); t=threading.Thread(target=server.serve_forever,daemon=True); t.start()
        try:
            result=OllamaRouter(f"http://127.0.0.1:{server.server_port}").generate("test","hello")
            self.assertEqual(server.path_seen,"/api/generate"); self.assertEqual(result["response"],"local")
        finally: server.shutdown(); server.server_close(); t.join(timeout=2)

if __name__=="__main__": unittest.main()
